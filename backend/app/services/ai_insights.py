from collections import Counter, defaultdict
from datetime import UTC, date, datetime, timedelta
from hashlib import sha256
from statistics import median
from zoneinfo import ZoneInfo

from sqlalchemy import select

from app.models import CalendarEvent, DashboardTask, DashboardTransaction, TimeEntry
from app.models.ai_workspace import AIRecommendation, SavingsGoal
from app.services.calendar_scheduling import _expand_calendar_event_occurrences
from app.services.finance.analytics_reports import build_financial_analytics
from app.services.finance.ledger import ensure_finance_defaults, lock_finance_owner


def insight_snapshot(
    db,
    user_id,
    start,
    end,
    task_category=None,
    finance_category=None,
    *,
    timezone="UTC",
):
    ensure_finance_defaults(db, user_id)
    finance = build_financial_analytics(
        db, user_id, start_date=start, end_date=end, category_id=finance_category
    )
    task_query = select(DashboardTask).where(
        DashboardTask.user_id == user_id,
        DashboardTask.bucket != "deleted",
        DashboardTask.status != "Cancelled",
    )
    if task_category is not None:
        task_query = task_query.where(DashboardTask.category_id == task_category)
    tasks = list(db.scalars(task_query))
    local_zone = ZoneInfo(timezone)
    today = datetime.now(local_zone).date()
    period = [
        task
        for task in tasks
        if start <= task.created_at.date() <= end
        or (task.due_date and start <= task.due_date <= end)
        or (task.completed_at and start <= task.completed_at.date() <= end)
    ]
    overdue = sorted(
        (
            task
            for task in tasks
            if task.bucket == "active"
            and not task.completed
            and task.due_date
            and task.due_date < today
        ),
        key=lambda task: (task.priority not in ("Urgent", "High"), task.due_date),
    )
    completions = Counter(
        task.completed_at.date().isoformat()
        for task in period
        if task.completed_at and start <= task.completed_at.date() <= end
    )
    entries = list(
        db.scalars(
            select(TimeEntry)
            .join(
                DashboardTask,
                (DashboardTask.id == TimeEntry.task_id)
                & (DashboardTask.user_id == TimeEntry.user_id),
            )
            .where(
                TimeEntry.user_id == user_id,
                DashboardTask.bucket != "deleted",
                TimeEntry.entry_date.between(start, end),
                *(
                    [DashboardTask.category_id == task_category]
                    if task_category is not None
                    else []
                ),
            )
        )
    )
    task_by_id = {task.id: task for task in tasks}
    time_by_category = Counter()
    time_by_task = Counter()
    hours = Counter()
    days = Counter()
    tracked_days = Counter()
    for entry in entries:
        task = task_by_id.get(entry.task_id)
        if task is None:
            continue
        time_by_category[task.category] += entry.duration_seconds
        time_by_task[task.id] += entry.duration_seconds
        hours[
            entry.start_time.replace(tzinfo=entry.start_time.tzinfo or UTC)
            .astimezone(local_zone)
            .strftime("%H:00")
        ] += entry.duration_seconds
        days[entry.entry_date.strftime("%A")] += entry.duration_seconds
        tracked_days[entry.entry_date.isoformat()] += entry.duration_seconds
    done = sum(task.completed for task in period)
    recurring = [task for task in period if task.recurring_task_id is not None]
    late = [
        {"id": task.id, "title": task.title, "due_date": task.due_date.isoformat()}
        for task in period
        if task.completed_at
        and task.due_date
        and task.completed_at.date() > task.due_date
    ]
    productivity = {
        "total": len(period),
        "completed": done,
        "pending": len(period) - done,
        "score": round(done * 100 / len(period)) if period else None,
        "overdue": [
            {
                "id": task.id,
                "title": task.title,
                "priority": task.priority,
                "due_date": task.due_date.isoformat(),
            }
            for task in overdue[:30]
        ],
        "completion_trend": dict(sorted(completions.items())),
        "tracked_days_seconds": dict(sorted(tracked_days.items())),
        "time_by_category_seconds": dict(time_by_category),
        "tracked_by_hour_seconds": dict(hours),
        "tracked_by_weekday_seconds": dict(days),
        "priorities": dict(Counter(task.priority for task in period)),
        "workload": dict(
            Counter(task.category for task in period if not task.completed)
        ),
        "estimated_vs_actual": [
            {
                "title": task.title,
                "estimated": (task.details or {}).get("estimated_minutes", 0),
                "actual": round(time_by_task[task.id] / 60),
            }
            for task in period
            if task.id in time_by_task or (task.details or {}).get("estimated_minutes")
        ][:100],
        "late_completions": late[:30],
        "recurring_completed": sum(task.completed for task in recurring),
        "recurring_total": len(recurring),
    }
    budgets = finance["budget_vs_actual"]
    budget_total = sum(
        float(row.get("budgeted", row.get("budget", 0))) for row in budgets
    )
    budget_spent = sum(float(row.get("actual", row.get("spent", 0))) for row in budgets)
    goals = list(db.scalars(select(SavingsGoal).where(SavingsGoal.user_id == user_id)))
    unusual = unusual_expenses(db, user_id, start, end, finance_category)
    native_excess = [
        item["amount"] - item["baseline"]
        for item in unusual
        if item["currency_code"] == finance["reporting_currency"]
    ]
    span = (end - start).days + 1
    # A review scenario based on observed outliers, with no prediction of future spending.
    estimate = (
        round(sum(native_excess) * 30 / span, 2)
        if native_excess and span >= 30
        else None
    )
    return {
        "productivity": productivity,
        "finance": finance,
        "calendar": schedule_snapshot(db, user_id, today),
        "budget_utilisation": round(100 * budget_spent / budget_total, 1)
        if budget_total
        else None,
        "savings_goals": [
            {
                "id": goal.id,
                "name": goal.name,
                "target": float(goal.target),
                "saved": float(goal.saved),
                "currency_code": goal.currency_code,
            }
            for goal in goals
        ],
        "unusual_expenses": unusual,
        "potential_savings_estimate": estimate,
    }


