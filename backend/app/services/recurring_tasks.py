import calendar
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models import DashboardTask, RecurringTask, TaskNote, TaskSubtask
from app.services.tasks import next_kanban_order, record_history, resolve_tz


def _add_months(base: date, months: int, target_day: int | None = None) -> date:
    month_index = (base.month - 1) + months
    year = base.year + month_index // 12
    month = (month_index % 12) + 1
    desired_day = target_day if target_day is not None else base.day
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(desired_day, last_day))


def _add_years(base: date, years: int) -> date:
    year = base.year + years
    last_day = calendar.monthrange(year, base.month)[1]
    return date(year, base.month, min(base.day, last_day))


def effective_unit_and_interval(
    recurrence_type: str, repeat_interval: int, repeat_unit: str
) -> tuple[str, int]:
    interval = max(1, int(repeat_interval or 1))
    if recurrence_type == "Daily":
        return "days", interval
    if recurrence_type == "Weekly":
        return "weeks", interval
    if recurrence_type == "Monthly":
        return "months", interval
    if recurrence_type == "Yearly":
        return "years", interval
    return repeat_unit, interval


def compute_first_occurrence(
    start_date: date,
    recurrence_type: str,
    repeat_interval: int,
    repeat_unit: str,
    days_of_week: list[int],
    day_of_month: int | None,
    *,
    not_before: date | None = None,
) -> date:
    unit, interval = effective_unit_and_interval(
        recurrence_type, repeat_interval, repeat_unit
    )
    floor_date = max(start_date, not_before) if not_before else start_date

    if unit == "days":
        if floor_date <= start_date:
            return start_date
        delta_days = (floor_date - start_date).days
        steps = (delta_days + interval - 1) // interval
        return start_date + timedelta(days=steps * interval)

    if unit == "weeks":
        weekdays = sorted({int(d) for d in days_of_week if 0 <= int(d) <= 6})
        if not weekdays:
            weekdays = [start_date.weekday()]
        anchor_monday = start_date - timedelta(days=start_date.weekday())
        cursor = floor_date
        for _ in range(4000):
            week_monday = cursor - timedelta(days=cursor.weekday())
            weeks_since = (week_monday - anchor_monday).days // 7
            if (
                weeks_since >= 0
                and weeks_since % interval == 0
                and cursor.weekday() in weekdays
                and cursor >= start_date
            ):
                return cursor
            cursor += timedelta(days=1)
        return floor_date

    if unit == "months":
        dom = day_of_month or start_date.day
        step = 0
        while step < 1200:
            candidate = _add_months(start_date.replace(day=1), step * interval, dom)
            if candidate >= start_date and candidate >= floor_date:
                return candidate
            step += 1
        return floor_date

    # years
    step = 0
    while step < 200:
        candidate = _add_years(start_date, step * interval)
        if candidate >= start_date and candidate >= floor_date:
            return candidate
        step += 1
    return floor_date


def compute_next_after(
    after_date: date,
    start_date: date,
    recurrence_type: str,
    repeat_interval: int,
    repeat_unit: str,
    days_of_week: list[int],
    day_of_month: int | None,
) -> date:
    return compute_first_occurrence(
        start_date,
        recurrence_type,
        repeat_interval,
        repeat_unit,
        days_of_week,
        day_of_month,
        not_before=after_date + timedelta(days=1),
    )


def within_end_limits(
    candidate: date | None,
    end_type: str,
    end_date: date | None,
    max_occurrences: int | None,
    generated_count: int,
) -> bool:
    if candidate is None:
        return False
    if end_type == "on_date" and end_date is not None and candidate > end_date:
        return False
    return not (
        end_type == "after_count"
        and max_occurrences is not None
        and generated_count >= max_occurrences
    )


def preview_occurrences(
    *,
    start_date: date,
    recurrence_type: str,
    repeat_interval: int,
    repeat_unit: str,
    days_of_week: list[int],
    day_of_month: int | None,
    end_type: str,
    end_date: date | None,
    max_occurrences: int | None,
    count: int = 5,
) -> list[str]:
    dates: list[str] = []
    current = compute_first_occurrence(
        start_date,
        recurrence_type,
        repeat_interval,
        repeat_unit,
        days_of_week,
        day_of_month,
    )
    generated = 0
    while len(dates) < count and within_end_limits(
        current, end_type, end_date, max_occurrences, generated
    ):
        dates.append(current.isoformat())
        generated += 1
        current = compute_next_after(
            current,
            start_date,
            recurrence_type,
            repeat_interval,
            repeat_unit,
            days_of_week,
            day_of_month,
        )
    return dates


def owned_recurring_task(db, user_id: int, recurring_id: int) -> RecurringTask:
    rule = db.scalar(
        select(RecurringTask).where(
            RecurringTask.user_id == user_id,
            RecurringTask.id == recurring_id,
        )
    )
    if rule is None:
        raise HTTPException(404, "Recurring task not found.")
    return rule


