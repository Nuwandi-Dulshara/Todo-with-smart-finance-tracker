from datetime import UTC, date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, select

from app.api.dashboard import CurrentUser, Database, PathId
from app.models import DashboardTask, RecurringTask
from app.schemas import MAX_RECORD_ID
from app.schemas.recurring_tasks import (
    RecurrencePreviewRequest,
    RecurrenceType,
    RecurringStatus,
    RecurringTaskCollection,
    RecurringTaskResponse,
    RecurringTaskUpdateRequest,
    RecurringTaskWrite,
)
from app.schemas.tasks import Priority
from app.services.recurring_tasks import (
    compute_first_occurrence,
    effective_unit_and_interval,
    generate_due_for_rule,
    owned_recurring_task,
    preview_occurrences,
    process_due_recurring_tasks,
    within_end_limits,
)
from app.services.task_categories import category_values
from app.services.tasks import (
    actor_name,
    change_task,
    expense_totals,
    guard_no_active_timer,
    lock_owner,
    owned_task,
    record_history,
    resolve_tz,
    response_task,
    task_query_options,
    utc,
)

router = APIRouter(prefix="/api/v1/recurring-tasks", tags=["recurring tasks"])


def _serialize_rule(db, rule: RecurringTask, include_tasks: bool = False) -> dict:
    preview = []
    if rule.status in {"Active", "Paused"} and rule.next_occurrence_date is not None:
        preview = preview_occurrences(
            start_date=rule.next_occurrence_date,
            recurrence_type=rule.recurrence_type,
            repeat_interval=rule.repeat_interval,
            repeat_unit=rule.repeat_unit,
            days_of_week=rule.days_of_week or [],
            day_of_month=rule.day_of_month,
            end_type=rule.end_type,
            end_date=rule.end_date,
            max_occurrences=(
                max(1, rule.max_occurrences - rule.occurrences_generated)
                if rule.end_type == "after_count" and rule.max_occurrences
                else None
            ),
            count=5,
        )
    generated = []
    if include_tasks:
        rows = db.scalars(
            select(DashboardTask)
            .options(*task_query_options())
            .where(
                DashboardTask.user_id == rule.user_id,
                DashboardTask.recurring_task_id == rule.id,
                DashboardTask.bucket != "deleted",
            )
            .order_by(DashboardTask.occurrence_date.desc(), DashboardTask.id.desc())
            .limit(30)
        ).all()
        totals = expense_totals(db, rule.user_id, [r.id for r in rows])
        generated = [response_task(r, totals.get(r.id, 0)) for r in rows]

    return {
        "id": rule.id,
        "title": rule.title,
        "description": rule.description or "",
        "category_id": rule.category_id,
        "category": rule.category,
        "priority": rule.priority,
        "start_date": rule.start_date,
        "due_time": rule.due_time or "",
        "recurrence_type": rule.recurrence_type,
        "repeat_interval": rule.repeat_interval,
        "repeat_unit": rule.repeat_unit,
        "days_of_week": list(rule.days_of_week or []),
        "day_of_month": rule.day_of_month,
        "end_type": rule.end_type,
        "end_date": rule.end_date,
        "max_occurrences": rule.max_occurrences,
        "occurrences_generated": rule.occurrences_generated,
        "next_occurrence_date": rule.next_occurrence_date,
        "last_generated_date": rule.last_generated_date,
        "status": rule.status,
        "subtasks": list(rule.template_subtasks or []),
        "notes": list(rule.template_notes or []),
        "timezone": rule.timezone or "UTC",
        "preview_dates": preview,
        "generated_tasks": generated,
        "created_at": utc(rule.created_at).isoformat(),
        "updated_at": utc(rule.updated_at).isoformat(),
    }


@router.post("/preview")
def preview_schedule(payload: RecurrencePreviewRequest, user: CurrentUser):
    unit, interval = effective_unit_and_interval(
        payload.recurrence_type, payload.repeat_interval, payload.repeat_unit
    )
    dates = preview_occurrences(
        start_date=payload.start_date,
        recurrence_type=payload.recurrence_type,
        repeat_interval=interval,
        repeat_unit=unit,
        days_of_week=payload.days_of_week,
        day_of_month=payload.day_of_month,
        end_type=payload.end_type,
        end_date=payload.end_date,
        max_occurrences=payload.max_occurrences,
        count=6,
    )
    return {
        "nextOccurrence": dates[0] if dates else "",
        "occurrences": dates,
    }


