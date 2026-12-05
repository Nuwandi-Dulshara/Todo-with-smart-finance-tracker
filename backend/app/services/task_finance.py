from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select

from app.models import DashboardTask, DashboardTransaction, TimeEntry
from app.models.task_finance import (
    TaskAllocation,
    TaskBudget,
    TaskCost,
    TaskFinanceHistory,
)
from app.services.finance.ledger import (
    convert_amount,
    get_currency_map,
    q_money,
    tx_amount_in_currency,
)

ZERO = Decimal(0)


def public(row):
    return {
        column.key: getattr(row, column.key)
        for column in row.__table__.columns
        if column.key not in {"user_id", "deleted"}
    }


def audit(
    db,
    user_id,
    task_id,
    entity,
    record_id,
    operation,
    previous=None,
    current=None,
    reason="",
):
    db.add(
        TaskFinanceHistory(
            user_id=user_id,
            task_id=task_id,
            entity=entity,
            record_id=record_id,
            operation=operation,
            previous=jsonable_encoder(previous),
            current=jsonable_encoder(current),
            reason=reason,
        )
    )


def list_allocations(db, user_id, *, task_ids=None, transaction_id=None):
    tx = DashboardTransaction
    conditions = [
        tx.user_id == user_id,
        tx.bucket != "deleted",
        tx.is_transfer.is_(False),
    ]
    if transaction_id is not None:
        conditions.append(tx.id == transaction_id)
    explicit = (
        select(TaskAllocation, tx)
        .join(
            tx,
            (tx.id == TaskAllocation.transaction_id)
            & (tx.user_id == TaskAllocation.user_id),
        )
        .where(*conditions, TaskAllocation.user_id == user_id)
    )
    legacy = select(tx).where(
        *conditions,
        tx.task_id.is_not(None),
        ~select(TaskAllocation.id)
        .where(TaskAllocation.transaction_id == tx.id)
        .exists(),
    )
    if task_ids is not None:
        explicit = explicit.where(TaskAllocation.task_id.in_(task_ids))
        legacy = legacy.where(tx.task_id.in_(task_ids))
    rows = [
        (link.task_id, link.id, link.amount, link.notes, record, link.updated_at)
        for link, record in db.execute(explicit)
    ]
    rows.extend(
        (record.task_id, None, record.amount, "", record, record.updated_at)
        for record in db.scalars(legacy)
    )
    return rows


def allocation_offsets(db, user_id, transaction_ids):
    if not transaction_ids:
        return {}
    rows = db.scalars(
        select(TaskAllocation)
        .where(
            TaskAllocation.user_id == user_id,
            TaskAllocation.transaction_id.in_(transaction_ids),
        )
        .order_by(TaskAllocation.transaction_id, TaskAllocation.id)
    )
    cumulative = defaultdict(Decimal)
    offsets = {}
    for row in rows:
        offsets[row.id] = cumulative[row.transaction_id]
        cumulative[row.transaction_id] += row.amount
    return offsets


def convert_allocation(tx, amount, previous, currency, currencies):
    full = tx_amount_in_currency(tx, currency, currencies)
    precision = currencies[currency].decimal_precision if currency in currencies else 2
    rate = full / tx.amount
    # Round cumulative shares so split allocations cannot add an extra minor unit.
    return q_money((previous + amount) * rate, precision) - q_money(
        previous * rate, precision
    )


def validate_finance_edit(db, tx, changes):
    total = sum(
        db.scalars(
            select(TaskAllocation.amount).where(
                TaskAllocation.user_id == tx.user_id,
                TaskAllocation.transaction_id == tx.id,
            )
        ),
        ZERO,
    )
    if not total:
        return
    if (
        changes.get("amount") is not None
        and changes["amount"] < total
        or changes.get("currency_code")
        and changes["currency_code"].upper() != tx.currency_code
        or changes.get("type")
        and changes["type"] != tx.type
        or changes.get("task_id") is not None
    ):
        raise HTTPException(
            409,
            "Review task allocations before changing the transaction amount, currency, type, or task link.",
        )


