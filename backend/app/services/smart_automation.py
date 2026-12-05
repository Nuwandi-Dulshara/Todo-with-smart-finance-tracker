from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from fastapi import HTTPException
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.finance_operations import persist_recurring_transaction
from app.models import (
    CalendarEvent,
    DashboardTask,
    DashboardTransaction,
    FinanceBill,
    RecurringTransaction,
    TransactionCategory,
    User,
)
from app.models.ai_workspace import AutomationRule, AutomationRun, SavingsGoal
from app.schemas.calendar import CalendarEventCreate, ScheduleReminderCreate
from app.schemas.finance import RecurringTransactionCreate
from app.services.ai_assistant import ProposedAction, execute_action, validate_action
from app.services.ai_insights import insight_snapshot
from app.services.calendar_scheduling import (
    _emit_notification_once,
    _expand_calendar_event_occurrences,
)
from app.services.finance.ledger import evaluate_budgets_for_user, lock_finance_owner

TRIGGERS = (
    "task_created",
    "task_completed",
    "task_overdue",
    "transaction_created",
    "budget_limit_reached",
    "task_budget_limit_reached",
    "bill_due",
    "recurring_transaction_due",
    "scheduled",
    "calendar_event_approaching",
    "savings_goal_reached",
)
CONDITIONS = {
    "task_category": str,
    "priority": str,
    "status": str,
    "transaction_type": str,
    "category_id": int,
    "amount": Decimal,
    "budget_percentage": Decimal,
    "account_id": int,
    "payment_method_id": int,
    "date": date,
}
CONTEXT_ACTIONS = {
    "remind_about_trigger",
    "schedule_trigger_task",
    "prioritise_trigger_task",
}
NOTICE_ACTIONS = {
    "notify",
    "suggest_category",
    "productivity_summary",
    "financial_summary",
    "budget_warning",
}


class RuleInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    trigger: str
    condition: dict = Field(default_factory=dict)
    action: ProposedAction
    frequency: str = "per_event"
    enabled: bool = True


def validate_rule(rule):
    if rule.trigger not in TRIGGERS:
        raise ValueError("Select a valid trigger.")
    if rule.frequency not in ("per_event", "daily", "weekly", "monthly", "once"):
        raise ValueError("Select a valid execution frequency.")
    condition = rule.condition
    if rule.trigger == "scheduled":
        if set(condition) != {"at"}:
            raise ValueError("Scheduled automations require an 'at' date and time.")
        when = datetime.fromisoformat(condition["at"])
        if when.tzinfo is None:
            raise ValueError("Scheduled date and time must include a timezone offset.")
    elif condition:
        if set(condition) != {"field", "operator", "value"}:
            raise ValueError("Conditions require field, operator, and value.")
        kind = CONDITIONS.get(condition["field"])
        operator = condition["operator"]
        if kind is None or operator not in ("equals", "at_least", "at_most"):
            raise ValueError("Select a valid condition field and comparison.")
        if kind is str and operator != "equals":
            raise ValueError("Text conditions support equality only.")
        converted = (
            kind.fromisoformat(condition["value"])
            if kind is date
            else kind(condition["value"])
        )
        if isinstance(converted, Decimal) and not converted.is_finite():
            raise ValueError("Enter a finite amount.")
    action = rule.action
    if action.kind == "suggest_category" and rule.trigger != "transaction_created":
        raise ValueError(
            "A category suggestion requires the transaction-created trigger."
        )
    if action.kind in NOTICE_ACTIONS:
        if action.record_id is not None or set(action.fields) - {"title", "message"}:
            raise ValueError("Notification actions accept a title and message.")
        if any(
            not isinstance(value, str) or len(value) > 600
            for value in action.fields.values()
        ):
            raise ValueError(
                "Notification fields must be text of up to 600 characters."
            )
    elif action.kind in CONTEXT_ACTIONS:
        if action.record_id is not None:
            raise ValueError("This action uses the record that triggered it.")
        if action.kind == "remind_about_trigger":
            if set(action.fields) != {"scheduled_time", "timezone"}:
                raise ValueError("Set a reminder time and timezone.")
            ScheduleReminderCreate.model_validate(
                {
                    "name": "Automation reminder",
                    "scheduled_date": date.today(),
                    **action.fields,
                }
            )
        elif action.kind == "schedule_trigger_task":
            if not rule.trigger.startswith("task_") or set(action.fields) != {
                "start_time",
                "end_time",
            }:
                raise ValueError("Select a task trigger and a start and end time.")
            CalendarEventCreate.model_validate(
                {
                    "title": "Automation calendar event",
                    "start_date": date.today(),
                    "end_date": date.today(),
                    **action.fields,
                }
            )
        elif not rule.trigger.startswith("task_") or set(action.fields) != {"priority"}:
            raise ValueError("Select a task trigger and a priority.")
        else:
            validate_action(
                ProposedAction(kind="update_task", record_id=1, fields=action.fields)
            )
    elif action.kind == "create_recurring_record":
        RecurringTransactionCreate.model_validate(action.fields)
    else:
        validate_action(action)
        if action.kind == "update_task" and set(action.fields) != {"priority"}:
            raise ValueError(
                "The task update automation can change task priority only."
            )


