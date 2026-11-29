from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.dashboard import CurrentUser, Database, PathId, RequestKey
from app.models import DashboardTask, TaskNote, TaskSubtask
from app.schemas import MAX_RECORD_ID
from app.schemas.tasks import (
    BulkUpdate,
    Priority,
    SubtaskPatch,
    TaskBucket,
    TaskCollection,
    TaskCreate,
    TaskPatch,
    TaskResponse,
    TaskSortField,
    TaskStatus,
    TaskUpdate,
    TimerUpdate,
)
from app.services.task_categories import category_values
from app.services.tasks import (
    change_task,
    expense_totals,
    extract_detail_fields,
    full_update_values,
    list_user_tasks,
    lock_owner,
    owned_task,
    patch_values,
    record_history,
    response_task,
    stop_timer,
    task_query_options,
    validate_dependencies,
)

router = APIRouter(prefix="/api/v1/tasks", tags=["tasks"])


def _persist_new_task(
    db: Database,
    user_id: int,
    payload: TaskCreate,
    request_key: UUID | None = None,
    duplicate_source: int | None = None,
) -> DashboardTask:
    lock_owner(db, user_id)
    validate_dependencies(db, user_id, payload.dependencies)
    cat_vals = category_values(
        db,
        user_id,
        {"category_id": payload.category_id, "category": payload.category},
    )
    key = request_key or uuid4()
    query = (
        select(DashboardTask)
        .options(*task_query_options())
        .where(DashboardTask.user_id == user_id, DashboardTask.request_id == key)
    )
    existing = db.scalar(query)
    if existing is not None:
        if duplicate_source is not None:
            if (existing.details or {}).get("duplicate_source") != str(
                duplicate_source
            ):
                raise HTTPException(409, "Submission key already used.")
            return existing
        if (
            existing.title != payload.title
            or existing.category_id != cat_vals["category_id"]
            or existing.priority != payload.priority
            or existing.status != payload.status
            or existing.start_date != payload.start_date
            or existing.due_date != payload.due_date
        ):
            raise HTTPException(
                409,
                "This submission was already saved with different values. Reload your workspace before submitting again.",
            )
        return existing

    now = datetime.now(UTC)
    payload_json = payload.model_dump(mode="json")
    details = extract_detail_fields(payload_json)
    if duplicate_source is not None:
        details["duplicate_source"] = str(duplicate_source)

    task = DashboardTask(
        user_id=user_id,
        request_id=key,
        title=payload.title,
        description=payload.description,
        category=cat_vals["category"],
        category_id=cat_vals["category_id"],
        priority=payload.priority,
        status=payload.status,
        start_date=payload.start_date,
        due_date=payload.due_date,
        due_time=payload.due_time,
        completed=payload.status == "Completed",
        bucket="active",
        details=details,
        created_at=now,
        updated_at=now,
    )
    db.add(task)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(query)
        if existing is not None:
            return existing
        raise

    for pos, sub in enumerate(payload.subtasks):
        db.add(
            TaskSubtask(
                task_id=task.id,
                user_id=user_id,
                title=sub.title,
                completed=sub.completed,
                position=pos,
                created_at=now,
                updated_at=now,
            )
        )
    for pos, note in enumerate(payload.notes):
        db.add(
            TaskNote(
                task_id=task.id,
                user_id=user_id,
                content=note.content,
                position=pos,
                created_at=now,
                updated_at=now,
            )
        )
    record_history(
        db,
        task,
        "created",
        "Task duplicated" if duplicate_source is not None else "Task created",
        {
            "status": task.status,
            "priority": task.priority,
            "category": task.category,
            **(
                {"duplicate_source": duplicate_source}
                if duplicate_source is not None
                else {}
            ),
        },
        now,
    )
    db.commit()
    return owned_task(db, user_id, task.id)


@router.get("", response_model=TaskCollection)
def list_tasks(
    user: CurrentUser,
    db: Database,
    bucket: TaskBucket | None = None,
    search: str = "",
    category: str = "",
    category_id: Annotated[int | None, Query(ge=1, le=MAX_RECORD_ID)] = None,
    priority: Priority | None = None,
    status: TaskStatus | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    sort_by: TaskSortField = "created_at",
    sort_dir: Literal["asc", "desc"] = "desc",
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
):
    return list_user_tasks(
        db,
        user,
        bucket=bucket,
        search=search,
        category=category,
        category_id=category_id,
        priority=priority,
        status=status,
        date_from=date_from,
        date_to=date_to,
        sort_by=sort_by,
        sort_dir=sort_dir,
        page=page,
        page_size=page_size,
    )


@router.get("/{task_id}", response_model=TaskResponse)
def read_task(task_id: PathId, user: CurrentUser, db: Database):
    task = owned_task(db, user.id, task_id)
    totals = expense_totals(db, user.id, [task.id])
    return response_task(task, totals.get(task.id, 0))