def task_data(
    db,
    user_id,
    task_ids=None,
    *,
    start=None,
    end=None,
    currency=None,
    transaction_type=None,
    transaction_category=None,
    account_id=None,
    source_currency=None,
    cost_category=None,
    respect_budget_period=False,
):
    task_query = select(DashboardTask).where(
        DashboardTask.user_id == user_id,
        DashboardTask.bucket != "deleted",
    )
    if task_ids is not None:
        task_query = task_query.where(DashboardTask.id.in_(task_ids))
    tasks = list(db.scalars(task_query.order_by(DashboardTask.title, DashboardTask.id)))
    ids = [task.id for task in tasks]
    currencies = get_currency_map(db, user_id)
    default = next(
        (item.code for item in currencies.values() if item.is_default), "USD"
    )
    if currency and currency not in currencies:
        raise HTTPException(422, "Select a reporting currency configured in Finance.")
    budgets = {
        row.task_id: row
        for row in db.scalars(
            select(TaskBudget).where(
                TaskBudget.user_id == user_id,
                TaskBudget.task_id.in_(ids),
                TaskBudget.deleted.is_(False),
            )
        )
    }
    allocated = defaultdict(list)
    links = list_allocations(db, user_id, task_ids=ids)
    offsets = allocation_offsets(
        db,
        user_id,
        {record.id for _, link_id, _, _, record, _ in links if link_id is not None},
    )
    for task_id, link_id, amount, notes, record, updated in links:
        if (
            (start and record.date < start)
            or (end and record.date > end)
            or (transaction_type and record.type != transaction_type)
            or (
                transaction_category is not None
                and record.category_id != transaction_category
            )
            or (account_id is not None and record.account_id != account_id)
            or (source_currency and record.currency_code != source_currency)
        ):
            continue
        allocated[task_id].append((link_id, amount, notes, record, updated))

    costs = defaultdict(list)
    for row in db.scalars(
        select(TaskCost).where(
            TaskCost.user_id == user_id,
            TaskCost.task_id.in_(ids),
            TaskCost.deleted.is_(False),
        )
    ):
        if (
            (start and row.cost_date < start)
            or (end and row.cost_date > end)
            or (cost_category and row.category != cost_category)
        ):
            continue
        costs[row.task_id].append(row)

    time = defaultdict(list)
    for entry in db.scalars(
        select(TimeEntry).where(
            TimeEntry.user_id == user_id,
            TimeEntry.task_id.in_(ids),
        )
    ):
        if (not start or entry.entry_date >= start) and (
            not end or entry.entry_date <= end
        ):
            time[entry.task_id].append(entry)

    def in_period(day, budget):
        return (
            not respect_budget_period
            or not budget
            or (
                (not budget.start_date or day >= budget.start_date)
                and (not budget.end_date or day <= budget.end_date)
            )
        )

    output = []
    for task in tasks:
        budget = budgets.get(task.id)
        target = currency or (budget.currency_code if budget else default)
        planned = Decimal(str((task.details or {}).get("planned_budget", 0)))
        amount, budget_rate = convert_amount(
            budget.amount if budget else planned,
            budget.currency_code if budget else default,
            target,
            currencies,
        )
        income = expense = estimated = paid_cost = unpaid = reported_labour = (
            budget_expense
        ) = ZERO
        explicit_labour_estimate = ZERO
        transaction_rows = []
        cost_rows = []
        trend = defaultdict(Decimal)
        categories = defaultdict(Decimal)
        by_link = {}
        for link_id, native, notes, record, updated in allocated[task.id]:
            source = record.currency_code
            converted = convert_allocation(
                record, native, offsets.get(link_id, ZERO), target, currencies
            )
            if record.status == "Completed":
                if record.type == "income":
                    income += converted
                else:
                    expense += converted
                    if in_period(record.date, budget):
                        budget_expense += converted
                        trend[record.date.isoformat()] += converted
                        categories[record.category] += converted
            if link_id is not None:
                by_link[link_id] = (record, converted)
            transaction_rows.append(
                {
                    "id": link_id,
                    "transaction_id": record.id,
                    "title": record.title,
                    "category": record.category,
                    "type": record.type,
                    "amount": record.amount,
                    "allocated": native,
                    "currency_code": source,
                    "date": record.date,
                    "status": record.status,
                    "bucket": record.bucket,
                    "notes": notes,
                    "converted": converted,
                    "rate": converted / native,
                    "conversion_date": record.date
                    if target
                    in (record.reporting_currency, record.account_currency_code)
                    else date.today(),
                    "updated_at": updated,
                }
            )
        for item in costs[task.id]:
            converted_estimate, rate = convert_amount(
                item.estimated, item.currency_code, target, currencies
            )
            actual, _ = convert_amount(
                item.actual, item.currency_code, target, currencies
            )
            linked = by_link.get(item.allocation_id)
            if item.allocation_id is not None:
                actual = (
                    linked[1] if linked and linked[0].status == "Completed" else ZERO
                )
            inside = in_period(item.cost_date, budget)
            if inside:
                estimated += converted_estimate
                if item.cost_type in ("Labour", "Time-Based"):
                    explicit_labour_estimate += converted_estimate
                if item.unpaid:
                    unpaid += actual
                elif item.allocation_id is None:
                    paid_cost += actual
                    trend[item.cost_date.isoformat()] += actual
                    categories[item.category] += actual
                if (
                    item.cost_type in ("Labour", "Time-Based")
                    and not item.unpaid
                    and (not linked or in_period(linked[0].date, budget))
                ):
                    reported_labour += actual
            cost_rows.append(
                {
                    **public(item),
                    "converted_estimate": converted_estimate,
                    "converted_actual": actual,
                    "variance": converted_estimate - actual,
                    "rate": rate,
                    "conversion_date": date.today(),
                }
            )
        tracked_seconds = sum(entry.duration_seconds for entry in time[task.id])
        budget_seconds = sum(
            entry.duration_seconds
            for entry in time[task.id]
            if in_period(entry.entry_date, budget)
        )
        estimated_minutes = int((task.details or {}).get("estimated_minutes") or 0)
        labour = estimated_labour = ZERO
        if budget and budget.track_time:
            labour, _ = convert_amount(
                max(
                    ZERO,
                    budget.hourly_rate * budget_seconds / 3600
                    + budget.labour_adjustment,
                ),
                budget.hourly_currency_code,
                target,
                currencies,
            )
            estimated_labour, _ = convert_amount(
                budget.hourly_rate * estimated_minutes / 60,
                budget.hourly_currency_code,
                target,
                currencies,
            )
        estimated += max(ZERO, estimated_labour - explicit_labour_estimate)
        extra_labour = max(ZERO, labour - reported_labour)
        actual = budget_expense + paid_cost + extra_labour
        percent = q_money(actual * 100 / amount, 2) if amount else None
        if actual > amount:
            status = "Over Budget"
        elif not actual:
            status = "Not Started"
        elif actual == amount:
            status = "Budget Reached"
        elif percent >= (budget.threshold if budget else 80):
            status = "Near Budget Limit"
        else:
            status = "Within Budget"
        updates = [item["updated_at"] for item in transaction_rows] + [task.updated_at]
        output.append(
            {
                "id": task.id,
                "title": task.title,
                "description": task.description,
                "category": task.category,
                "category_id": task.category_id,
                "status": task.status,
                "priority": task.priority,
                "bucket": task.bucket,
                "completed": task.completed,
                "start_date": task.start_date,
                "due_date": task.due_date,
                "completion_date": task.completed_at,
                "updated_at": max(updates, key=str),
                "currency": target,
                "budget": public(budget) if budget else None,
                "amount": amount,
                "budget_rate": budget_rate,
                "conversion_date": date.today(),
                "income": income,
                "expense": expense,
                "net": income - expense,
                "estimated": estimated,
                "actual": actual,
                "remaining": amount - actual,
                "utilisation": percent,
                "budget_status": status,
                "variance": estimated - actual,
                "unpaid": unpaid,
                "paid_manual_cost": paid_cost,
                "labour": labour,
                "estimated_labour": estimated_labour,
                "extra_labour": extra_labour,
                "estimated_minutes": estimated_minutes,
                "tracked_seconds": tracked_seconds,
                "transactions": transaction_rows,
                "costs": cost_rows,
                "trend": dict(trend),
                "categories": dict(categories),
            }
        )
    return output


