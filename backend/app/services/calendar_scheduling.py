from calendar import monthrange
from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models import (
    CalendarEvent,
    CalendarNotification,
    DashboardTask,
    DashboardTransaction,
    FinanceBill,
    FinanceBudget,
    RecurringTransaction,
    ScheduleReminder,
    TaskSubtask,
    User,
    WorkspaceProject,
)
from app.services.finance.ledger import (
    ensure_default_currency,
    evaluate_budgets_for_user,
    get_currency_map,
    q_money,
    record_finance_activity,
    soft_delete_transaction,
    tx_amount_in_currency,
    update_finance_transaction,
    utc_iso,
)
from app.services.finance.recurrence import (
    preview_upcoming_dates,
    process_due_recurring_transactions,
)
from app.services.recurring_tasks import process_due_recurring_tasks
from app.services.tasks import change_task, lock_owner

EVENT_TYPE_COLORS: dict[str, str] = {
    "Tasks": "#3b82f6",
    "Subtasks": "#06b6d4",
    "Personal Events": "#8b5cf6",
    "Project Deadlines": "#ec4899",
    "Reminders": "#f59e0b",
    "Bills and Payments": "#ef4444",
    "Recurring Transactions": "#14b8a6",
    "Upcoming Income": "#10b981",
    "Upcoming Expenses": "#f97316",
}


def resolve_tz(tz_name: str | None) -> ZoneInfo:
    if not tz_name:
        return ZoneInfo("UTC")
    try:
        return ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        return ZoneInfo("UTC")


def parse_hhmm(hhmm: str | None, default_hour: int = 9, default_min: int = 0) -> time:
    if hhmm and len(hhmm) == 5 and hhmm[2] == ":":
        h_str, m_str = hhmm.split(":")
        if h_str.isdigit() and m_str.isdigit():
            h, m = int(h_str), int(m_str)
            if 0 <= h <= 23 and 0 <= m <= 59:
                return time(h, m)
    return time(default_hour, default_min)


def compute_trigger_utc(
    sched_date: date, sched_time: str | None, tz_name: str | None = "UTC"
) -> datetime:
    tz = resolve_tz(tz_name)
    local_dt = datetime.combine(sched_date, parse_hhmm(sched_time), tzinfo=tz)
    return local_dt.astimezone(UTC)


def step_recurring_date(
    current: date,
    frequency: str,
    interval: int = 1,
    repeat_unit: str = "days",
) -> date:
    step = max(1, interval)
    if frequency == "Daily" or (frequency == "Custom" and repeat_unit == "days"):
        return current + timedelta(days=step)
    if frequency == "Weekly" or (frequency == "Custom" and repeat_unit == "weeks"):
        return current + timedelta(weeks=step)
    if frequency == "Monthly" or (frequency == "Custom" and repeat_unit == "months"):
        total_m = (current.year * 12 + (current.month - 1)) + step
        yr = total_m // 12
        mo = (total_m % 12) + 1
        return date(yr, mo, min(current.day, monthrange(yr, mo)[1]))
    if frequency == "Yearly" or (frequency == "Custom" and repeat_unit == "years"):
        yr = current.year + step
        return date(
            yr, current.month, min(current.day, monthrange(yr, current.month)[1])
        )
    return current + timedelta(days=step)


def reminder_label_for_minutes(minutes: int | None) -> str:
    if minutes is None:
        return "None"
    mapping = {
        0: "At time of event",
        5: "5 minutes before",
        15: "15 minutes before",
        30: "30 minutes before",
        60: "1 hour before",
        1440: "1 day before",
    }
    return mapping.get(minutes, f"{minutes} minutes before")


def sync_event_companion_reminder(db: Session, event: CalendarEvent) -> None:
    existing = db.scalar(
        select(ScheduleReminder).where(
            ScheduleReminder.user_id == event.user_id,
            ScheduleReminder.linked_event_id == event.id,
        )
    )
    if event.reminder_minutes_before is None or event.status in {
        "Completed",
        "Cancelled",
    }:
        if existing is not None:
            if event.status == "Completed":
                existing.status = "Completed"
                existing.next_trigger_at = None
                existing.completed_at = datetime.now(UTC)
            else:
                db.delete(existing)
            db.flush()
        return

    base_t = parse_hhmm(event.start_time, 9, 0)
    event_dt = datetime.combine(event.start_date, base_t, tzinfo=UTC)
    rem_dt = event_dt - timedelta(minutes=event.reminder_minutes_before)
    rem_date = rem_dt.date()
    rem_time = f"{rem_dt.hour:02d}:{rem_dt.minute:02d}"
    now = datetime.now(UTC)
    freq = "Once" if event.recurrence_type == "None" else event.recurrence_type

    if existing is None:
        existing = ScheduleReminder(
            user_id=event.user_id,
            name=f"Event: {event.title}"[:140],
            reminder_type="Personal Reminder",
            description=event.description[:500],
            scheduled_date=rem_date,
            scheduled_time=rem_time,
            next_trigger_at=rem_dt,
            priority=event.priority,
            linked_record_type="event",
            linked_record_id=event.id,
            linked_event_id=event.id,
            frequency=freq,
            repeat_interval=event.repeat_interval,
            repeat_unit=event.repeat_unit,
            end_date=event.recurrence_end_date,
            notification_method="In-App",
            status="Active",
            timezone="UTC",
            created_at=now,
            updated_at=now,
        )
        db.add(existing)
    else:
        existing.name = f"Event: {event.title}"[:140]
        existing.description = event.description[:500]
        existing.scheduled_date = rem_date
        existing.scheduled_time = rem_time
        existing.next_trigger_at = rem_dt
        existing.priority = event.priority
        existing.frequency = freq
        existing.repeat_interval = event.repeat_interval
        existing.repeat_unit = event.repeat_unit
        existing.end_date = event.recurrence_end_date
        if existing.status in {"Completed", "Missed"}:
            existing.status = "Active"
        existing.updated_at = now
    db.flush()