@router.post("", response_model=TaskResponse, status_code=201)
def create_task(
    payload: TaskCreate,
    user: CurrentUser,
    db: Database,
    request_key: RequestKey = None,
):
    task = _persist_new_task(db, user.id, payload, request_key=request_key)
    return response_task(task, 0)


@router.put("/{task_id}", response_model=TaskResponse)
def replace_task(
    task_id: PathId,
    payload: TaskUpdate,
    user: CurrentUser,
    db: Database,
):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    validate_dependencies(db, user.id, payload.dependencies, task.id)
    changes = category_values(db, user.id, full_update_values(payload))
    change_task(db, task, changes)
    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: PathId,
    payload: TaskPatch,
    user: CurrentUser,
    db: Database,
):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    changes = category_values(db, user.id, patch_values(payload))
    if "dependencies" in changes:
        validate_dependencies(db, user.id, changes["dependencies"], task.id)
    change_task(db, task, changes)
    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.patch("/{task_id}/subtasks/{subtask_id}", response_model=TaskResponse)
def update_subtask(
    task_id: PathId,
    subtask_id: PathId,
    payload: SubtaskPatch,
    user: CurrentUser,
    db: Database,
):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    subtask = next((row for row in task.subtasks_rel if row.id == subtask_id), None)
    if subtask is None:
        raise HTTPException(404, "Subtask not found.")
    now = datetime.now(UTC)
    changes_meta: dict = {"subtask_id": subtask.id}
    if payload.title is not None and payload.title != subtask.title:
        changes_meta["title"] = payload.title
        subtask.title = payload.title
        subtask.updated_at = now
    if payload.completed is not None and payload.completed != subtask.completed:
        changes_meta["completed"] = payload.completed
        subtask.completed = payload.completed
        subtask.updated_at = now
    task.updated_at = now
    summary = (
        f"Subtask '{subtask.title}' marked {'completed' if subtask.completed else 'incomplete'}"
        if payload.completed is not None
        else f"Subtask '{subtask.title}' updated"
    )
    record_history(db, task, "subtask_updated", summary, changes_meta, now)
    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.post("/{task_id}/archive", response_model=TaskResponse)
def archive_task(task_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    change_task(db, task, {"bucket": "archived"})
    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.delete("/{task_id}")
def soft_delete_task(task_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    change_task(db, task, {"bucket": "deleted"})
    db.commit()
    return {"message": "Task moved to Deleted Tasks.", "id": task.id}


@router.post("/bulk", response_model=TaskCollection)
def bulk_update(payload: BulkUpdate, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    tasks = [owned_task(db, user.id, tid) for tid in dict.fromkeys(payload.ids)]
    changes = category_values(db, user.id, patch_values(payload.changes))
    for task in tasks:
        if "dependencies" in changes:
            validate_dependencies(db, user.id, changes["dependencies"], task.id)
        change_task(db, task, changes)
        db.flush()
    db.commit()
    return list_user_tasks(db, user)


@router.post("/{task_id}/duplicate", response_model=TaskResponse, status_code=201)
def duplicate_task(
    task_id: PathId,
    user: CurrentUser,
    db: Database,
    request_key: RequestKey = None,
):
    source = owned_task(db, user.id, task_id)
    data = response_task(source)
    payload = TaskCreate.model_validate(
        {
            "title": source.title[:113] + " (Copy)",
            "description": data["description"],
            "category_id": source.category_id,
            "priority": data["priority"],
            "status": "To Do",
            "start_date": source.start_date,
            "due_date": source.due_date,
            "due_time": data["due_time"],
            "subtasks": [
                {"title": sub["title"], "completed": False} for sub in data["subtasks"]
            ],
            "notes": [{"content": note["content"]} for note in data["notes"]],
            "tags": data["tags"],
            "estimated_minutes": data["estimated_minutes"],
            "planned_budget": data["planned_budget"],
            "attachments": data["attachments"],
            "links": data["links"],
            "reminder": data["reminder"],
            "recurrence": data["recurrence"],
            "dependencies": data["dependencies"],
            "milestones": data["milestones"],
        }
    )
    task = _persist_new_task(
        db,
        user.id,
        payload,
        request_key=request_key,
        duplicate_source=task_id,
    )
    return response_task(task, 0)


@router.put("/{task_id}/timer", response_model=TaskCollection)
def update_timer(
    task_id: PathId,
    payload: TimerUpdate,
    user: CurrentUser,
    db: Database,
):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    if payload.running:
        if task.bucket != "active" or task.status in {"Completed", "Cancelled"}:
            raise HTTPException(422, "Only active, unfinished tasks can be timed.")
        running = db.scalars(
            select(DashboardTask).where(
                DashboardTask.user_id == user.id,
                DashboardTask.timer_started_at.is_not(None),
            )
        ).all()
        for other in running:
            if other.id != task.id:
                stop_timer(other)
        if task.timer_started_at is None:
            task.timer_started_at = datetime.now(UTC)
    else:
        stop_timer(task)
    db.commit()
    return list_user_tasks(db, user)
