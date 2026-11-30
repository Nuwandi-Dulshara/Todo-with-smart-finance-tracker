from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import Cast, String, func, or_, select

from app.api.dashboard import CurrentUser, Database, PathId
from app.models import TaskHistoryEntry
from app.schemas import MAX_RECORD_ID
from app.schemas.task_history import ActivityRecord, HistoryCollection
from app.services.tasks import resolve_tz, utc

router = APIRouter(prefix="/api/v1/task-history", tags=["task history"])

CANONICAL_ACTIVITY_TYPES = [
    "Task Created",
    "Task Updated",
    "Task Duplicated",
    "Task Status Changed",
    "Task Priority Changed",
    "Task Category Changed",
    "Task Rescheduled",
    "Task Completed",
    "Task Reopened",
    "Task Archived",
    "Task Unarchived",
    "Task Deleted",
    "Task Restored",
    "Task Permanently Deleted",
    "Subtask Created",
    "Subtask Updated",
    "Subtask Completed",
    "Subtask Deleted",
    "Note Added",
    "Note Updated",
    "Note Deleted",
    "Recurring Task Created",
    "Recurring Task Generated",
    "Recurring Task Updated",
    "Recurring Task Paused",
    "Recurring Task Resumed",
    "Recurring Task Stopped",
    "Timer Started",
    "Timer Paused",
    "Timer Resumed",
    "Timer Stopped",
    "Time Entry Added",
    "Time Entry Updated",
    "Time Entry Deleted",
]

UPDATE_TYPES = {
    "Task Updated",
    "Task Status Changed",
    "Task Priority Changed",
    "Task Category Changed",
    "Task Rescheduled",
    "Subtask Created",
    "Subtask Updated",
    "Subtask Completed",
    "Subtask Deleted",
    "Note Added",
    "Note Updated",
    "Note Deleted",
}


def _serialize_activity(row: TaskHistoryEntry) -> dict:
    display_id = row.task_display_id or row.task_id or 0
    return {
        "id": row.id,
        "task_id": row.task_id,
        "task_display_id": display_id,
        "task_name": row.task_name or f"Task #{display_id}",
        "category_name": row.category_name or "",
        "activity_type": row.activity_type or "Task Updated",
        "action": row.action,
        "summary": row.summary,
        "previous_value": row.previous_value or "",
        "new_value": row.new_value or "",
        "performed_by": row.performed_by or "User",
        "changes": row.changes or {},
        "created_at": utc(row.created_at).isoformat(),
    }


@router.get("", response_model=HistoryCollection)
def list_history(
    user: CurrentUser,
    db: Database,
    search: str = "",
    task_id: Annotated[int | None, Query(ge=1, le=MAX_RECORD_ID)] = None,
    category: str = "",
    activity_type: str = "",
    date_from: date | None = None,
    date_to: date | None = None,
    tz: str = "UTC",
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 15,
):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "Start date must be on or before end date.")

    zone = resolve_tz(tz)
    today_local = datetime.now(zone).date()

    conditions = [TaskHistoryEntry.user_id == user.id]
    if search.strip():
        needle = search.strip().lower()
        id_needle = needle.lstrip("#")
        search_conds = [
            func.lower(TaskHistoryEntry.task_name).contains(needle, autoescape=True)
        ]
        if id_needle.isdigit():
            search_conds.append(TaskHistoryEntry.task_display_id == int(id_needle))
        else:
            search_conds.append(
                Cast(TaskHistoryEntry.task_display_id, String).contains(
                    needle, autoescape=True
                )
            )
        conditions.append(or_(*search_conds))

    if task_id is not None:
        conditions.append(
            or_(
                TaskHistoryEntry.task_id == task_id,
                TaskHistoryEntry.task_display_id == task_id,
            )
        )
    if category.strip():
        conditions.append(
            func.lower(TaskHistoryEntry.category_name) == category.strip().lower()
        )
    if activity_type.strip():
        conditions.append(TaskHistoryEntry.activity_type == activity_type.strip())
    if date_from is not None:
        start_utc = datetime.combine(date_from, datetime.min.time(), zone).astimezone(
            UTC
        )
        conditions.append(TaskHistoryEntry.created_at >= start_utc)
    if date_to is not None:
        end_utc = datetime.combine(date_to, datetime.max.time(), zone).astimezone(UTC)
        conditions.append(TaskHistoryEntry.created_at <= end_utc)

    # Summary values respond directly to the selected filters (Section 7.2)
    matching_all = db.scalars(select(TaskHistoryEntry).where(*conditions)).all()
    activities_today = 0
    tasks_created = 0
    tasks_completed = 0
    tasks_updated = 0
    for item in matching_all:
        if utc(item.created_at).astimezone(zone).date() == today_local:
            activities_today += 1
        atype = item.activity_type
        if atype in {"Task Created", "Task Duplicated", "Recurring Task Generated"}:
            tasks_created += 1
        elif atype == "Task Completed":
            tasks_completed += 1
        elif atype in UPDATE_TYPES:
            tasks_updated += 1

    total = len(matching_all)
    rows = db.scalars(
        select(TaskHistoryEntry)
        .where(*conditions)
        .order_by(TaskHistoryEntry.created_at.desc(), TaskHistoryEntry.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "summary": {
            "total_activities": total,
            "activities_today": activities_today,
            "tasks_created": tasks_created,
            "tasks_completed": tasks_completed,
            "tasks_updated": tasks_updated,
        },
        "items": [_serialize_activity(r) for r in rows],
        "activity_types": CANONICAL_ACTIVITY_TYPES,
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/{activity_id}", response_model=ActivityRecord)
def read_activity_details(activity_id: PathId, user: CurrentUser, db: Database):
    row = db.scalar(
        select(TaskHistoryEntry).where(
            TaskHistoryEntry.user_id == user.id,
            TaskHistoryEntry.id == activity_id,
        )
    )
    if row is None:
        raise HTTPException(404, "Activity record not found.")
    return _serialize_activity(row)