def _emit_notification_once(
    db: Session,
    *,
    user_id: int,
    dedupe_key: str,
    notification_type: str,
    title: str,
    message: str,
    priority: str = "Medium",
    reminder_id: int | None = None,
    target_route: str | None = None,
    when: datetime | None = None,
) -> bool:
    exists = db.scalar(
        select(CalendarNotification.id).where(
            CalendarNotification.user_id == user_id,
            CalendarNotification.dedupe_key == dedupe_key,
        )
    )
    if exists is not None:
        return False

    now = when or datetime.now(UTC)
    notif = CalendarNotification(
        user_id=user_id,
        dedupe_key=dedupe_key[:160],
        notification_type=notification_type[:40],
        title=title[:160],
        message=message[:600],
        priority=priority,
        reminder_id=reminder_id,
        target_route=target_route,
        is_read=False,
        triggered_at=now,
        created_at=now,
    )
    try:
        with db.begin_nested():
            db.add(notif)
            db.flush()
        return True
    except IntegrityError:
        return False


def process_due_reminders_and_notifications(
    db: Session, user_id: int | None = None
) -> int:
    """Evaluate reminders and cross-module schedules to emit deduplicated in-app notifications."""
    now = datetime.now(UTC)
    today = date.today()
    tomorrow = today + timedelta(days=1)

    user_ids = (
        [user_id] if user_id is not None else list(db.scalars(select(User.id)).all())
    )
    created = 0

    for uid in user_ids:
        # 1. Schedule Reminders (Active & Snoozed)
        reminders = db.scalars(
            select(ScheduleReminder).where(
                ScheduleReminder.user_id == uid,
                ScheduleReminder.status.in_(["Active", "Snoozed"]),
            )
        ).all()

        for rem in reminders:
            trigger = (
                rem.snoozed_until if rem.status == "Snoozed" else rem.next_trigger_at
            )
            if trigger is None:
                trigger = compute_trigger_utc(
                    rem.scheduled_date, rem.scheduled_time, rem.timezone
                )
                rem.next_trigger_at = trigger

            trigger_utc = (
                trigger.replace(tzinfo=UTC)
                if trigger.tzinfo is None
                else trigger.astimezone(UTC)
            )
            if trigger_utc <= now:
                key = f"rem:{rem.id}:{trigger_utc.strftime('%Y%m%d%H%M')}"
                if rem.notification_method != "Silent Log" and _emit_notification_once(
                    db,
                    user_id=uid,
                    dedupe_key=key,
                    notification_type="Reminder Due",
                    title=rem.name,
                    message=rem.description
                    or f"{rem.reminder_type} scheduled for {rem.scheduled_date.isoformat()} {rem.scheduled_time}.",
                    priority=rem.priority,
                    reminder_id=rem.id,
                    target_route=f"/calendar/reminders-and-schedules/{rem.id}",
                    when=now,
                ):
                    created += 1
                rem.last_notified_at = now
                rem.snoozed_until = None

                if rem.frequency == "Once":
                    # Mark Missed if more than 24h past scheduled trigger and still uncompleted
                    if now - trigger_utc > timedelta(hours=24):
                        rem.status = "Missed"
                    else:
                        rem.status = "Active"
                else:
                    next_d = step_recurring_date(
                        rem.scheduled_date,
                        rem.frequency,
                        rem.repeat_interval,
                        rem.repeat_unit,
                    )
                    if rem.end_date and next_d > rem.end_date:
                        rem.status = "Completed"
                        rem.next_trigger_at = None
                        rem.completed_at = now
                    else:
                        rem.scheduled_date = next_d
                        rem.next_trigger_at = compute_trigger_utc(
                            next_d, rem.scheduled_time, rem.timezone
                        )
                        rem.status = "Active"
                rem.updated_at = now

        # 2. Overdue & Upcoming Task Deadlines
        tasks = db.scalars(
            select(DashboardTask).where(
                DashboardTask.user_id == uid,
                DashboardTask.bucket == "active",
                DashboardTask.status.not_in(["Completed", "Cancelled"]),
                DashboardTask.due_date.is_not(None),
            )
        ).all()
        for t in tasks:
            if t.due_date is None:
                continue
            if t.due_date < today:
                if _emit_notification_once(
                    db,
                    user_id=uid,
                    dedupe_key=f"overdue_task:{t.id}:{today.isoformat()}",
                    notification_type="Overdue Task",
                    title=f"Overdue Task: {t.title}",
                    message=f"Task #{t.id} was due on {t.due_date.isoformat()}.",
                    priority="Urgent" if t.priority == "Urgent" else "High",
                    target_route=f"/task-management/all-tasks/{t.id}",
                    when=now,
                ):
                    created += 1
            elif t.due_date in {today, tomorrow} and _emit_notification_once(
                db,
                user_id=uid,
                dedupe_key=f"upcoming_task:{t.id}:{t.due_date.isoformat()}",
                notification_type="Upcoming Deadline",
                title=f"Deadline Approaching: {t.title}",
                message=f"Task #{t.id} is due {'today' if t.due_date == today else 'tomorrow'} ({t.due_date.isoformat()}).",
                priority=t.priority,
                target_route=f"/task-management/all-tasks/{t.id}",
                when=now,
            ):
                created += 1

        # 3. Project Deadlines (due today/tomorrow or overdue)
        projects = db.scalars(
            select(WorkspaceProject).where(
                WorkspaceProject.user_id == uid,
                WorkspaceProject.status == "Active",
                WorkspaceProject.target_date.is_not(None),
            )
        ).all()
        for p in projects:
            if (
                p.target_date
                and p.target_date <= tomorrow
                and _emit_notification_once(
                    db,
                    user_id=uid,
                    dedupe_key=f"proj_deadline:{p.id}:{p.target_date.isoformat()}",
                    notification_type="Upcoming Deadline",
                    title=f"Project Deadline: {p.name}",
                    message=f"Project '{p.name}' target deadline is {p.target_date.isoformat()}.",
                    priority=p.priority,
                    target_route="/calendar/today-and-upcoming",
                    when=now,
                )
            ):
                created += 1

        # 4. Bill Payment Notifications
        bills = db.scalars(
            select(FinanceBill).where(
                FinanceBill.user_id == uid,
                FinanceBill.bucket == "active",
                FinanceBill.status.in_(["Unpaid", "Partially Paid"]),
            )
        ).all()
        for b in bills:
            rem_cutoff = b.reminder_date or (
                b.due_date - timedelta(days=b.reminder_days_before or 3)
            )
            if today >= rem_cutoff:
                rem_amt = max(
                    Decimal("0.00"), Decimal(b.amount) - Decimal(b.paid_amount)
                )
                is_over = b.due_date < today
                if _emit_notification_once(
                    db,
                    user_id=uid,
                    dedupe_key=f"bill_due:{b.id}:{b.due_date.isoformat()}:{'over' if is_over else 'rem'}",
                    notification_type="Bill Payment Due",
                    title=f"{'Overdue Bill' if is_over else 'Upcoming Bill'}: {b.name}",
                    message=f"{rem_amt:.2f} {b.currency_code} due on {b.due_date.isoformat()}.",
                    priority="Urgent" if is_over else b.priority,
                    target_route=f"/finance/bills-upcoming-transactions/{b.id}",
                    when=now,
                ):
                    created += 1

        # 5. Budget Threshold & Overrun Notifications
        has_budget = db.scalar(
            select(FinanceBudget.id).where(FinanceBudget.user_id == uid)
        )
        if has_budget is not None:
            for b_eval in evaluate_budgets_for_user(db, uid):
                if b_eval["status"] == "Active" and b_eval["health_status"] in {
                    "Near Limit",
                    "Exceeded",
                }:
                    state_tag = b_eval["health_status"].lower().replace(" ", "_")
                    if _emit_notification_once(
                        db,
                        user_id=uid,
                        dedupe_key=f"budget_alert:{b_eval['id']}:{b_eval['start_date']}:{state_tag}",
                        notification_type="Budget Threshold",
                        title=f"Budget {b_eval['health_status']}: {b_eval['name']}",
                        message=f"Used {b_eval['usage_percent']:.1f}% ({b_eval['currency_symbol']}{b_eval['spent_amount']:.2f} of {b_eval['currency_symbol']}{b_eval['amount']:.2f}).",
                        priority="Urgent"
                        if b_eval["health_status"] == "Exceeded"
                        else "High",
                        target_route=f"/finance/budget-management/{b_eval['id']}",
                        when=now,
                    ):
                        created += 1

        # 6. Recurring Transaction Notifications
        rec_txs = db.scalars(
            select(RecurringTransaction).where(
                RecurringTransaction.user_id == uid,
                RecurringTransaction.status == "Active",
                RecurringTransaction.next_occurrence_date.is_not(None),
            )
        ).all()
        for r in rec_txs:
            if r.next_occurrence_date is None:
                continue
            lead_days = max(1, r.reminder_days_before or 1)
            if today >= (
                r.next_occurrence_date - timedelta(days=lead_days)
            ) and _emit_notification_once(
                db,
                user_id=uid,
                dedupe_key=f"rec_tx:{r.id}:{r.next_occurrence_date.isoformat()}",
                notification_type="Recurring Transaction",
                title=f"Scheduled {r.type.capitalize()}: {r.title}",
                message=f"{r.amount:.2f} {r.currency_code} scheduled for {r.next_occurrence_date.isoformat()}.",
                priority="Medium",
                target_route=f"/finance/recurring-transactions/{r.id}",
                when=now,
            ):
                created += 1

    db.commit()
    return created