def budget_alerts(db):
    from app.services.calendar_scheduling import _emit_notification_once
    from app.services.finance.ledger import lock_finance_owner

    pairs = db.execute(
        select(TaskBudget.user_id, TaskBudget.task_id).where(
            TaskBudget.notify.is_(True),
            TaskBudget.deleted.is_(False),
        )
    ).all()
    by_user = defaultdict(list)
    for user_id, task_id in pairs:
        by_user[user_id].append(task_id)
    today = datetime.now(UTC).date()
    for user_id, ids in by_user.items():
        lock_finance_owner(db, user_id)
        for row in task_data(db, user_id, ids, respect_budget_period=True):
            budget = row["budget"]
            if not budget or not budget["notify"]:
                continue
            events = {}
            status = row["budget_status"]
            if status in ("Near Budget Limit", "Budget Reached", "Over Budget"):
                events[status] = (
                    f"{row['actual']} {row['currency']} used of {row['amount']}."
                )
            if row["estimated"] and row["actual"] > row["estimated"] * Decimal("1.25"):
                events["Cost above estimate"] = (
                    f"Actual cost is more than 25% above the recorded estimate of {row['estimated']} {row['currency']}."
                )
            if row["estimated"] > row["amount"]:
                events["Estimated cost exceeds budget"] = (
                    "Review estimated costs and labour."
                )
            if budget["end_date"] and today <= budget["end_date"] <= today + timedelta(
                days=3
            ):
                events["Budget period ending"] = f"Budget ends {budget['end_date']}."
            for label, message in events.items():
                _emit_notification_once(
                    db,
                    user_id=user_id,
                    dedupe_key=f"task-budget:{budget['id']}:{budget['end_date']}:{label}",
                    notification_type="Task Budget",
                    title=f"{label}: {row['title']}",
                    message=message,
                    target_route=f"/task-expense-integration/task-budget-cost-tracking?task={row['id']}",
                )
        db.commit()