@router.get("", response_model=RecurringTaskCollection)
def list_recurring(
    user: CurrentUser,
    db: Database,
    search: str = "",
    category_id: Annotated[int | None, Query(ge=1, le=MAX_RECORD_ID)] = None,
    priority: Priority | None = None,
    recurrence_type: RecurrenceType | None = None,
    status: RecurringStatus | None = None,
    next_date: date | None = None,
    tz: str = "UTC",
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
):
    process_due_recurring_tasks(db, user.id, tz)
    conditions = [
        RecurringTask.user_id == user.id,
        RecurringTask.status != "Stopped",
    ]
    if search.strip():
        needle = search.strip().lower()
        conditions.append(
            func.lower(RecurringTask.title).contains(needle, autoescape=True)
        )
    if category_id is not None:
        conditions.append(RecurringTask.category_id == category_id)
    if priority is not None:
        conditions.append(RecurringTask.priority == priority)
    if recurrence_type is not None:
        conditions.append(RecurringTask.recurrence_type == recurrence_type)
    if status is not None:
        conditions.append(RecurringTask.status == status)
    if next_date is not None:
        conditions.append(RecurringTask.next_occurrence_date == next_date)

    total = (
        db.scalar(select(func.count()).select_from(RecurringTask).where(*conditions))
        or 0
    )
    rows = db.scalars(
        select(RecurringTask)
        .where(*conditions)
        .order_by(
            RecurringTask.next_occurrence_date.asc().nulls_last(),
            RecurringTask.id.desc(),
        )
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "items": [_serialize_rule(db, r) for r in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/{recurring_id}", response_model=RecurringTaskResponse)
def read_recurring(recurring_id: PathId, user: CurrentUser, db: Database):
    process_due_recurring_tasks(db, user.id)
    rule = owned_recurring_task(db, user.id, recurring_id)
    return _serialize_rule(db, rule, include_tasks=True)


@router.post("", response_model=RecurringTaskResponse, status_code=201)
def create_recurring(payload: RecurringTaskWrite, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    performer = actor_name(db, user.id)
    cat_vals = category_values(
        db,
        user.id,
        {"category_id": payload.category_id, "category": payload.category},
    )
    unit, interval = effective_unit_and_interval(
        payload.recurrence_type, payload.repeat_interval, payload.repeat_unit
    )
    first_occ = compute_first_occurrence(
        payload.start_date,
        payload.recurrence_type,
        interval,
        unit,
        payload.days_of_week,
        payload.day_of_month,
    )
    now = datetime.now(UTC)
    rule = RecurringTask(
        user_id=user.id,
        title=payload.title,
        description=payload.description,
        category=cat_vals["category"],
        category_id=cat_vals["category_id"],
        priority=payload.priority,
        start_date=payload.start_date,
        due_time=payload.due_time,
        recurrence_type=payload.recurrence_type,
        repeat_interval=interval,
        repeat_unit=unit,
        days_of_week=sorted(set(payload.days_of_week)),
        day_of_month=payload.day_of_month,
        end_type=payload.end_type,
        end_date=payload.end_date if payload.end_type == "on_date" else None,
        max_occurrences=(
            payload.max_occurrences if payload.end_type == "after_count" else None
        ),
        occurrences_generated=0,
        next_occurrence_date=(
            first_occ
            if within_end_limits(
                first_occ,
                payload.end_type,
                payload.end_date,
                payload.max_occurrences,
                0,
            )
            else None
        ),
        status="Active",
        template_subtasks=[
            {"title": s.title, "completed": False} for s in payload.subtasks
        ],
        template_notes=[{"content": n.content} for n in payload.notes],
        timezone=payload.timezone or "UTC",
        created_at=now,
        updated_at=now,
    )
    db.add(rule)
    db.flush()

    record_history(
        db,
        None,
        "recurring_created",
        f"Recurring task '{rule.title}' ({rule.recurrence_type}) created.",
        {"recurring_task_id": rule.id, "recurrence_type": rule.recurrence_type},
        now,
        user_id=user.id,
        task_display_id=rule.id,
        task_name=rule.title,
        category_name=rule.category,
        activity_type="Recurring Task Created",
        new_value=rule.recurrence_type,
        performed_by=performer,
    )

    tz = resolve_tz(rule.timezone)
    today_local = datetime.now(tz).date()
    generate_due_for_rule(db, rule, up_to_date=today_local, performer="System")

    db.commit()
    db.refresh(rule)
    return _serialize_rule(db, rule, include_tasks=True)


@router.put("/{recurring_id}", response_model=RecurringTaskResponse)
def update_recurring(
    recurring_id: PathId,
    payload: RecurringTaskUpdateRequest,
    user: CurrentUser,
    db: Database,
):
    lock_owner(db, user.id)
    performer = actor_name(db, user.id)
    rule = owned_recurring_task(db, user.id, recurring_id)
    cat_vals = category_values(
        db,
        user.id,
        {"category_id": payload.category_id, "category": payload.category},
    )

    # Selected occurrence only: update only the chosen generated uncompleted task
    if payload.apply_scope == "selected_only":
        target_task = None
        if payload.selected_task_id is not None:
            target_task = owned_task(db, user.id, payload.selected_task_id)
            if target_task.recurring_task_id != rule.id:
                raise HTTPException(
                    422, "Selected task does not belong to this recurring rule."
                )
        else:
            target_task = db.scalar(
                select(DashboardTask)
                .options(*task_query_options())
                .where(
                    DashboardTask.user_id == user.id,
                    DashboardTask.recurring_task_id == rule.id,
                    DashboardTask.bucket == "active",
                    DashboardTask.status != "Completed",
                )
                .order_by(DashboardTask.occurrence_date.desc(), DashboardTask.id.desc())
                .limit(1)
            )
        if target_task is not None and target_task.status != "Completed":
            change_task(
                db,
                target_task,
                {
                    "title": payload.title,
                    "description": payload.description,
                    "category": cat_vals["category"],
                    "category_id": cat_vals["category_id"],
                    "priority": payload.priority,
                    "due_time": payload.due_time,
                    "subtasks": [s.model_dump() for s in payload.subtasks],
                    "notes": [n.model_dump() for n in payload.notes],
                },
                performed_by=performer,
            )
        db.commit()
        db.refresh(rule)
        return _serialize_rule(db, rule, include_tasks=True)

    # This and future occurrences: update rule + uncompleted generated tasks, preserve completed ones!
    unit, interval = effective_unit_and_interval(
        payload.recurrence_type, payload.repeat_interval, payload.repeat_unit
    )
    tz = resolve_tz(payload.timezone or rule.timezone)
    today_local = datetime.now(tz).date()
    floor = max(
        payload.start_date,
        (
            rule.last_generated_date
            if rule.last_generated_date and rule.last_generated_date > today_local
            else today_local
        ),
    )
    if rule.last_generated_date and rule.last_generated_date >= floor:
        from datetime import timedelta

        floor = rule.last_generated_date + timedelta(days=1)

    next_occ = compute_first_occurrence(
        payload.start_date,
        payload.recurrence_type,
        interval,
        unit,
        payload.days_of_week,
        payload.day_of_month,
        not_before=floor,
    )

    old_summary = f"{rule.title} ({rule.recurrence_type})"
    rule.title = payload.title
    rule.description = payload.description
    rule.category = cat_vals["category"]
    rule.category_id = cat_vals["category_id"]
    rule.priority = payload.priority
    rule.start_date = payload.start_date
    rule.due_time = payload.due_time
    rule.recurrence_type = payload.recurrence_type
    rule.repeat_interval = interval
    rule.repeat_unit = unit
    rule.days_of_week = sorted(set(payload.days_of_week))
    rule.day_of_month = payload.day_of_month
    rule.end_type = payload.end_type
    rule.end_date = payload.end_date if payload.end_type == "on_date" else None
    rule.max_occurrences = (
        payload.max_occurrences if payload.end_type == "after_count" else None
    )
    rule.template_subtasks = [
        {"title": s.title, "completed": False} for s in payload.subtasks
    ]
    rule.template_notes = [{"content": n.content} for n in payload.notes]
    rule.timezone = payload.timezone or rule.timezone
    if rule.status != "Paused":
        if within_end_limits(
            next_occ,
            rule.end_type,
            rule.end_date,
            rule.max_occurrences,
            rule.occurrences_generated,
        ):
            rule.next_occurrence_date = next_occ
            rule.status = "Active"
        else:
            rule.next_occurrence_date = None
            rule.status = "Completed"
    else:
        rule.next_occurrence_date = (
            next_occ
            if within_end_limits(
                next_occ,
                rule.end_type,
                rule.end_date,
                rule.max_occurrences,
                rule.occurrences_generated,
            )
            else None
        )
    rule.updated_at = datetime.now(UTC)

    # Update existing uncompleted occurrences while strictly preserving Completed ones
    uncompleted = db.scalars(
        select(DashboardTask)
        .options(*task_query_options())
        .where(
            DashboardTask.user_id == user.id,
            DashboardTask.recurring_task_id == rule.id,
            DashboardTask.bucket == "active",
            DashboardTask.status != "Completed",
        )
    ).all()
    for occ in uncompleted:
        change_task(
            db,
            occ,
            {
                "title": payload.title,
                "description": payload.description,
                "category": cat_vals["category"],
                "category_id": cat_vals["category_id"],
                "priority": payload.priority,
                "due_time": payload.due_time,
            },
            performed_by=performer,
        )

    record_history(
        db,
        None,
        "recurring_updated",
        f"Recurring task '{rule.title}' updated.",
        {"recurring_task_id": rule.id},
        datetime.now(UTC),
        user_id=user.id,
        task_display_id=rule.id,
        task_name=rule.title,
        category_name=rule.category,
        activity_type="Recurring Task Updated",
        previous_value=old_summary,
        new_value=f"{rule.title} ({rule.recurrence_type})",
        performed_by=performer,
    )

    if rule.status == "Active":
        generate_due_for_rule(db, rule, up_to_date=today_local, performer="System")

    db.commit()
    db.refresh(rule)
    return _serialize_rule(db, rule, include_tasks=True)


@router.post("/{recurring_id}/pause", response_model=RecurringTaskResponse)
def pause_recurring(recurring_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    rule = owned_recurring_task(db, user.id, recurring_id)
    if rule.status != "Active":
        raise HTTPException(409, "Only active recurring tasks can be paused.")
    rule.status = "Paused"
    rule.updated_at = datetime.now(UTC)
    record_history(
        db,
        None,
        "recurring_paused",
        f"Recurring task '{rule.title}' paused.",
        {"recurring_task_id": rule.id},
        rule.updated_at,
        user_id=user.id,
        task_display_id=rule.id,
        task_name=rule.title,
        category_name=rule.category,
        activity_type="Recurring Task Paused",
        previous_value="Active",
        new_value="Paused",
        performed_by=actor_name(db, user.id),
    )
    db.commit()
    db.refresh(rule)
    return _serialize_rule(db, rule, include_tasks=True)


@router.post("/{recurring_id}/resume", response_model=RecurringTaskResponse)
def resume_recurring(
    recurring_id: PathId,
    user: CurrentUser,
    db: Database,
    tz: str = "",
):
    lock_owner(db, user.id)
    rule = owned_recurring_task(db, user.id, recurring_id)
    if rule.status != "Paused":
        raise HTTPException(409, "Only paused recurring tasks can be resumed.")

    zone = resolve_tz(tz or rule.timezone)
    today_local = datetime.now(zone).date()
    floor = today_local
    if rule.last_generated_date and rule.last_generated_date >= floor:
        from datetime import timedelta

        floor = rule.last_generated_date + timedelta(days=1)

    # Recalculate next occurrence >= today so missed past dates are NOT generated on resume!
    recalculated = compute_first_occurrence(
        rule.start_date,
        rule.recurrence_type,
        rule.repeat_interval,
        rule.repeat_unit,
        rule.days_of_week or [],
        rule.day_of_month,
        not_before=floor,
    )
    now = datetime.now(UTC)
    if within_end_limits(
        recalculated,
        rule.end_type,
        rule.end_date,
        rule.max_occurrences,
        rule.occurrences_generated,
    ):
        rule.next_occurrence_date = recalculated
        rule.status = "Active"
    else:
        rule.next_occurrence_date = None
        rule.status = "Completed"
    rule.updated_at = now

    record_history(
        db,
        None,
        "recurring_resumed",
        f"Recurring task '{rule.title}' resumed.",
        {
            "recurring_task_id": rule.id,
            "next_occurrence_date": (
                rule.next_occurrence_date.isoformat()
                if rule.next_occurrence_date
                else None
            ),
        },
        now,
        user_id=user.id,
        task_display_id=rule.id,
        task_name=rule.title,
        category_name=rule.category,
        activity_type="Recurring Task Resumed",
        previous_value="Paused",
        new_value=rule.status,
        performed_by=actor_name(db, user.id),
    )

    if rule.status == "Active":
        generate_due_for_rule(db, rule, up_to_date=today_local, performer="System")

    db.commit()
    db.refresh(rule)
    return _serialize_rule(db, rule, include_tasks=True)


@router.delete("/{recurring_id}")
def delete_or_stop_recurring(
    recurring_id: PathId,
    user: CurrentUser,
    db: Database,
    mode: Literal[
        "occurrence_only", "stop_and_remove_future"
    ] = "stop_and_remove_future",
    task_id: Annotated[int | None, Query(ge=1, le=MAX_RECORD_ID)] = None,
):
    lock_owner(db, user.id)
    performer = actor_name(db, user.id)
    rule = owned_recurring_task(db, user.id, recurring_id)

    if mode == "occurrence_only":
        occ = None
        if task_id is not None:
            occ = owned_task(db, user.id, task_id)
            if occ.recurring_task_id != rule.id:
                raise HTTPException(
                    422, "Selected task does not belong to this recurring rule."
                )
        else:
            occ = db.scalar(
                select(DashboardTask)
                .options(*task_query_options())
                .where(
                    DashboardTask.user_id == user.id,
                    DashboardTask.recurring_task_id == rule.id,
                    DashboardTask.bucket == "active",
                    DashboardTask.status != "Completed",
                )
                .order_by(DashboardTask.occurrence_date.desc(), DashboardTask.id.desc())
                .limit(1)
            )
        if occ is None:
            raise HTTPException(404, "No uncompleted occurrence found to delete.")
        change_task(db, occ, {"bucket": "deleted"}, performed_by=performer)
        db.commit()
        return {"message": "Selected occurrence moved to Deleted Tasks."}

    # Stop recurrence and remove uncompleted occurrences while preserving completed ones!
    uncompleted = db.scalars(
        select(DashboardTask)
        .options(*task_query_options())
        .where(
            DashboardTask.user_id == user.id,
            DashboardTask.recurring_task_id == rule.id,
            DashboardTask.bucket != "deleted",
            DashboardTask.status != "Completed",
        )
    ).all()
    for occ in uncompleted:
        guard_no_active_timer(db, occ)
        change_task(db, occ, {"bucket": "deleted"}, performed_by=performer)

    now = datetime.now(UTC)
    rule.status = "Stopped"
    rule.next_occurrence_date = None
    rule.updated_at = now

    record_history(
        db,
        None,
        "recurring_stopped",
        f"Recurring task '{rule.title}' stopped and uncompleted occurrences removed.",
        {"recurring_task_id": rule.id, "removed_occurrences": len(uncompleted)},
        now,
        user_id=user.id,
        task_display_id=rule.id,
        task_name=rule.title,
        category_name=rule.category,
        activity_type="Recurring Task Stopped",
        previous_value="Active",
        new_value="Stopped",
        performed_by=performer,
    )
    db.commit()
    return {
        "message": "Recurring task stopped and future uncompleted occurrences removed.",
        "removedOccurrences": len(uncompleted),
    }