def unusual_expenses(db, user_id, start, end, category_id):
    rows = db.scalars(
        select(DashboardTransaction).where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.bucket != "deleted",
            DashboardTransaction.status == "Completed",
            DashboardTransaction.is_transfer.is_(False),
            DashboardTransaction.type == "expense",
            DashboardTransaction.date.between(start, end),
            *(
                [DashboardTransaction.category_id == category_id]
                if category_id is not None
                else []
            ),
        )
    )
    groups = defaultdict(list)
    for row in rows:
        groups[row.category_id, row.currency_code].append(row)
    unusual = []
    for group in groups.values():
        if len(group) < 5:
            continue
        for row in group:
            baseline = median(other.amount for other in group if other.id != row.id)
            if baseline and row.amount >= baseline * 3:
                unusual.append(
                    {
                        "id": row.id,
                        "title": row.title,
                        "amount": float(row.amount),
                        "baseline": float(baseline),
                        "currency_code": row.currency_code,
                    }
                )
    return unusual[:30]


def schedule_snapshot(db, user_id, day):
    finish = day + timedelta(days=6)
    events = db.scalars(
        select(CalendarEvent).where(
            CalendarEvent.user_id == user_id,
            CalendarEvent.status == "Scheduled",
            CalendarEvent.start_date <= finish,
        )
    )
    busy = defaultdict(list)
    for event in events:
        for begin, end in _expand_calendar_event_occurrences(event, day, finish):
            current = max(day, begin)
            while current <= min(end, finish):
                start_time = (
                    event.start_time or "00:00" if current == begin else "00:00"
                )
                end_time = event.end_time or "24:00" if current == end else "24:00"
                if event.all_day:
                    start_time, end_time = "00:00", "24:00"
                busy[current.isoformat()].append((start_time, end_time, event.title))
                current += timedelta(days=1)
    output = []
    for offset in range(7):
        key = (day + timedelta(days=offset)).isoformat()
        blocks = sorted(busy[key])
        free = []
        conflicts = []
        cursor = "09:00"
        latest_end = ""
        latest_title = ""
        for begin, end, title in blocks:
            if begin < latest_end:
                conflicts.append([latest_title, title])
            if end > latest_end:
                latest_end, latest_title = end, title
            if cursor < min(begin, "17:00"):
                free.append([cursor, min(begin, "17:00")])
            cursor = max(cursor, end)
        if cursor < "17:00":
            free.append([cursor, "17:00"])
        output.append(
            {"date": key, "busy": blocks, "free_09_to_17": free, "conflicts": conflicts}
        )
    return output