def snooze_schedule_reminder(
    db: Session,
    rem: ScheduleReminder,
    preset: str,
    custom_date: date | None = None,
    custom_time: str | None = None,
) -> ScheduleReminder:
    now = datetime.now(UTC)
    if preset == "5_minutes":
        until = now + timedelta(minutes=5)
    elif preset == "15_minutes":
        until = now + timedelta(minutes=15)
    elif preset == "30_minutes":
        until = now + timedelta(minutes=30)
    elif preset == "1_hour":
        until = now + timedelta(hours=1)
    elif preset == "tomorrow":
        tom = date.today() + timedelta(days=1)
        until = compute_trigger_utc(tom, rem.scheduled_time or "09:00", rem.timezone)
        rem.scheduled_date = tom
    else:
        c_date = custom_date or (date.today() + timedelta(days=1))
        c_time = custom_time or rem.scheduled_time or "09:00"
        until = compute_trigger_utc(c_date, c_time, rem.timezone)
        rem.scheduled_date = c_date
        rem.scheduled_time = c_time

    rem.snoozed_until = until
    rem.next_trigger_at = until
    rem.status = "Snoozed"
    rem.updated_at = now
    db.flush()
    return rem


def _section_for_date(d: date, today: date, is_completed: bool) -> str:
    if is_completed:
        return "Completed"
    delta = (d - today).days
    if delta < 0:
        return "Overdue"
    if delta == 0:
        return "Today"
    if delta == 1:
        return "Tomorrow"
    if delta <= 7:
        return "Next 7 Days"
    if delta <= 30:
        return "Next 30 Days"
    return "Later"


def _expand_calendar_event_occurrences(
    ev: CalendarEvent, window_start: date, window_end: date
) -> list[tuple[date, date]]:
    span = max(0, (ev.end_date - ev.start_date).days)
    if ev.recurrence_type == "None":
        if ev.end_date < window_start or ev.start_date > window_end:
            return []
        return [(ev.start_date, ev.end_date)]

    occurrences: list[tuple[date, date]] = []
    curr = ev.start_date
    seen: set[date] = set()
    cap = 400
    while curr <= window_end and len(occurrences) < cap:
        if ev.recurrence_end_date and curr > ev.recurrence_end_date:
            break
        if curr in seen:
            break
        seen.add(curr)
        occ_end = curr + timedelta(days=span)
        if occ_end >= window_start:
            occurrences.append((curr, occ_end))
        curr = step_recurring_date(
            curr, ev.recurrence_type, ev.repeat_interval, ev.repeat_unit
        )
    return occurrences


