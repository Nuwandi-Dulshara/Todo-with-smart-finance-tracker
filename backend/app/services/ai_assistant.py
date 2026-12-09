import re
from datetime import date, timedelta
from uuid import NAMESPACE_URL, uuid5

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.api import calendar, tasks
from app.core.config import settings
from app.models import (
    CalendarEvent,
    DashboardTask,
    DashboardTransaction,
    FinanceBill,
    RecurringTransaction,
    ScheduleReminder,
    TaskCategory,
    TransactionCategory,
)
from app.schemas.calendar import CalendarEventCreate, ScheduleReminderCreate
from app.schemas.finance import FinanceTransactionCreate
from app.schemas.tasks import TaskCreate, TaskPatch
from app.services.finance.ledger import create_finance_transaction
from app.services.personal_finance_summary import financial_summaries, money_text

ACTION_MODELS = {
    "create_task": TaskCreate,
    "update_task": TaskPatch,
    "create_transaction": FinanceTransactionCreate,
    "create_event": CalendarEventCreate,
    "create_reminder": ScheduleReminderCreate,
}


class ProposedAction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: str
    record_id: int | None = Field(default=None, gt=0)
    fields: dict


class AssistantReply(BaseModel):
    reply: str = Field(min_length=1, max_length=12000)
    action: ProposedAction | None = None


EXPLICIT_TASK = re.compile(
    r"^(?:please\s+)?(?:create|add)\s+(?:an?\s+)?"
    r"(?:(urgent|high|medium|low)[ -]priority\s+)?task\s*"
    r"(?:titled|named|called|:)\s*(?P<title>.+)$",
    re.IGNORECASE,
)
EXPLICIT_TRANSACTION = re.compile(
    r"^(?:please\s+)?(?:add|record|log)\s+([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+"
    r"([a-z]{3})\s+as\s+(?:an?\s+)?(.+?)\s+(expense|income)"
    r"(?:\s+(today|yesterday|on\s+\d{4}-\d{2}-\d{2}))?[.!]?$",
    re.IGNORECASE,
)
CLAIMED_WRITE = re.compile(
    r"\b(?:task|transaction|expense|income|event|reminder|record)\s+"
    r"(?:(?:was|is|has been)\s+)?(?:created|added|updated|saved|deleted|scheduled)\b"
    r"|\b(?:i (?:have |just )?|i've )(?:created|added|updated|saved|deleted|scheduled)\b",
    re.IGNORECASE,
)


def explicit_proposal(content, today, categories):
    """Recognize unambiguous forms so a small model cannot skip the confirmation step."""
    match = EXPLICIT_TASK.fullmatch(content)
    if match:
        title = match["title"].strip()
        fields = {"priority": (match[1] or "Medium").capitalize()}
        due = re.search(
            r"\s+(?:for\s+|due\s+)(tomorrow|today|\d{4}-\d{2}-\d{2})[.!]?$",
            title,
            re.IGNORECASE,
        )
        if due:
            when = due[1].lower()
            fields["due_date"] = {
                "today": today.isoformat(),
                "tomorrow": (today + timedelta(days=1)).isoformat(),
            }.get(when, when)
            title = title[: due.start()]
        fields["title"] = title.strip(" \"'")
        return AssistantReply(
            reply="Review the proposed task before saving.",
            action=ProposedAction(
                kind="create_task",
                fields=fields,
            ),
        )

    match = EXPLICIT_TRANSACTION.fullmatch(content)
    if match:
        amount, currency, name, kind, when = match.groups()
        dates = {
            "today": today.isoformat(),
            "yesterday": (today - timedelta(days=1)).isoformat(),
        }
        when = (when or "today").lower().removeprefix("on ")
        fields = {
            "title": name,
            "type": kind.lower(),
            "amount": amount.replace(",", ""),
            "currency_code": currency.upper(),
            "date": dates.get(when, when),
        }
        category = next(
            (
                record
                for record in categories
                if record[1].casefold() == name.casefold() and record[2] == kind.lower()
            ),
            None,
        )
        if category:
            fields["category_id"] = category[0]
        return AssistantReply(
            reply="Review the proposed transaction before saving.",
            action=ProposedAction(
                kind="create_transaction",
                fields=fields,
            ),
        )
    return None