def event_candidates(db, rule, now):
    uid = rule.user_id
    today = now.date()
    soon = today + timedelta(days=1)
    created = (
        rule.created_at.replace(tzinfo=UTC)
        if rule.created_at.tzinfo is None
        else rule.created_at
    )
    trigger = rule.trigger
    if trigger == "scheduled":
        scheduled = datetime.fromisoformat(rule.condition["at"])
        if now < scheduled:
            return
        if rule.frequency in ("once", "per_event"):
            yield (
                f"schedule:{scheduled.isoformat()}",
                {"date": scheduled.date().isoformat()},
            )
        elif now.astimezone(scheduled.tzinfo).time() >= scheduled.time():
            local_day = now.astimezone(scheduled.tzinfo).date()
            same_weekday = local_day.weekday() == scheduled.weekday()
            import calendar

            same_month_day = local_day.day == min(
                scheduled.day, calendar.monthrange(local_day.year, local_day.month)[1]
            )
            if (
                rule.frequency == "daily"
                or (rule.frequency == "weekly" and same_weekday)
                or (rule.frequency == "monthly" and same_month_day)
            ):
                yield f"schedule:{local_day}", {"date": local_day.isoformat()}
        return
    if trigger.startswith("task_"):
        query = select(DashboardTask).where(
            DashboardTask.user_id == uid,
            DashboardTask.bucket != "deleted",
        )
        if trigger == "task_created":
            query = query.where(DashboardTask.created_at >= created)
        elif trigger == "task_completed":
            query = query.where(
                DashboardTask.completed_at >= created, DashboardTask.completed.is_(True)
            )
        else:
            query = query.where(
                DashboardTask.completed.is_(False),
                DashboardTask.bucket == "active",
                DashboardTask.status != "Cancelled",
                DashboardTask.due_date < today,
            )
        for task in db.scalars(query):
            marker = {
                "task_created": task.created_at,
                "task_completed": task.completed_at,
                "task_overdue": task.due_date,
            }[trigger]
            yield (
                f"task:{task.id}:{marker}",
                {
                    "task_id": task.id,
                    "title": task.title,
                    "task_category": task.category,
                    "priority": task.priority,
                    "status": task.status,
                    "date": (task.due_date or task.created_at.date()).isoformat(),
                },
            )
    elif trigger == "transaction_created":
        for tx in db.scalars(
            select(DashboardTransaction).where(
                DashboardTransaction.user_id == uid,
                DashboardTransaction.created_at >= created,
                DashboardTransaction.bucket != "deleted",
                DashboardTransaction.is_transfer.is_(False),
            )
        ):
            yield (
                f"transaction:{tx.id}",
                {
                    "transaction_id": tx.id,
                    "recurring_id": tx.recurring_tx_id,
                    "title": tx.title,
                    "transaction_type": tx.type,
                    "amount": str(tx.amount),
                    "date": tx.date.isoformat(),
                    "category_id": tx.category_id,
                    "account_id": tx.account_id,
                    "payment_method_id": tx.payment_method_id,
                },
            )
    elif trigger == "savings_goal_reached":
        for goal in db.scalars(
            select(SavingsGoal).where(
                SavingsGoal.user_id == uid, SavingsGoal.saved >= SavingsGoal.target
            )
        ):
            yield (
                f"goal:{goal.id}:{goal.target}",
                {"title": goal.name, "amount": str(goal.saved)},
            )
    elif trigger == "bill_due":
        for bill in db.scalars(
            select(FinanceBill).where(
                FinanceBill.user_id == uid,
                FinanceBill.status.in_(["Unpaid", "Partially Paid"]),
                FinanceBill.due_date.between(today, soon),
            )
        ):
            yield (
                f"bill:{bill.id}:{bill.due_date}",
                {
                    "title": bill.name,
                    "amount": str(bill.amount - bill.paid_amount),
                    "category_id": bill.category_id,
                    "account_id": bill.account_id,
                    "date": bill.due_date.isoformat(),
                    "priority": bill.priority,
                },
            )
    elif trigger == "recurring_transaction_due":
        for tx in db.scalars(
            select(RecurringTransaction).where(
                RecurringTransaction.user_id == uid,
                RecurringTransaction.status == "Active",
                RecurringTransaction.next_occurrence_date.between(today, soon),
            )
        ):
            yield (
                f"recurring:{tx.id}:{tx.next_occurrence_date}",
                {
                    "title": tx.title,
                    "amount": str(tx.amount),
                    "transaction_type": tx.type,
                    "category_id": tx.category_id,
                    "account_id": tx.account_id,
                    "recurring_id": tx.id,
                    "date": tx.next_occurrence_date.isoformat(),
                },
            )
    elif trigger == "calendar_event_approaching":
        for event in db.scalars(
            select(CalendarEvent).where(
                CalendarEvent.user_id == uid,
                CalendarEvent.status == "Scheduled",
                CalendarEvent.start_date <= soon,
            )
        ):
            for start, _ in _expand_calendar_event_occurrences(event, today, soon):
                if today <= start <= soon:
                    yield (
                        f"calendar:{event.id}:{start}",
                        {
                            "title": event.title,
                            "date": start.isoformat(),
                            "priority": event.priority,
                            "calendar_id": event.id,
                        },
                    )
    elif trigger == "task_budget_limit_reached":
        from app.models.task_finance import TaskBudget
        from app.services.task_finance import task_data

        ids = list(
            db.scalars(
                select(TaskBudget.task_id).where(
                    TaskBudget.user_id == uid,
                    TaskBudget.deleted.is_(False),
                )
            )
        )
        for item in task_data(db, uid, ids, respect_budget_period=True):
            budget = item["budget"]
            percentage = item["utilisation"]
            threshold = (
                Decimal(str(rule.condition.get("value")))
                if rule.condition.get("field") == "budget_percentage"
                else Decimal(100)
            )
            if budget and percentage is not None and percentage >= threshold:
                yield (
                    f"task-budget:{budget['id']}:{budget['end_date']}",
                    {
                        "title": item["title"],
                        "task_id": item["id"],
                        "budget_percentage": str(percentage),
                        "task_category": item["category"],
                        "priority": item["priority"],
                        "status": item["status"],
                    },
                )
    else:
        for budget in evaluate_budgets_for_user(db, uid):
            if budget["status"] != "Active":
                continue
            percent = Decimal(str(budget["usage_percent"]))
            threshold = (
                Decimal(str(rule.condition["value"]))
                if rule.condition.get("field") == "budget_percentage"
                else Decimal(100)
            )
            if percent >= threshold:
                yield (
                    f"budget:{budget['id']}:{budget['start_date']}",
                    {
                        "title": budget["name"],
                        "budget_percentage": str(percent),
                        "category_id": budget["category_id"],
                    },
                )