def build_unified_calendar_feed(
    db: Session,
    user_id: int,
    *,
    start_date: date,
    end_date: date,
    search: str | None = None,
    event_type: str | None = None,
    category: str | None = None,
    project_id: int | None = None,
    priority: str | None = None,
    status: str | None = None,
) -> dict:
    process_due_recurring_tasks(db, user_id)
    process_due_recurring_transactions(db, user_id)
    process_due_reminders_and_notifications(db, user_id)

    today = date.today()
    default_curr = ensure_default_currency(db, user_id)
    currencies = get_currency_map(db, user_id)
    rep_code = default_curr.code.upper()
    rep_symbol = default_curr.symbol
    rep_prec = default_curr.decimal_precision

    projects = {
        p.id: p
        for p in db.scalars(
            select(WorkspaceProject).where(WorkspaceProject.user_id == user_id)
        ).all()
    }

    raw_items: list[dict] = []
    seen_uids: set[str] = set()

    def push(item: dict) -> None:
        if item["uid"] in seen_uids:
            return
        seen_uids.add(item["uid"])
        raw_items.append(item)

    # 1. Native Calendar Events (Personal Events, Project Deadlines, Meetings, etc.)
    events = db.scalars(
        select(CalendarEvent).where(CalendarEvent.user_id == user_id)
    ).all()
    for ev in events:
        proj = projects.get(ev.linked_project_id) if ev.linked_project_id else None
        completed_dates = set(ev.completed_occurrences or [])
        for occ_start, occ_end in _expand_calendar_event_occurrences(
            ev, start_date, end_date
        ):
            occ_iso = occ_start.isoformat()
            is_comp = ev.status == "Completed" or occ_iso in completed_dates
            is_canc = ev.status == "Cancelled"
            eff_status = "Completed" if is_comp else ev.status
            is_over = not is_comp and not is_canc and occ_end < today
            push(
                {
                    "uid": f"event:{ev.id}:{occ_iso}",
                    "id": ev.id,
                    "source_type": "event",
                    "title": ev.title,
                    "event_type": ev.event_type,
                    "description": ev.description or ev.location or "",
                    "category": ev.category_name or ev.event_type,
                    "project_id": ev.linked_project_id,
                    "project_name": proj.name if proj else "",
                    "start_date": occ_iso,
                    "end_date": occ_end.isoformat(),
                    "start_time": "" if ev.all_day else (ev.start_time or ""),
                    "end_time": "" if ev.all_day else (ev.end_time or ""),
                    "all_day": bool(ev.all_day or not ev.start_time),
                    "color": ev.color
                    or EVENT_TYPE_COLORS.get(ev.event_type, "#8b5cf6"),
                    "priority": ev.priority,
                    "status": eff_status,
                    "is_completed": is_comp,
                    "is_overdue": is_over,
                    "section": _section_for_date(occ_start, today, is_comp),
                    "amount": None,
                    "currency_symbol": rep_symbol,
                    "can_drag": True,
                    "can_reschedule": True,
                    "can_complete": not is_comp,
                    "can_edit": True,
                    "can_delete": True,
                    "view_route": f"/calendar/calendar/events/{ev.id}",
                    "edit_route": f"/calendar/calendar/events/{ev.id}/edit",
                }
            )

    # 2. Project Deadlines from WorkspaceProject
    for proj in projects.values():
        if proj.target_date is None or proj.status == "Cancelled":
            continue
        if proj.target_date < start_date or proj.target_date > end_date:
            continue
        is_comp = proj.status == "Completed"
        is_over = not is_comp and proj.target_date < today
        push(
            {
                "uid": f"project:{proj.id}",
                "id": proj.id,
                "source_type": "project",
                "title": f"Project Deadline: {proj.name}",
                "event_type": "Project Deadlines",
                "description": proj.description or "",
                "category": "Project",
                "project_id": proj.id,
                "project_name": proj.name,
                "start_date": proj.target_date.isoformat(),
                "end_date": proj.target_date.isoformat(),
                "start_time": "",
                "end_time": "",
                "all_day": True,
                "color": proj.color or EVENT_TYPE_COLORS["Project Deadlines"],
                "priority": proj.priority,
                "status": proj.status,
                "is_completed": is_comp,
                "is_overdue": is_over,
                "section": _section_for_date(proj.target_date, today, is_comp),
                "amount": None,
                "currency_symbol": rep_symbol,
                "can_drag": True,
                "can_reschedule": True,
                "can_complete": not is_comp,
                "can_edit": False,
                "can_delete": True,
                "view_route": "/calendar/today-and-upcoming",
                "edit_route": None,
            }
        )

    from app.models.task_finance import ProjectFinanceSettings, ProjectTask, TaskBudget

    memberships = defaultdict(list)
    for membership in db.scalars(
        select(ProjectTask).where(ProjectTask.user_id == user_id)
    ):
        if membership.project_id in projects:
            memberships[membership.task_id].append(membership.project_id)

    def financial_date(
        source, record_id, day, title, kind, category_name, details, view, project=None
    ):
        if not day or not start_date <= day <= end_date:
            return
        push(
            {
                "uid": f"{source}:{record_id}",
                "id": record_id,
                "source_type": source,
                "title": title,
                "event_type": kind,
                "description": details,
                "category": category_name,
                "project_id": project.id if project else None,
                "project_name": project.name if project else "",
                "start_date": day.isoformat(),
                "end_date": day.isoformat(),
                "start_time": "",
                "end_time": "",
                "all_day": True,
                "color": EVENT_TYPE_COLORS[kind],
                "priority": "Medium",
                "status": "Scheduled",
                "is_completed": False,
                "is_overdue": day < today,
                "section": _section_for_date(day, today, False),
                "amount": None,
                "currency_symbol": rep_symbol,
                "view_route": view,
                "edit_route": None,
                "can_drag": False,
                "can_edit": False,
                "can_reschedule": False,
                "can_complete": False,
                "can_delete": False,
            }
        )

    settings = db.scalars(
        select(ProjectFinanceSettings).where(
            ProjectFinanceSettings.user_id == user_id,
            ProjectFinanceSettings.archived.is_(False),
        )
    )
    for setting in settings:
        proj = projects.get(setting.project_id)
        if proj and proj.status != "Cancelled":
            financial_date(
                "project_start",
                proj.id,
                setting.start_date,
                f"Project Start: {proj.name}",
                "Project Deadlines",
                "Project",
                proj.description,
                f"/task-expense-integration/project-financial-insights?project={proj.id}",
                proj,
            )
    active_budgets = db.execute(
        select(TaskBudget, DashboardTask)
        .join(
            DashboardTask,
            DashboardTask.id == TaskBudget.task_id,
        )
        .where(
            TaskBudget.user_id == user_id,
            DashboardTask.user_id == user_id,
            TaskBudget.deleted.is_(False),
            DashboardTask.bucket == "active",
            TaskBudget.end_date.between(start_date, end_date),
        )
    )
    for budget, task in active_budgets:
        linked_projects = memberships[task.id]
        entry_project = (
            projects.get(project_id)
            if project_id in linked_projects
            else projects.get(linked_projects[0])
            if linked_projects
            else None
        )
        financial_date(
            "task_budget",
            budget.id,
            budget.end_date,
            f"Budget Ends: {budget.name}",
            "Tasks",
            "Task Budget",
            budget.description,
            f"/task-expense-integration/task-budget-cost-tracking?task={task.id}",
            entry_project,
        )

    # 3. Tasks & Subtasks from Task Management
    tasks = db.scalars(
        select(DashboardTask)
        .options(selectinload(DashboardTask.subtasks_rel))
        .where(
            DashboardTask.user_id == user_id,
            DashboardTask.bucket == "active",
        )
    ).all()
    for t in tasks:
        sched_d = t.due_date or t.start_date
        if sched_d is None or t.status == "Cancelled":
            continue
        if sched_d < start_date or sched_d > end_date:
            continue
        task_projects = memberships[t.id]
        raw_proj_id = (
            project_id
            if project_id in task_projects
            else (t.details or {}).get("project_id")
            or (task_projects[0] if task_projects else None)
        )
        proj_obj = projects.get(int(raw_proj_id)) if raw_proj_id else None
        is_comp = t.status == "Completed" or bool(t.completed)
        is_over = not is_comp and t.due_date is not None and t.due_date < today

        push(
            {
                "uid": f"task:{t.id}",
                "id": t.id,
                "source_type": "task",
                "title": t.title,
                "event_type": "Tasks",
                "description": t.description or "",
                "category": t.category,
                "project_id": proj_obj.id if proj_obj else None,
                "project_name": proj_obj.name if proj_obj else "",
                "start_date": sched_d.isoformat(),
                "end_date": sched_d.isoformat(),
                "start_time": t.due_time or "",
                "end_time": "",
                "all_day": not bool(t.due_time),
                "color": EVENT_TYPE_COLORS["Tasks"],
                "priority": t.priority,
                "status": t.status,
                "is_completed": is_comp,
                "is_overdue": is_over,
                "section": _section_for_date(sched_d, today, is_comp),
                "amount": None,
                "currency_symbol": rep_symbol,
                "can_drag": True,
                "can_reschedule": True,
                "can_complete": not is_comp,
                "can_edit": True,
                "can_delete": True,
                "view_route": f"/task-management/all-tasks/{t.id}",
                "edit_route": f"/task-management/all-tasks/{t.id}/edit",
            }
        )

        for sub in t.subtasks_rel:
            sub_comp = bool(sub.completed) or is_comp
            push(
                {
                    "uid": f"subtask:{sub.id}",
                    "id": sub.id,
                    "source_type": "subtask",
                    "title": f"{sub.title} ({t.title})",
                    "event_type": "Subtasks",
                    "description": f"Subtask of #{t.id} {t.title}",
                    "category": t.category,
                    "project_id": proj_obj.id if proj_obj else None,
                    "project_name": proj_obj.name if proj_obj else "",
                    "start_date": sched_d.isoformat(),
                    "end_date": sched_d.isoformat(),
                    "start_time": t.due_time or "",
                    "end_time": "",
                    "all_day": not bool(t.due_time),
                    "color": EVENT_TYPE_COLORS["Subtasks"],
                    "priority": t.priority,
                    "status": "Completed" if sub_comp else "To Do",
                    "is_completed": sub_comp,
                    "is_overdue": not sub_comp and is_over,
                    "section": _section_for_date(sched_d, today, sub_comp),
                    "amount": None,
                    "currency_symbol": rep_symbol,
                    "can_drag": False,
                    "can_reschedule": False,
                    "can_complete": not sub_comp,
                    "can_edit": True,
                    "can_delete": False,
                    "view_route": f"/task-management/all-tasks/{t.id}",
                    "edit_route": f"/task-management/all-tasks/{t.id}/edit",
                }
            )

    # 4. Standalone reminders (exclude event-bound reminders to avoid duplicate entries)
    reminders = db.scalars(
        select(ScheduleReminder).where(
            ScheduleReminder.user_id == user_id,
            ScheduleReminder.linked_event_id.is_(None),
        )
    ).all()
    for rem in reminders:
        if rem.scheduled_date < start_date or rem.scheduled_date > end_date:
            continue
        is_comp = rem.status == "Completed"
        is_over = not is_comp and (rem.status == "Missed" or rem.scheduled_date < today)
        proj_obj = (
            projects.get(rem.linked_record_id)
            if rem.linked_record_type == "project" and rem.linked_record_id
            else None
        )
        push(
            {
                "uid": f"reminder:{rem.id}",
                "id": rem.id,
                "source_type": "reminder",
                "title": rem.name,
                "event_type": "Reminders",
                "description": rem.description or rem.reminder_type,
                "category": rem.reminder_type,
                "project_id": proj_obj.id if proj_obj else None,
                "project_name": proj_obj.name if proj_obj else "",
                "start_date": rem.scheduled_date.isoformat(),
                "end_date": rem.scheduled_date.isoformat(),
                "start_time": rem.scheduled_time or "",
                "end_time": "",
                "all_day": not bool(rem.scheduled_time),
                "color": EVENT_TYPE_COLORS["Reminders"],
                "priority": rem.priority,
                "status": rem.status,
                "is_completed": is_comp,
                "is_overdue": is_over,
                "section": _section_for_date(rem.scheduled_date, today, is_comp),
                "amount": None,
                "currency_symbol": rep_symbol,
                "can_drag": True,
                "can_reschedule": True,
                "can_complete": not is_comp,
                "can_edit": True,
                "can_delete": True,
                "view_route": f"/calendar/reminders-and-schedules/{rem.id}",
                "edit_route": f"/calendar/reminders-and-schedules/{rem.id}/edit",
            }
        )

    # 5. Bills and Payments
    bills = db.scalars(
        select(FinanceBill).where(
            FinanceBill.user_id == user_id,
            FinanceBill.bucket == "active",
            FinanceBill.status != "Cancelled",
        )
    ).all()
    for b in bills:
        if b.due_date < start_date or b.due_date > end_date:
            continue
        is_comp = b.status == "Paid"
        is_over = not is_comp and b.due_date < today
        rem_bal = max(Decimal("0.00"), Decimal(b.amount) - Decimal(b.paid_amount))
        c_sym = (
            currencies[b.currency_code.upper()].symbol
            if b.currency_code.upper() in currencies
            else "$"
        )
        push(
            {
                "uid": f"bill:{b.id}",
                "id": b.id,
                "source_type": "bill",
                "title": f"Bill: {b.name}",
                "event_type": "Bills and Payments",
                "description": b.payee or b.description or "",
                "category": b.category,
                "project_id": None,
                "project_name": "",
                "start_date": b.due_date.isoformat(),
                "end_date": b.due_date.isoformat(),
                "start_time": "",
                "end_time": "",
                "all_day": True,
                "color": EVENT_TYPE_COLORS["Bills and Payments"],
                "priority": b.priority,
                "status": "Overdue" if is_over else b.status,
                "is_completed": is_comp,
                "is_overdue": is_over,
                "section": _section_for_date(b.due_date, today, is_comp),
                "amount": float(b.amount if is_comp else rem_bal),
                "currency_symbol": c_sym,
                "can_drag": not is_comp,
                "can_reschedule": not is_comp,
                "can_complete": False,  # Paid via Bill Payment modal
                "can_edit": True,
                "can_delete": True,
                "view_route": f"/finance/bills-upcoming-transactions/{b.id}",
                "edit_route": f"/finance/bills-upcoming-transactions/{b.id}/edit",
            }
        )

    # 6. Recurring Transactions (upcoming occurrences within window)
    rec_txs = db.scalars(
        select(RecurringTransaction).where(
            RecurringTransaction.user_id == user_id,
            RecurringTransaction.status == "Active",
            RecurringTransaction.next_occurrence_date.is_not(None),
        )
    ).all()
    for r in rec_txs:
        c_sym = (
            currencies[r.currency_code.upper()].symbol
            if r.currency_code.upper() in currencies
            else "$"
        )
        for d_iso in preview_upcoming_dates(r, 12):
            occ_d = date.fromisoformat(d_iso)
            if occ_d < start_date or occ_d > end_date:
                continue
            push(
                {
                    "uid": f"recurring_tx:{r.id}:{d_iso}",
                    "id": r.id,
                    "source_type": "recurring_tx",
                    "title": f"Recurring {r.type.capitalize()}: {r.title}",
                    "event_type": "Recurring Transactions",
                    "description": r.party or r.description or "",
                    "category": r.category,
                    "project_id": None,
                    "project_name": "",
                    "start_date": d_iso,
                    "end_date": d_iso,
                    "start_time": "",
                    "end_time": "",
                    "all_day": True,
                    "color": EVENT_TYPE_COLORS["Recurring Transactions"],
                    "priority": "Medium",
                    "status": "Scheduled",
                    "is_completed": False,
                    "is_overdue": occ_d < today,
                    "section": _section_for_date(occ_d, today, False),
                    "amount": float(r.amount),
                    "currency_symbol": c_sym,
                    "can_drag": False,
                    "can_reschedule": False,
                    "can_complete": False,
                    "can_edit": True,
                    "can_delete": False,
                    "view_route": f"/finance/recurring-transactions/{r.id}",
                    "edit_route": f"/finance/recurring-transactions/{r.id}/edit",
                }
            )

    # 7. Upcoming Income & Upcoming Expenses (Pending or future-dated non-transfer transactions)
    upcoming_txs = db.scalars(
        select(DashboardTransaction).where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.bucket == "active",
            DashboardTransaction.is_transfer.is_(False),
            DashboardTransaction.status != "Cancelled",
            (DashboardTransaction.status == "Pending")
            | (DashboardTransaction.date >= today),
        )
    ).all()
    for tx in upcoming_txs:
        if tx.date < start_date or tx.date > end_date:
            continue
        ev_type = "Upcoming Income" if tx.type == "income" else "Upcoming Expenses"
        is_comp = tx.status == "Completed"
        is_over = not is_comp and tx.date < today
        c_sym = (
            currencies[tx.currency_code.upper()].symbol
            if tx.currency_code.upper() in currencies
            else "$"
        )
        base_mod = "income-management" if tx.type == "income" else "expense-management"
        push(
            {
                "uid": f"tx:{tx.id}",
                "id": tx.id,
                "source_type": "transaction",
                "title": tx.title,
                "event_type": ev_type,
                "description": tx.party or tx.description or "",
                "category": tx.category,
                "project_id": None,
                "project_name": "",
                "start_date": tx.date.isoformat(),
                "end_date": tx.date.isoformat(),
                "start_time": tx.transaction_time or "",
                "end_time": "",
                "all_day": not bool(tx.transaction_time),
                "color": EVENT_TYPE_COLORS[ev_type],
                "priority": "Medium",
                "status": tx.status,
                "is_completed": is_comp,
                "is_overdue": is_over,
                "section": _section_for_date(tx.date, today, is_comp),
                "amount": float(tx.amount),
                "currency_symbol": c_sym,
                "can_drag": True,
                "can_reschedule": True,
                "can_complete": not is_comp,
                "can_edit": True,
                "can_delete": True,
                "view_route": f"/finance/{base_mod}/{tx.id}",
                "edit_route": f"/finance/{base_mod}/{tx.id}/edit",
            }
        )

    # Summary KPIs (computed across workspace independent of narrow filter pills)
    today_iso = today.isoformat()
    today_tasks = sum(
        1
        for x in raw_items
        if x["source_type"] == "task"
        and not x["is_completed"]
        and x["start_date"] == today_iso
    )
    today_events = sum(
        1
        for x in raw_items
        if x["source_type"] == "event"
        and not x["is_completed"]
        and x["start_date"] <= today_iso <= x["end_date"]
    )
    upcoming_events = sum(
        1 for x in raw_items if not x["is_completed"] and x["start_date"] > today_iso
    )
    overdue_tasks = sum(
        1 for x in raw_items if x["source_type"] == "task" and x["is_overdue"]
    )

    # Upcoming payments (unpaid/partial bills + pending expenses)
    open_bills = [b for b in bills if b.status in {"Unpaid", "Partially Paid"}]
    upcoming_pay_amt = Decimal("0.00")
    for b in open_bills:
        rem_amt = max(Decimal("0.00"), Decimal(b.amount) - Decimal(b.paid_amount))
        fake = DashboardTransaction(
            amount=rem_amt,
            currency_code=b.currency_code,
            reporting_currency=b.currency_code,
            converted_amount=rem_amt,
        )
        upcoming_pay_amt = q_money(
            upcoming_pay_amt + tx_amount_in_currency(fake, rep_code, currencies),
            rep_prec,
        )
    pending_rems = (
        db.scalar(
            select(ScheduleReminder.id).where(
                ScheduleReminder.user_id == user_id,
                ScheduleReminder.status.in_(["Active", "Snoozed"]),
            )
        )
        is not None
    )
    pending_rem_count = (
        len(
            db.scalars(
                select(ScheduleReminder.id).where(
                    ScheduleReminder.user_id == user_id,
                    ScheduleReminder.status.in_(["Active", "Snoozed"]),
                )
            ).all()
        )
        if pending_rems
        else 0
    )

    # Apply user filters
    def matches(item: dict) -> bool:
        if event_type and item["event_type"] != event_type:
            return False
        if category and item["category"].lower() != category.lower():
            return False
        if project_id is not None and item["project_id"] != project_id:
            return False
        if priority and item["priority"] != priority:
            return False
        if status:
            if status == "Overdue" and not item["is_overdue"]:
                return False
            if status == "Completed" and not item["is_completed"]:
                return False
            if status not in {"Overdue", "Completed"} and item["status"] != status:
                return False
        if search and search.strip():
            q = search.strip().lower()
            hay = f"{item['title']} {item['description']} {item['category']} {item['project_name']}".lower()
            if q not in hay:
                return False
        return True

    filtered = [x for x in raw_items if matches(x)]
    filtered.sort(
        key=lambda x: (
            x["start_date"],
            x["start_time"] or "23:59",
            x["id"],
        )
    )

    active_items = [x for x in filtered if not x["is_completed"]]
    completed_items = [x for x in filtered if x["is_completed"]]

    return {
        "today": today_iso,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "items": active_items,
        "completed_items": completed_items,
        "summary": {
            "today_tasks": today_tasks,
            "today_events": today_events,
            "upcoming_events": upcoming_events,
            "overdue_tasks": overdue_tasks,
            "upcoming_payments": len(open_bills),
            "upcoming_payments_amount": float(upcoming_pay_amt),
            "currency_symbol": rep_symbol,
            "pending_reminders": pending_rem_count,
        },
    }