def grounded_answer(content, context):
    prompt = content.lower().strip(" ?.!").replace("?", "")
    summary_queries = {
        "how much have i saved this month": ("savings", "month_activity", "Net savings this month"),
        "how much money do other people owe me": ("loans", "receivables", "Outstanding loan receivables"),
        "summarize my shared expenses": ("groups", "total", "Recorded shared spending"),
    }
    if prompt in summary_queries and "personal_finance" in context:
        kind, key, label = summary_queries[prompt]
        rows = [row for row in context["personal_finance"] if row["kind"] == kind]
        return f"{label}: " + (", ".join(money_text(row, key) for row in rows) or "no recorded activity.")
    if prompt in {"show my overdue tasks", "show overdue tasks"}:
        rows = context["overdue_tasks"]
        if not rows:
            return "There are no overdue tasks in your workspace."
        return "\n".join(
            f"? {row['title']} ? due {row['due_date']} ? {row['priority']}"
            for row in rows
        )
    if prompt in {"how much did i spend this month", "show my spending this month"}:
        amount = context["month_to_date"]["totalExpenses"]
        return (
            f"Recorded expenses this month total {context['currency']} {amount:,.2f}."
        )
    if prompt in {"show my upcoming bills", "show upcoming bills"}:
        rows = [row for row in context["bills"] if row[1] >= context["today"]]
        if not rows:
            return "There are no upcoming unpaid bills in your workspace."
        return "\n".join(
            f"? {name} ? due {due} ? balance {currency} {amount:,.2f}"
            for name, due, amount, currency in rows
        )
    if prompt in {"show my available time tomorrow", "show my available time today"}:
        index = 1 if prompt.endswith("tomorrow") else 0
        day = context["available_hours_and_conflicts"][index]
        slots = ", ".join(f"{start}?{end}" for start, end in day["free_09_to_17"])
        if not slots:
            return f"Your calendar has no open slots between 09:00 and 17:00 on {day['date']}."
        return f"Your calendar is open on {day['date']} between these times ({context['timezone']}): {slots}."
    if prompt in {
        "summarise my productivity this week",
        "summarize my productivity this week",
    }:
        week = context["week_to_date_productivity"]
        return f"This week you completed {week['completed']} tasks and tracked {week['minutes']} minutes."
    return None


def validate_action(action: ProposedAction):
    schema = ACTION_MODELS.get(action.kind)
    if schema is None or (action.kind == "update_task") != (
        action.record_id is not None
    ):
        raise ValueError("Unsupported action or missing task ID.")
    allowed = set(schema.model_fields) | {
        field.alias for field in schema.model_fields.values() if field.alias
    }
    if set(action.fields) - allowed:
        raise ValueError("Action contains unsupported fields.")
    payload = schema.model_validate(action.fields)
    return payload


def execute_action(db, user, action: ProposedAction, key: str):
    payload = validate_action(action)
    if action.kind == "create_task":
        record = tasks._persist_new_task(
            db, user.id, payload, request_key=uuid5(NAMESPACE_URL, key), commit=False
        )
        return record.id
    if action.kind == "update_task":
        return tasks.apply_task_patch(
            action.record_id, payload, user, db, commit=False
        )["id"]
    if action.kind == "create_transaction":
        record = create_finance_transaction(
            db,
            user.id,
            payload.model_dump(),
            request_key=uuid5(NAMESPACE_URL, key),
            performed_by=user.full_name,
        )
        return record.id
    if action.kind == "create_event":
        return calendar.persist_event(payload, user, db, commit=False)["id"]
    return calendar.persist_reminder(payload, user, db, commit=False)["id"]


def ask_ollama(messages):
    try:
        with httpx.Client(timeout=75, trust_env=False) as client:
            response = client.post(
                f"{settings.OLLAMA_URL.rstrip('/')}/api/chat",
                json={
                    "model": settings.OLLAMA_MODEL,
                    "stream": False,
                    "format": AssistantReply.model_json_schema(),
                    "options": {"temperature": 0, "num_ctx": 8192},
                    "messages": messages,
                },
            )
            response.raise_for_status()
            data = response.json()
        return AssistantReply.model_validate_json(data["message"]["content"])
    except (httpx.HTTPError, KeyError, ValueError, TypeError) as exc:
        raise HTTPException(
            503,
            "The local Ollama model did not return a usable response. Check Ollama and the configured model.",
        ) from exc


