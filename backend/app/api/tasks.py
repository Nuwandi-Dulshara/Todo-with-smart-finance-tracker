from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.api.dashboard import CurrentUser, Database, RequestKey, create_once
from app.models import DashboardTask
from app.schemas.tasks import (
    BulkUpdate,
    TaskCollection,
    TaskCreate,
    TaskPatch,
    TaskResponse,
    TimerUpdate,
)
from app.services.tasks import (
    change_task,
    collection,
    create_values,
    lock_owner,
    owned_task,
    patch_values,
    response_task,
    stop_timer,
    validate_dependencies,
)

router = APIRouter(prefix="/api/v1/tasks", tags=["tasks"])


@router.get("", response_model=TaskCollection)
def list_tasks(user: CurrentUser, db: Database):
    return collection(db, user)


@router.post("", response_model=TaskResponse, status_code=201)
def create_task(
    payload: TaskCreate, user: CurrentUser, db: Database, request_key: RequestKey = None
):
    lock_owner(db, user.id)
    validate_dependencies(db, user.id, payload.dependencies)
    task = create_once(db, DashboardTask, user.id, create_values(payload), request_key)
    return response_task(task)


@router.post("/bulk", response_model=TaskCollection)
def bulk_update(payload: BulkUpdate, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    tasks = [owned_task(db, user.id, task_id) for task_id in dict.fromkeys(payload.ids)]
    changes = patch_values(payload.changes)
    for task in tasks:
        if "dependencies" in changes:
            validate_dependencies(db, user.id, changes["dependencies"], task.id)
        change_task(task, changes)
        db.flush()
    db.commit()
    return collection(db, user)


@router.patch("/{task_id}", response_model=TaskCollection)
def update_task(task_id: UUID, payload: TaskPatch, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    changes = patch_values(payload)
    if "dependencies" in changes:
        validate_dependencies(db, user.id, changes["dependencies"], task.id)
    change_task(task, changes)
    db.commit()
    return collection(db, user)


@router.post("/{task_id}/duplicate", response_model=TaskResponse, status_code=201)
def duplicate_task(
    task_id: UUID, user: CurrentUser, db: Database, request_key: RequestKey = None
):
    lock_owner(db, user.id)
    source = owned_task(db, user.id, task_id)
    key = request_key or uuid4()
    existing = db.scalar(
        select(DashboardTask).where(
            DashboardTask.user_id == user.id, DashboardTask.request_id == key
        )
    )
    if existing is not None:
        if (existing.details or {}).get("duplicate_source") != str(task_id):
            raise HTTPException(409, "Submission key already used.")
        return response_task(existing)
    data = response_task(source)
    payload = TaskCreate.model_validate(
        {name: data[name] for name in TaskCreate.model_fields}
    )
    payload.title = source.title[:113] + " (Copy)"
    payload.status = "To Do"
    payload.subtasks = [
        item.model_copy(update={"id": str(uuid4()), "done": False})
        for item in payload.subtasks
    ]
    values = create_values(payload)
    values["details"]["duplicate_source"] = str(task_id)
    task = create_once(db, DashboardTask, user.id, values, key)
    return response_task(task)


@router.put("/{task_id}/timer", response_model=TaskCollection)
def update_timer(task_id: UUID, payload: TimerUpdate, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    if payload.running:
        if task.bucket != "active" or task.status == "Done":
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
    return collection(db, user)