def dispatch_calendar_item_action(
    db: Session,
    user: User,
    *,
    source_type: str,
    record_id: int,
    action: str,
    target_date: date | None = None,
    target_time: str | None = None,
) -> dict:
    now = datetime.now(UTC)
    uid = user.id

    if source_type == "event":
        ev = db.scalar(
            select(CalendarEvent).where(
                CalendarEvent.id == record_id, CalendarEvent.user_id == uid
            )
        )
        if ev is None:
            raise HTTPException(404, "Calendar event not found.")
        if action == "reschedule" and target_date is not None:
            span = max(0, (ev.end_date - ev.start_date).days)
            delta_days = (target_date - ev.start_date).days
            ev.start_date = target_date
            ev.end_date = target_date + timedelta(days=span)
            if ev.recurrence_end_date is not None:
                ev.recurrence_end_date = ev.recurrence_end_date + timedelta(
                    days=delta_days
                )
            if target_time is not None:
                ev.start_time = target_time
                ev.all_day = not bool(target_time)
            ev.updated_at = now
            sync_event_companion_reminder(db, ev)
        elif action == "complete":
            ev.status = "Completed"
            ev.completed_at = now
            ev.updated_at = now
            sync_event_companion_reminder(db, ev)
        elif action == "delete":
            db.delete(ev)
        db.commit()
        return {
            "ok": True,
            "sourceType": source_type,
            "id": record_id,
            "action": action,
        }

    if source_type == "task":
        lock_owner(db, uid)
        task = db.scalar(
            select(DashboardTask)
            .options(
                selectinload(DashboardTask.subtasks_rel),
                selectinload(DashboardTask.notes_rel),
                selectinload(DashboardTask.history_rel),
            )
            .where(DashboardTask.id == record_id, DashboardTask.user_id == uid)
        )
        if task is None:
            raise HTTPException(404, "Task not found.")
        if action == "reschedule" and target_date is not None:
            changes: dict = {"due_date": target_date}
            if task.start_date and target_date < task.start_date:
                changes["start_date"] = target_date
            if target_time is not None:
                changes["due_time"] = target_time
            change_task(
                db,
                task,
                changes,
                history_action="rescheduled",
                activity_type="Task Rescheduled",
                performed_by=user.full_name,
            )
        elif action == "complete":
            change_task(db, task, {"status": "Completed"}, performed_by=user.full_name)
        elif action == "delete":
            change_task(db, task, {"bucket": "deleted"}, performed_by=user.full_name)
        db.commit()
        return {
            "ok": True,
            "sourceType": source_type,
            "id": record_id,
            "action": action,
        }

    if source_type == "subtask":
        sub = db.scalar(
            select(TaskSubtask).where(
                TaskSubtask.id == record_id, TaskSubtask.user_id == uid
            )
        )
        if sub is None:
            raise HTTPException(404, "Subtask not found.")
        if action == "complete":
            sub.completed = True
            sub.updated_at = now
            db.commit()
            return {
                "ok": True,
                "sourceType": source_type,
                "id": record_id,
                "action": action,
            }
        raise HTTPException(422, "Unsupported action for subtask.")

    if source_type == "project":
        proj = db.scalar(
            select(WorkspaceProject).where(
                WorkspaceProject.id == record_id, WorkspaceProject.user_id == uid
            )
        )
        if proj is None:
            raise HTTPException(404, "Project not found.")
        if action == "reschedule" and target_date is not None:
            proj.target_date = target_date
            proj.updated_at = now
        elif action == "complete":
            proj.status = "Completed"
            proj.completed_at = now
            proj.updated_at = now
        elif action == "delete":
            db.delete(proj)
        db.commit()
        return {
            "ok": True,
            "sourceType": source_type,
            "id": record_id,
            "action": action,
        }

    if source_type == "reminder":
        rem = db.scalar(
            select(ScheduleReminder).where(
                ScheduleReminder.id == record_id, ScheduleReminder.user_id == uid
            )
        )
        if rem is None:
            raise HTTPException(404, "Reminder not found.")
        if action == "reschedule" and target_date is not None:
            rem.scheduled_date = target_date
            if target_time:
                rem.scheduled_time = target_time
            rem.snoozed_until = None
            rem.next_trigger_at = compute_trigger_utc(
                rem.scheduled_date, rem.scheduled_time, rem.timezone
            )
            if rem.status in {"Missed", "Snoozed"}:
                rem.status = "Active"
            rem.updated_at = now
        elif action == "complete":
            rem.status = "Completed"
            rem.next_trigger_at = None
            rem.snoozed_until = None
            rem.completed_at = now
            rem.updated_at = now
        elif action == "delete":
            db.delete(rem)
        db.commit()
        return {
            "ok": True,
            "sourceType": source_type,
            "id": record_id,
            "action": action,
        }

    if source_type == "bill":
        bill = db.scalar(
            select(FinanceBill).where(
                FinanceBill.id == record_id,
                FinanceBill.user_id == uid,
                FinanceBill.bucket == "active",
            )
        )
        if bill is None:
            raise HTTPException(404, "Bill not found.")
        if action == "reschedule" and target_date is not None:
            if bill.issue_date and target_date < bill.issue_date:
                raise HTTPException(422, "Due date cannot be earlier than issue date.")
            old_due = bill.due_date.isoformat()
            bill.due_date = target_date
            bill.reminder_date = target_date - timedelta(
                days=bill.reminder_days_before or 0
            )
            bill.updated_at = now
            record_finance_activity(
                db,
                user_id=uid,
                record_type="bill",
                record_id=bill.id,
                display_id=bill.id,
                record_title=bill.name,
                category_name=bill.category,
                activity_type="Bill Rescheduled",
                description=f"Rescheduled bill '{bill.name}' from {old_due} to {target_date.isoformat()}.",
                previous_value=old_due,
                new_value=target_date.isoformat(),
                performed_by=user.full_name,
            )
        elif action == "delete":
            bill.bucket = "deleted"
            bill.deleted_at = now
        else:
            raise HTTPException(
                422,
                "Open the Bill Payment dialog to record a payment account and amount.",
            )
        db.commit()
        return {
            "ok": True,
            "sourceType": source_type,
            "id": record_id,
            "action": action,
        }

    if source_type == "transaction":
        tx = db.scalar(
            select(DashboardTransaction).where(
                DashboardTransaction.id == record_id,
                DashboardTransaction.user_id == uid,
            )
        )
        if tx is None:
            raise HTTPException(404, "Transaction not found.")
        if action == "reschedule" and target_date is not None:
            upd: dict = {"date": target_date}
            if target_time is not None:
                upd["transaction_time"] = target_time
            update_finance_transaction(db, uid, tx, upd, performed_by=user.full_name)
        elif action == "complete":
            update_finance_transaction(
                db, uid, tx, {"status": "Completed"}, performed_by=user.full_name
            )
        elif action == "delete":
            soft_delete_transaction(db, uid, tx, performed_by=user.full_name)
        db.commit()
        return {
            "ok": True,
            "sourceType": source_type,
            "id": record_id,
            "action": action,
        }

    raise HTTPException(422, f"Unsupported action '{action}' for '{source_type}'.")


def serialize_project(proj: WorkspaceProject) -> dict:
    return {
        "id": proj.id,
        "name": proj.name,
        "description": proj.description or "",
        "color": proj.color or "#ec4899",
        "target_date": proj.target_date.isoformat() if proj.target_date else None,
        "priority": proj.priority,
        "status": proj.status,
        "completed_at": utc_iso(proj.completed_at),
        "created_at": utc_iso(proj.created_at) or "",
        "updated_at": utc_iso(proj.updated_at) or "",
    }