def _spawn_occurrence(
    db, rule: RecurringTask, occ_date: date, performer: str = "System"
) -> DashboardTask | None:
    existing = db.scalar(
        select(DashboardTask).where(
            DashboardTask.recurring_task_id == rule.id,
            DashboardTask.occurrence_date == occ_date,
        )
    )
    if existing is not None:
        return None

    now = datetime.now(UTC)
    order_val = next_kanban_order(db, rule.user_id, "To Do")
    try:
        with db.begin_nested():
            task = DashboardTask(
                user_id=rule.user_id,
                request_id=uuid4(),
                title=rule.title,
                description=rule.description or "",
                category=rule.category,
                category_id=rule.category_id,
                priority=rule.priority,
                status="To Do",
                start_date=occ_date,
                due_date=occ_date,
                due_time=rule.due_time or "",
                completed=False,
                is_archived=False,
                bucket="active",
                kanban_order=order_val,
                recurring_task_id=rule.id,
                occurrence_date=occ_date,
                details={"recurrence": rule.recurrence_type},
                created_at=now,
                updated_at=now,
            )
            db.add(task)
            db.flush()

            for pos, sub in enumerate(rule.template_subtasks or []):
                title = str(sub.get("title") or "").strip()
                if title:
                    db.add(
                        TaskSubtask(
                            task_id=task.id,
                            user_id=rule.user_id,
                            title=title[:255],
                            completed=False,
                            position=pos,
                            created_at=now,
                            updated_at=now,
                        )
                    )
            for pos, note in enumerate(rule.template_notes or []):
                content = str(note.get("content") or "").strip()
                if content:
                    db.add(
                        TaskNote(
                            task_id=task.id,
                            user_id=rule.user_id,
                            content=content[:5000],
                            position=pos,
                            created_at=now,
                            updated_at=now,
                        )
                    )
            record_history(
                db,
                task,
                "created",
                f"Recurring task occurrence generated for {occ_date.isoformat()}.",
                {"recurring_task_id": rule.id, "occurrence_date": occ_date.isoformat()},
                now,
                activity_type="Recurring Task Generated",
                new_value=occ_date.isoformat(),
                performed_by=performer,
            )
            return task
    except IntegrityError:
        return None


def generate_due_for_rule(
    db,
    rule: RecurringTask,
    *,
    up_to_date: date | None = None,
    performer: str = "System",
) -> int:
    if rule.status != "Active" or rule.next_occurrence_date is None:
        return 0

    tz = resolve_tz(rule.timezone)
    horizon = up_to_date or datetime.now(tz).date()
    spawned = 0
    safety = 0

    while (
        rule.status == "Active"
        and rule.next_occurrence_date is not None
        and rule.next_occurrence_date <= horizon
        and safety < 366
    ):
        safety += 1
        if not within_end_limits(
            rule.next_occurrence_date,
            rule.end_type,
            rule.end_date,
            rule.max_occurrences,
            rule.occurrences_generated,
        ):
            rule.next_occurrence_date = None
            rule.status = "Completed"
            rule.updated_at = datetime.now(UTC)
            break

        occ_date = rule.next_occurrence_date
        created_task = _spawn_occurrence(db, rule, occ_date, performer=performer)
        if created_task is not None:
            rule.occurrences_generated += 1
            rule.last_generated_date = occ_date
            spawned += 1

        candidate = compute_next_after(
            occ_date,
            rule.start_date,
            rule.recurrence_type,
            rule.repeat_interval,
            rule.repeat_unit,
            rule.days_of_week or [],
            rule.day_of_month,
        )
        if not within_end_limits(
            candidate,
            rule.end_type,
            rule.end_date,
            rule.max_occurrences,
            rule.occurrences_generated,
        ):
            rule.next_occurrence_date = None
            rule.status = "Completed"
        else:
            rule.next_occurrence_date = candidate
        rule.updated_at = datetime.now(UTC)

    return spawned


def process_due_recurring_tasks(
    db, user_id: int | None = None, tz_override: str | None = None
) -> int:
    conditions = [
        RecurringTask.status == "Active",
        RecurringTask.next_occurrence_date.is_not(None),
    ]
    if user_id is not None:
        conditions.append(RecurringTask.user_id == user_id)

    rules = db.scalars(select(RecurringTask).where(*conditions)).all()
    total_spawned = 0
    for rule in rules:
        tz = resolve_tz(tz_override or rule.timezone)
        horizon = datetime.now(tz).date()
        total_spawned += generate_due_for_rule(
            db, rule, up_to_date=horizon, performer="System"
        )
    if total_spawned > 0:
        db.commit()
    return total_spawned