def condition_matches(condition, event):
    if not condition or "at" in condition:
        return True
    value = event.get(condition["field"])
    if value is None:
        return False
    kind = CONDITIONS[condition["field"]]
    cast = kind.fromisoformat if kind is date else kind
    left, right = cast(value), cast(condition["value"])
    operator = condition["operator"]
    if operator == "at_least":
        return left >= right
    if operator == "at_most":
        return left <= right
    return left == right


def frequency_key(frequency, now):
    if frequency == "daily":
        return now.strftime("%Y-%m-%d")
    if frequency == "weekly":
        return now.strftime("%G-W%V")
    if frequency == "monthly":
        return now.strftime("%Y-%m")
    if frequency == "once":
        return "once"
    return None


def bind_trigger(action, event):
    if action.kind not in CONTEXT_ACTIONS:
        return action
    today = date.today()
    day = max(today, date.fromisoformat(event["date"])) if event.get("date") else today
    title = str(event.get("title", "Automation"))[:140]
    if action.kind == "remind_about_trigger":
        from app.services.calendar_scheduling import compute_trigger_utc

        schedule = compute_trigger_utc(
            day, action.fields["scheduled_time"], action.fields["timezone"]
        )
        if schedule <= datetime.now(UTC):
            day += timedelta(days=1)
        return ProposedAction(
            kind="create_reminder",
            fields={
                "name": title,
                "scheduled_date": day.isoformat(),
                **action.fields,
            },
        )
    if action.kind == "schedule_trigger_task":
        return ProposedAction(
            kind="create_event",
            fields={
                "title": title,
                "start_date": day.isoformat(),
                "end_date": day.isoformat(),
                "linked_task_id": event["task_id"],
                **action.fields,
            },
        )
    return ProposedAction(
        kind="update_task", record_id=event["task_id"], fields=action.fields
    )


