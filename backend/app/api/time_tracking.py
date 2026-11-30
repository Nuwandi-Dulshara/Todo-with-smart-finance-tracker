from datetime import UTC, date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.api.dashboard import CurrentUser, Database, PathId
from app.models import ActiveTimerSession, DashboardTask, TimeEntry
from app.schemas import MAX_RECORD_ID
from app.schemas.time_tracking import (
    ActiveTimerResponse,
    ManualTimeEntryUpdate,
    ManualTimeEntryWrite,
    TimeEntryResponse,
    TimeReportsResponse,
    TimerStartRequest,
    TimerStopRequest,
    TimeTrackingOverview,
)
from app.services.tasks import (
    actor_name,
    lock_owner,
    owned_task,
    recompute_task_tracked_seconds,
    record_history,
)
from app.services.time_tracking import (
    build_time_reports,
    compute_time_summaries,
    ensure_no_overlap,
    owned_time_entry,
    pause_user_timer,
    resume_user_timer,
    serialize_active_timer,
    serialize_time_entry,
    start_user_timer,
    stop_user_timer,
)

router = APIRouter(prefix="/api/v1/time-tracking", tags=["time tracking"])


@router.get("/overview", response_model=TimeTrackingOverview)
def read_time_overview(
    user: CurrentUser,
    db: Database,
    search: str = "",
    task_id: Annotated[int | None, Query(ge=1, le=MAX_RECORD_ID)] = None,
    category_id: Annotated[int | None, Query(ge=1, le=MAX_RECORD_ID)] = None,
    date_from: date | None = None,
    date_to: date | None = None,
    entry_type: Literal["Automatic", "Manual"] | None = None,
    tz: str = "UTC",
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 10,
):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "Start date must be on or before end date.")

    session = db.scalar(
        select(ActiveTimerSession).where(ActiveTimerSession.user_id == user.id)
    )
    summary = compute_time_summaries(db, user.id, tz)

    stmt = (
        select(TimeEntry)
        .join(
            DashboardTask,
            (DashboardTask.id == TimeEntry.task_id)
            & (DashboardTask.user_id == TimeEntry.user_id),
        )
        .options(selectinload(TimeEntry.task))
        .where(TimeEntry.user_id == user.id, DashboardTask.bucket != "deleted")
    )
    count_stmt = (
        select(func.count())
        .select_from(TimeEntry)
        .join(
            DashboardTask,
            (DashboardTask.id == TimeEntry.task_id)
            & (DashboardTask.user_id == TimeEntry.user_id),
        )
        .where(TimeEntry.user_id == user.id, DashboardTask.bucket != "deleted")
    )

    extra_conds = []
    if search.strip():
        needle = search.strip().lower()
        extra_conds.append(
            func.lower(DashboardTask.title).contains(needle, autoescape=True)
        )
    if task_id is not None:
        extra_conds.append(TimeEntry.task_id == task_id)
    if category_id is not None:
        extra_conds.append(DashboardTask.category_id == category_id)
    if date_from is not None:
        extra_conds.append(TimeEntry.entry_date >= date_from)
    if date_to is not None:
        extra_conds.append(TimeEntry.entry_date <= date_to)
    if entry_type is not None:
        extra_conds.append(TimeEntry.entry_type == entry_type)

    if extra_conds:
        stmt = stmt.where(*extra_conds)
        count_stmt = count_stmt.where(*extra_conds)

    total = db.scalar(count_stmt) or 0
    rows = db.scalars(
        stmt.order_by(TimeEntry.start_time.desc(), TimeEntry.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "active_timer": serialize_active_timer(db, session),
        "summary": summary,
        "items": [serialize_time_entry(r) for r in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/reports", response_model=TimeReportsResponse)
def read_reports(user: CurrentUser, db: Database, tz: str = "UTC"):
    return build_time_reports(db, user.id, tz)


@router.get("/timer", response_model=ActiveTimerResponse | None)
def read_active_timer(user: CurrentUser, db: Database):
    session = db.scalar(
        select(ActiveTimerSession).where(ActiveTimerSession.user_id == user.id)
    )
    return serialize_active_timer(db, session)


@router.post("/timer/start", response_model=ActiveTimerResponse, status_code=201)
def start_timer_endpoint(payload: TimerStartRequest, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    return start_user_timer(db, user.id, payload.task_id, payload.description)


@router.post("/timer/pause", response_model=ActiveTimerResponse)
def pause_timer_endpoint(user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    return pause_user_timer(db, user.id)


@router.post("/timer/resume", response_model=ActiveTimerResponse)
def resume_timer_endpoint(user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    return resume_user_timer(db, user.id)


@router.post("/timer/stop", response_model=TimeEntryResponse)
def stop_timer_endpoint(payload: TimerStopRequest, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    return stop_user_timer(db, user.id, payload.description, payload.timezone)


@router.get("/entries/{entry_id}", response_model=TimeEntryResponse)
def read_entry(entry_id: PathId, user: CurrentUser, db: Database):
    entry = owned_time_entry(db, user.id, entry_id)
    task = db.get(DashboardTask, entry.task_id)
    return serialize_time_entry(entry, task)


@router.post("/entries", response_model=TimeEntryResponse, status_code=201)
def create_manual_entry(payload: ManualTimeEntryWrite, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, payload.task_id)
    if task.bucket == "deleted":
        raise HTTPException(
            409, "Cannot log time for a deleted task. Restore the task first."
        )
    start_utc, end_utc, duration = payload.resolved_bounds_utc()
    ensure_no_overlap(db, user.id, start_utc, end_utc)

    now = datetime.now(UTC)
    entry = TimeEntry(
        task_id=task.id,
        user_id=user.id,
        entry_date=payload.entry_date,
        start_time=start_utc,
        end_time=end_utc,
        duration_seconds=duration,
        entry_type="Manual",
        description=payload.description.strip()[:1000],
        created_at=now,
        updated_at=now,
    )
    db.add(entry)
    db.flush()
    recompute_task_tracked_seconds(db, task)

    performer = actor_name(db, user.id)
    record_history(
        db,
        task,
        "time_entry_added",
        f"Manual time entry #{entry.id} added ({round(duration / 60, 1)} min).",
        {"time_entry_id": entry.id, "duration_seconds": duration},
        now,
        activity_type="Time Entry Added",
        new_value=f"{payload.start_time} - {payload.end_time}",
        performed_by=performer,
    )
    db.commit()
    db.refresh(entry)
    return serialize_time_entry(entry, task)


@router.put("/entries/{entry_id}", response_model=TimeEntryResponse)
def update_manual_entry(
    entry_id: PathId,
    payload: ManualTimeEntryUpdate,
    user: CurrentUser,
    db: Database,
):
    lock_owner(db, user.id)
    entry = owned_time_entry(db, user.id, entry_id)
    task = owned_task(db, user.id, entry.task_id)
    if task.bucket == "deleted":
        raise HTTPException(409, "Cannot edit time entries of a deleted task.")

    start_utc, end_utc, duration = payload.resolved_bounds_utc()
    ensure_no_overlap(db, user.id, start_utc, end_utc, exclude_entry_id=entry.id)

    old_dur = entry.duration_seconds
    now = datetime.now(UTC)
    entry.entry_date = payload.entry_date
    entry.start_time = start_utc
    entry.end_time = end_utc
    entry.duration_seconds = duration
    entry.description = payload.description.strip()[:1000]
    entry.updated_at = now
    db.flush()
    recompute_task_tracked_seconds(db, task)

    performer = actor_name(db, user.id)
    record_history(
        db,
        task,
        "time_entry_updated",
        f"Time entry #{entry.id} updated.",
        {
            "time_entry_id": entry.id,
            "previous_seconds": old_dur,
            "duration_seconds": duration,
        },
        now,
        activity_type="Time Entry Updated",
        previous_value=f"{round(old_dur / 60, 1)} min",
        new_value=f"{round(duration / 60, 1)} min",
        performed_by=performer,
    )
    db.commit()
    db.refresh(entry)
    return serialize_time_entry(entry, task)


@router.delete("/entries/{entry_id}")
def delete_time_entry(entry_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    entry = owned_time_entry(db, user.id, entry_id)
    task = db.get(DashboardTask, entry.task_id)
    old_id = entry.id
    old_dur = entry.duration_seconds
    db.delete(entry)
    db.flush()
    if task is not None and task.user_id == user.id:
        recompute_task_tracked_seconds(db, task)
        record_history(
            db,
            task,
            "time_entry_deleted",
            f"Time entry #{old_id} deleted.",
            {"time_entry_id": old_id, "duration_seconds": old_dur},
            datetime.now(UTC),
            activity_type="Time Entry Deleted",
            previous_value=f"{round(old_dur / 60, 1)} min",
            performed_by=actor_name(db, user.id),
        )
    db.commit()
    return {"message": "Time entry deleted.", "id": old_id}