def workspace_context(db, user_id, today: date, timezone: str):
    from app.services.ai_insights import insight_snapshot

    start = today.replace(day=1)
    metrics = insight_snapshot(db, user_id, start, today, timezone=timezone)
    week_start = today - timedelta(days=today.weekday())
    from app.models import TimeEntry

    week_entries = list(
        db.scalars(
            select(TimeEntry.duration_seconds).where(
                TimeEntry.user_id == user_id,
                TimeEntry.entry_date.between(week_start, today),
            )
        )
    )
    week_created = metrics["productivity"]["completion_trend"]
    if week_start < start:
        week_metrics = insight_snapshot(
            db, user_id, week_start, today, timezone=timezone
        )
        week_created = week_metrics["productivity"]["completion_trend"]

    tasks_data = db.scalars(
        select(DashboardTask)
        .where(
            DashboardTask.user_id == user_id,
            DashboardTask.bucket == "active",
        )
        .order_by(DashboardTask.completed, DashboardTask.due_date, DashboardTask.id)
        .limit(45)
    )
    events = db.scalars(
        select(CalendarEvent)
        .where(
            CalendarEvent.user_id == user_id,
            CalendarEvent.start_date <= today + timedelta(days=14),
            CalendarEvent.status == "Scheduled",
        )
        .order_by(CalendarEvent.start_date)
        .limit(35)
    )
    bills = db.scalars(
        select(FinanceBill)
        .where(
            FinanceBill.user_id == user_id,
            FinanceBill.status.in_(["Unpaid", "Partially Paid"]),
        )
        .order_by(FinanceBill.due_date)
        .limit(20)
    )
    categories = db.scalars(
        select(TransactionCategory)
        .where(
            TransactionCategory.user_id == user_id,
            TransactionCategory.status == "Active",
        )
        .limit(60)
    )
    transactions = db.scalars(
        select(DashboardTransaction)
        .where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.bucket != "deleted",
            DashboardTransaction.status == "Completed",
            DashboardTransaction.is_transfer.is_(False),
        )
        .order_by(DashboardTransaction.date.desc())
        .limit(15)
    )
    recurring = db.scalars(
        select(RecurringTransaction)
        .where(
            RecurringTransaction.user_id == user_id,
            RecurringTransaction.status == "Active",
            RecurringTransaction.next_occurrence_date.is_not(None),
        )
        .order_by(RecurringTransaction.next_occurrence_date)
        .limit(12)
    )
    reminders = db.scalars(
        select(ScheduleReminder)
        .where(
            ScheduleReminder.user_id == user_id,
            ScheduleReminder.status.in_(["Active", "Snoozed"]),
            ScheduleReminder.scheduled_date >= today,
        )
        .order_by(ScheduleReminder.scheduled_date)
        .limit(12)
    )
    task_categories = db.scalars(
        select(TaskCategory).where(TaskCategory.user_id == user_id).limit(30)
    )
    from app.models import WorkspaceProject
    from app.models.task_finance import ProjectTask
    from app.services.task_finance import task_data

    top_tasks = list(tasks_data)
    membership = list(
        db.execute(
            select(ProjectTask.task_id, WorkspaceProject.name)
            .join(
                WorkspaceProject,
                WorkspaceProject.id == ProjectTask.project_id,
            )
            .where(ProjectTask.user_id == user_id, WorkspaceProject.user_id == user_id)
        )
    )
    finance_tasks = task_data(
        db,
        user_id,
        sorted({task.id for task in top_tasks} | {row[0] for row in membership}),
        currency=metrics["finance"]["reporting_currency"],
    )
    financial_context = [
        {
            key: row[key]
            for key in (
                "id",
                "title",
                "currency",
                "amount",
                "expense",
                "income",
                "actual",
                "remaining",
            )
        }
        | {"projects": [name for task_id, name in membership if task_id == row["id"]]}
        for row in finance_tasks
    ]
    return {
        "today": today,
        "task_finance": financial_context[:45],
        "personal_finance": financial_summaries(db, user_id, today),
        "week_to_date_productivity": {
            "completed": sum(
                count
                for day, count in week_created.items()
                if day >= week_start.isoformat()
            ),
            "minutes": round(sum(week_entries) / 60),
        },
        "overdue_tasks": metrics["productivity"]["overdue"],
        "timezone": timezone,
        "month_to_date": metrics["finance"]["summary"],
        "currency": metrics["finance"]["reporting_currency"],
        "budget_utilisation": metrics["budget_utilisation"],
        "available_hours_and_conflicts": [
            {key: entry[key] for key in ("date", "free_09_to_17", "conflicts")}
            for entry in metrics["calendar"]
        ],
        "tasks": [
            [t.id, t.title, t.due_date, t.due_time, t.priority, t.status]
            for t in top_tasks
        ],
        "events": [
            [e.title, e.start_date, e.start_time, e.end_date, e.end_time, e.all_day]
            for e in events
        ],
        "bills": [
            [b.name, b.due_date, b.amount - b.paid_amount, b.currency_code]
            for b in bills
        ],
        "transaction_categories": [
            [c.id, c.name, c.transaction_type] for c in categories
        ],
        "task_categories": [
            [category.id, category.name] for category in task_categories
        ],
        "recent_transactions_title_type_amount_currency_date": [
            [row.title, row.type, row.amount, row.currency_code, row.date]
            for row in transactions
        ],
        "recurring_payments_title_amount_currency_next_date": [
            [row.title, row.amount, row.currency_code, row.next_occurrence_date]
            for row in recurring
        ],
        "reminders_name_date_time": [
            [row.name, row.scheduled_date, row.scheduled_time] for row in reminders
        ],
        "highest_spending_categories": metrics["finance"]["top_expense_categories"][:5],
        "unusual_expenses": metrics["unusual_expenses"][:5],
        "budget_items": metrics["finance"]["budget_vs_actual"][:8],
        "productivity": {
            key: metrics["productivity"][key]
            for key in ("completed", "pending", "recurring_completed")
        },
    }