def project_cost_alerts(db):
    from app.models import WorkspaceProject
    from app.models.task_finance import ProjectFinanceSettings, ProjectTask
    from app.services.calendar_scheduling import _emit_notification_once
    from app.services.finance.ledger import lock_finance_owner

    projects = db.execute(
        select(WorkspaceProject, ProjectFinanceSettings)
        .outerjoin(
            ProjectFinanceSettings,
            ProjectFinanceSettings.project_id == WorkspaceProject.id,
        )
        .where(WorkspaceProject.status == "Active")
    ).all()
    today = date.today()
    this_start, last_start = today - timedelta(days=6), today - timedelta(days=13)
    for project, settings in projects:
        if settings and settings.archived:
            continue
        uid, pid, name = project.user_id, project.id, project.name
        ids = list(
            db.scalars(
                select(ProjectTask.task_id).where(
                    ProjectTask.project_id == pid,
                    ProjectTask.user_id == uid,
                )
            )
        )
        if not ids:
            continue
        lock_finance_owner(db, uid)
        currency = (
            settings.currency_code
            if settings
            else next(
                item.code
                for item in get_currency_map(db, uid).values()
                if item.is_default
            )
        )
        current = sum(
            (
                row["actual"]
                for row in task_data(
                    db,
                    uid,
                    ids,
                    start=this_start,
                    end=today,
                    currency=currency,
                )
            ),
            ZERO,
        )
        prior = sum(
            (
                row["actual"]
                for row in task_data(
                    db,
                    uid,
                    ids,
                    start=last_start,
                    end=this_start - timedelta(days=1),
                    currency=currency,
                )
            ),
            ZERO,
        )
        if prior and current >= prior * Decimal("1.25"):
            _emit_notification_once(
                db,
                user_id=uid,
                dedupe_key=f"project-cost:{pid}:{today:%G-W%V}",
                notification_type="Project Cost",
                title=f"Project cost increased: {name}",
                message=f"Recorded cost was {current} {currency} over the last seven days and {prior} {currency} over the previous seven days.",
                target_route=f"/task-expense-integration/project-financial-insights?project={pid}",
            )
        db.commit()