def refresh_recommendations(db, user_id, snapshot):
    lock_finance_owner(db, user_id)
    rows = list(
        db.scalars(select(AIRecommendation).where(AIRecommendation.user_id == user_id))
    )
    current = {row.dedupe_key for row in rows}
    cutoff = datetime.now(UTC) - timedelta(days=30)
    for row in rows:
        if (
            row.status in ("New", "Pending")
            and row.created_at.replace(tzinfo=UTC) < cutoff
        ):
            row.status = "Expired"

    def add(key, title, category, priority, reason, benefit, evidence, action=None):
        if key in current:
            return
        current.add(key)
        db.add(
            AIRecommendation(
                user_id=user_id,
                dedupe_key=key,
                title=title,
                category=category,
                priority=priority,
                status="New",
                data={
                    "description": title,
                    "reason": reason,
                    "benefit": benefit,
                    "supporting_data": evidence,
                    "action": action,
                },
            )
        )

    for task in snapshot["productivity"]["overdue"][:10]:
        add(
            f"overdue:{task['id']}:{task['due_date']}",
            f"Review overdue task: {task['title']}",
            "Productivity",
            task["priority"],
            f"This task was due on {task['due_date']}.",
            "Give the task a current deadline or decide whether it still needs doing.",
            task,
            {
                "kind": "update_task",
                "record_id": task["id"],
                "fields": {"due_date": date.today().isoformat()},
            },
        )
    for item in snapshot["unusual_expenses"]:
        add(
            f"unusual:{item['id']}",
            f"Review unusual expense: {item['title']}",
            "Finance",
            "Medium",
            "The amount is at least three times the median of other expenses in the same category and currency.",
            "Check the transaction for errors or identify an exceptional cost.",
            item,
        )
    for item in snapshot["calendar"]:
        if item["conflicts"]:
            add(
                f"calendar:{item['date']}:{sha256(repr(item['conflicts']).encode()).hexdigest()[:16]}",
                f"Review overlapping events on {item['date']}",
                "Calendar",
                "High",
                "Two or more scheduled events overlap.",
                "Free up time by moving one of the overlapping events.",
                item["conflicts"],
            )
    if (snapshot["budget_utilisation"] or 0) >= 80:
        add(
            f"budget:{date.today():%Y-%m}",
            "Review budget utilisation",
            "Finance",
            "High",
            "Recorded spending has reached at least 80% of the combined budget.",
            "Adjust discretionary spending or review planned allocations.",
            {"utilisation_percent": snapshot["budget_utilisation"]},
        )

    from app.models.task_finance import TaskBudget
    from app.services.task_finance import task_data

    task_ids = list(
        db.scalars(
            select(TaskBudget.task_id).where(
                TaskBudget.user_id == user_id,
                TaskBudget.deleted.is_(False),
            )
        )
    )
    for budget_record in task_data(db, user_id, task_ids, respect_budget_period=True):
        severity = budget_record["budget_status"]
        if severity not in ("Near Budget Limit", "Budget Reached", "Over Budget"):
            continue
        budget = budget_record["budget"]
        add(
            f"task-budget:{budget['id']}:{budget['end_date']}:{severity}",
            f"Review task budget: {budget_record['title']}",
            "Finance",
            "High" if severity == "Over Budget" else "Medium",
            f"The calculated task budget status is {severity.lower()}.",
            "Check the linked expenses, manual costs, and labour before making a budget adjustment.",
            {
                "task_id": budget_record["id"],
                "currency": budget_record["currency"],
                "budget": str(budget_record["amount"]),
                "actual_cost": str(budget_record["actual"]),
            },
        )

    productivity = snapshot["productivity"]
    week = date.today().strftime("%G-W%V")
    constrained = [day for day in snapshot["calendar"] if not day["free_09_to_17"]]
    if productivity["pending"] >= 5 and constrained:
        add(
            f"workload:{week}",
            "Review the week's workload",
            "Productivity",
            "High",
            "At least five tasks are pending and at least one weekday has a full calendar.",
            "Move lower-priority work or break longer tasks into smaller steps.",
            {
                "pending_tasks": productivity["pending"],
                "busy_days": [day["date"] for day in constrained],
            },
        )
    if len(productivity["late_completions"]) >= 3:
        add(
            f"late-completions:{week}",
            "Allow more time for similar tasks",
            "Productivity",
            "Medium",
            "Several tasks were completed after their due dates.",
            "Use actual time from previous tasks to set realistic deadlines.",
            productivity["late_completions"][:5],
        )
    upcoming = next(
        (day for day in snapshot["calendar"] if day["busy"] and day["free_09_to_17"]),
        None,
    )
    if upcoming and productivity["pending"]:
        slot = upcoming["free_09_to_17"][0]
        add(
            f"focus:{upcoming['date']}:{slot[0]}",
            "Reserve time for focused work",
            "Calendar",
            "Low",
            f"{upcoming['date']} has an opening from {slot[0]} to {slot[1]}.",
            "Reserve some of the opening for a pending priority task.",
            {"date": upcoming["date"], "start": slot[0], "end": slot[1]},
        )
    finance = snapshot["finance"]
    recurring = next(
        (
            row
            for row in finance["recurring_vs_onetime"]
            if row["label"] == "Recurring Expenses"
        ),
        None,
    )
    if recurring and recurring["amount"] > 0:
        add(
            f"recurring-review:{date.today():%Y-%m}",
            "Review recurring expenses",
            "Finance",
            "Medium",
            "Recurring expenses were recorded in the selected period.",
            "Check which subscriptions or recurring payments are still needed.",
            {"amount": recurring["amount"], "currency": finance["reporting_currency"]},
        )
    if finance["summary"]["openBillsCount"]:
        add(
            f"bills-review:{week}",
            "Review upcoming bills",
            "Finance",
            "High",
            "There are unpaid or partly paid bills in the finance schedule.",
            "Plan for due payments before making discretionary purchases.",
            {
                "open_bills": finance["summary"]["openBillsCount"],
                "amount": finance["summary"]["upcomingBillsTotal"],
                "currency": finance["reporting_currency"],
            },
        )