def category_recommendation(db, user_id, event):
    tx_id = event.get("transaction_id")
    if not tx_id:
        return "A transaction-created trigger is required for a category suggestion."
    row = db.scalar(
        select(DashboardTransaction).where(
            DashboardTransaction.id == tx_id,
            DashboardTransaction.user_id == user_id,
        )
    )
    if row is None:
        return "The transaction is no longer available."
    text = f"{row.title} {row.description} {row.party}".casefold()
    categories = list(
        db.scalars(
            select(TransactionCategory).where(
                TransactionCategory.user_id == user_id,
                TransactionCategory.transaction_type == row.type,
                TransactionCategory.status == "Active",
            )
        )
    )
    matches = sorted(
        (
            item
            for item in categories
            if len(item.name) >= 3 and item.name.casefold() in text
        ),
        key=lambda item: len(item.name),
        reverse=True,
    )
    if matches:
        return f"Suggested category for {row.title}: {matches[0].name}."
    return f"Review the category for {row.title}. No confident match was found in your configured categories."


def perform_run(db, user, rule, run):
    action = ProposedAction.model_validate(run.action)
    key = f"automation:{run.id}"
    try:
        with db.begin_nested():
            action = bind_trigger(action, run.event)
            if action.kind == "create_recurring_record":
                record = persist_recurring_transaction(
                    RecurringTransactionCreate.model_validate(action.fields),
                    user,
                    db,
                    commit=False,
                )
                result = f"create_recurring_record:{record['id']}"
            elif action.kind not in NOTICE_ACTIONS:
                result = f"{action.kind}:{execute_action(db, user, action, key)}"
            else:
                title = action.fields.get("title") or rule.name
                message = (
                    action.fields.get("message") or run.event.get("title") or rule.name
                )
                if action.kind in ("productivity_summary", "financial_summary"):
                    today = date.today()
                    start = (
                        today - timedelta(days=6)
                        if action.kind == "productivity_summary"
                        else today.replace(day=1)
                    )
                    data = insight_snapshot(db, user.id, start, today)
                    if action.kind == "productivity_summary":
                        p = data["productivity"]
                        message = f"{p['completed']} completed and {p['pending']} pending tasks from {start} to {today}."
                    else:
                        f = data["finance"]
                        message = f"{f['reporting_currency']} financial summary for {start} to {today}: {f['summary']}"
                elif action.kind == "suggest_category":
                    message = category_recommendation(db, user.id, run.event)
                elif action.kind == "budget_warning":
                    message = f"{message}. Budget utilisation: {run.event.get('budget_percentage', 'unavailable')}%."
                _emit_notification_once(
                    db,
                    user_id=user.id,
                    dedupe_key=key,
                    notification_type="Automation",
                    title=title,
                    message=message,
                    target_route="/ai/smart-scanner-automation",
                )
                result = message
            db.flush()
        run.status, run.result = "Completed", result
        rule.last_executed = datetime.now(UTC)
    except (ValueError, HTTPException, ValidationError) as exc:
        run.status = "Failed"
        run.result = str(exc.detail if isinstance(exc, HTTPException) else exc)[:1500]

    except IntegrityError:
        run.status, run.result = (
            "Failed",
            "The action conflicted with an existing record.",
        )


def process_automations(db):
    now = datetime.now(UTC)
    ids = db.execute(
        select(AutomationRule.user_id, AutomationRule.id).where(
            AutomationRule.enabled.is_(True), AutomationRule.deleted.is_(False)
        )
    ).all()
    for uid, rule_id in ids:
        lock_finance_owner(db, uid)
        rule = db.get(AutomationRule, rule_id, populate_existing=True)
        if rule is None or not rule.enabled or rule.deleted:
            db.rollback()
            continue
        user = db.get(User, uid)
        known = set(
            db.scalars(
                select(AutomationRun.event_key).where(AutomationRun.rule_id == rule_id)
            )
        )
        generated = set(
            db.scalars(
                select(AutomationRun.result).where(
                    AutomationRun.user_id == uid,
                    AutomationRun.status == "Completed",
                )
            )
        )
        count = 0
        for key, event in event_candidates(db, rule, now):
            if not condition_matches(rule.condition, event):
                continue
            if any(
                f"{action}:{event.get(field)}" in generated
                for action, field in (
                    ("create_task", "task_id"),
                    ("create_transaction", "transaction_id"),
                    ("create_event", "calendar_id"),
                    ("create_recurring_record", "recurring_id"),
                )
            ):
                continue
            key = frequency_key(rule.frequency, now) or key
            if key in known:
                continue
            run = AutomationRun(
                user_id=uid,
                rule_id=rule_id,
                event_key=key,
                trigger=rule.trigger,
                action=rule.action,
                event=event,
                status="Pending",
                result="",
            )
            db.add(run)
            db.flush()
            perform_run(db, user, rule, run)
            known.add(key)
            generated.add(run.result)
            count += 1
            if count >= 25:
                break
        db.commit()
