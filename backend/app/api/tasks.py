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
    AchievedBulkRequest,
    AchievedCollection,
    BulkUpdate,
    DeletedBulkRequest,
    KanbanMoveRequest,
    Priority,
    RescheduleRequest,
    ScheduleOverviewResponse,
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
from app.services.recurring_tasks import process_due_recurring_tasks
from app.services.task_categories import category_values
from app.services.tasks import (
    actor_name,
    build_schedule_overview,
    change_task,
    expense_totals,
    extract_detail_fields,
    full_update_values,
    guard_no_active_timer,
    list_achieved_tasks,
    list_deleted_tasks,
    list_user_tasks,
    lock_owner,
    next_kanban_order,
    owned_task,
    patch_values,
    permanently_delete_task,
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
    *, commit: bool = True,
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

    is_completed = payload.status == "Completed"
    order_val = next_kanban_order(db, user_id, payload.status)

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
        completed=is_completed,
        completed_at=now if is_completed else None,
        is_archived=False,
        bucket="active",
        kanban_order=order_val,
        details=details,
        created_at=now,
        updated_at=now,
    )
    try:
        with db.begin_nested():
            db.add(task)
            db.flush()
    except IntegrityError:
        existing = db.scalar(query)
        if existing is not None:
            return existing
        raise

    performer = actor_name(db, user_id)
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
        "Task duplicated." if duplicate_source is not None else "Task created.",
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
        activity_type=(
            "Task Duplicated" if duplicate_source is not None else "Task Created"
        ),
        previous_value=(
            f"Task #{duplicate_source}" if duplicate_source is not None else ""
        ),
        new_value=task.title,
        performed_by=performer,
    )
    if commit:
        db.commit()
    else:
        db.flush()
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
    tz: str = "UTC",
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=500)] = 50,
):
    process_due_recurring_tasks(db, user.id, tz)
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


@router.get("/schedule/overview", response_model=ScheduleOverviewResponse)
def read_schedule_overview(
    user: CurrentUser,
    db: Database,
    tz: str = "UTC",
    search: str = "",
    category_id: Annotated[int | None, Query(ge=1, le=MAX_RECORD_ID)] = None,
    priority: Priority | None = None,
    status: TaskStatus | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
):
    process_due_recurring_tasks(db, user.id, tz)
    return build_schedule_overview(
        db,
        user,
        tz_name=tz,
        search=search,
        category_id=category_id,
        priority=priority,
        status=status,
        date_from=date_from,
        date_to=date_to,
    )


@router.get("/achieved", response_model=AchievedCollection)
def read_achieved_tasks(
    user: CurrentUser,
    db: Database,
    tab: Literal["all", "completed", "archived"] = "all",
    search: str = "",
    category_id: Annotated[int | None, Query(ge=1, le=MAX_RECORD_ID)] = None,
    priority: Priority | None = None,
    completed_from: date | None = None,
    completed_to: date | None = None,
    archive_status: Literal["all", "archived", "unarchived"] = "all",
    tz: str = "UTC",
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 10,
):
    return list_achieved_tasks(
        db,
        user,
        tab=tab,
        search=search,
        category_id=category_id,
        priority=priority,
        completed_from=completed_from,
        completed_to=completed_to,
        archive_status=archive_status,
        tz_name=tz,
        page=page,
        page_size=page_size,
    )


@router.post("/achieved/bulk")
def bulk_achieved_action(payload: AchievedBulkRequest, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    performer = actor_name(db, user.id)
    tasks = [owned_task(db, user.id, tid) for tid in dict.fromkeys(payload.ids)]
    for task in tasks:
        if payload.action == "archive":
            change_task(db, task, {"bucket": "archived"}, performed_by=performer)
        elif payload.action == "unarchive":
            change_task(db, task, {"bucket": "active"}, performed_by=performer)
        elif payload.action == "reopen":
            change_task(
                db,
                task,
                {"status": "To Do", "bucket": "active"},
                history_action="reopened",
                history_summary="Task reopened.",
                activity_type="Task Reopened",
                performed_by=performer,
            )
        elif payload.action == "delete":
            change_task(db, task, {"bucket": "deleted"}, performed_by=performer)
        db.flush()
    db.commit()
    return {"message": f"Bulk {payload.action} completed.", "count": len(tasks)}


@router.get("/deleted", response_model=TaskCollection)
def read_deleted_tasks(
    user: CurrentUser,
    db: Database,
    search: str = "",
    category_id: Annotated[int | None, Query(ge=1, le=MAX_RECORD_ID)] = None,
    priority: Priority | None = None,
    previous_status: TaskStatus | None = None,
    deleted_from: date | None = None,
    deleted_to: date | None = None,
    tz: str = "UTC",
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 10,
):
    return list_deleted_tasks(
        db,
        user,
        search=search,
        category_id=category_id,
        priority=priority,
        previous_status=previous_status,
        deleted_from=deleted_from,
        deleted_to=deleted_to,
        tz_name=tz,
        page=page,
        page_size=page_size,
    )


@router.post("/deleted/bulk")
def bulk_deleted_action(payload: DeletedBulkRequest, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    performer = actor_name(db, user.id)
    tasks = [owned_task(db, user.id, tid) for tid in dict.fromkeys(payload.ids)]
    for task in tasks:
        if task.bucket != "deleted":
            raise HTTPException(409, f"Task #{task.id} is not in Deleted Tasks.")
        if payload.action == "restore":
            target_status = task.previous_status or task.status or "To Do"
            target_bucket = (
                task.previous_bucket
                if task.previous_bucket in {"active", "archived"}
                else "active"
            )
            change_task(
                db,
                task,
                {"status": target_status, "bucket": target_bucket},
                performed_by=performer,
            )
        else:
            permanently_delete_task(db, task, performer)
        db.flush()
    db.commit()
    return {"message": f"Bulk {payload.action} completed.", "count": len(tasks)}


@router.delete("/deleted/empty-trash")
def empty_trash(user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    performer = actor_name(db, user.id)
    rows = db.scalars(
        select(DashboardTask)
        .options(*task_query_options())
        .where(
            DashboardTask.user_id == user.id,
            DashboardTask.bucket == "deleted",
        )
    ).all()
    count = len(rows)
    for row in rows:
        permanently_delete_task(db, row, performer)
        db.flush()
    db.commit()
    return {"message": "Trash emptied successfully.", "count": count}


@router.post("/kanban/move", response_model=TaskResponse)
def move_kanban_task(payload: KanbanMoveRequest, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    performer = actor_name(db, user.id)
    task = owned_task(db, user.id, payload.task_id)
    if task.bucket != "active" or task.is_archived:
        raise HTTPException(409, "Only active unarchived tasks can be moved on Kanban.")

    if task.status != payload.status:
        change_task(
            db,
            task,
            {"status": payload.status},
            performed_by=performer,
        )

    ordered = list(dict.fromkeys(payload.ordered_ids))
    if task.id not in ordered:
        ordered.append(task.id)

    column_tasks = {
        row.id: row
        for row in db.scalars(
            select(DashboardTask).where(
                DashboardTask.user_id == user.id,
                DashboardTask.bucket == "active",
                DashboardTask.is_archived.is_(False),
                DashboardTask.status == payload.status,
            )
        ).all()
    }
    pos = 1
    for tid in ordered:
        if tid in column_tasks:
            column_tasks[tid].kanban_order = pos
            pos += 1
    for tid, row in sorted(
        column_tasks.items(), key=lambda kv: (kv[1].kanban_order, kv[0])
    ):
        if tid not in ordered:
            row.kanban_order = pos
            pos += 1

    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.post("/bulk", response_model=TaskCollection)
def bulk_update(payload: BulkUpdate, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    performer = actor_name(db, user.id)
    tasks = [owned_task(db, user.id, tid) for tid in dict.fromkeys(payload.ids)]
    changes = category_values(db, user.id, patch_values(payload.changes))
    for task in tasks:
        if "dependencies" in changes:
            validate_dependencies(db, user.id, changes["dependencies"], task.id)
        change_task(db, task, changes, performed_by=performer)
        db.flush()
    db.commit()
    return list_user_tasks(db, user)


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
    change_task(db, task, changes, performed_by=actor_name(db, user.id))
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
    return apply_task_patch(task_id, payload, user, db)


def apply_task_patch(task_id, payload, user, db, *, commit=True):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    changes = category_values(db, user.id, patch_values(payload))
    if "dependencies" in changes:
        validate_dependencies(db, user.id, changes["dependencies"], task.id)
    change_task(db, task, changes, performed_by=actor_name(db, user.id))
    if commit:
        db.commit()
    else:
        db.flush()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.post("/{task_id}/reschedule", response_model=TaskResponse)
def reschedule_task(
    task_id: PathId,
    payload: RescheduleRequest,
    user: CurrentUser,
    db: Database,
):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    change_task(
        db,
        task,
        {
            "start_date": payload.start_date,
            "due_date": payload.due_date,
            "due_time": payload.due_time,
        },
        history_action="rescheduled",
        history_summary=f"Task rescheduled to {payload.due_date.isoformat()}.",
        activity_type="Task Rescheduled",
        performed_by=actor_name(db, user.id),
    )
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
    if task.bucket == "deleted":
        raise HTTPException(
            409, "Deleted tasks cannot be edited. Restore the task first."
        )
    subtask = next((row for row in task.subtasks_rel if row.id == subtask_id), None)
    if subtask is None:
        raise HTTPException(404, "Subtask not found.")
    now = datetime.now(UTC)
    performer = actor_name(db, user.id)
    changes_meta: dict = {"subtask_id": subtask.id}
    prev_val = subtask.title
    new_val = subtask.title
    act_type = "Subtask Updated"
    if payload.title is not None and payload.title != subtask.title:
        changes_meta["title"] = payload.title
        new_val = payload.title
        subtask.title = payload.title
        subtask.updated_at = now
    if payload.completed is not None and payload.completed != subtask.completed:
        changes_meta["completed"] = payload.completed
        prev_val = "Completed" if subtask.completed else "Incomplete"
        new_val = "Completed" if payload.completed else "Incomplete"
        subtask.completed = payload.completed
        subtask.updated_at = now
        if payload.completed:
            act_type = "Subtask Completed"
    task.updated_at = now
    summary = (
        f"Subtask '{subtask.title}' marked {'completed' if subtask.completed else 'incomplete'}."
        if payload.completed is not None
        else f"Subtask '{subtask.title}' updated."
    )
    record_history(
        db,
        task,
        "subtask_updated",
        summary,
        changes_meta,
        now,
        activity_type=act_type,
        previous_value=prev_val,
        new_value=new_val,
        performed_by=performer,
    )
    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.post("/{task_id}/archive", response_model=TaskResponse)
def archive_task(task_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    change_task(db, task, {"bucket": "archived"}, performed_by=actor_name(db, user.id))
    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.post("/{task_id}/unarchive", response_model=TaskResponse)
def unarchive_task(task_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    change_task(db, task, {"bucket": "active"}, performed_by=actor_name(db, user.id))
    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.post("/{task_id}/reopen", response_model=TaskResponse)
def reopen_task(task_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    change_task(
        db,
        task,
        {"status": "To Do", "bucket": "active"},
        history_action="reopened",
        history_summary="Task reopened.",
        activity_type="Task Reopened",
        performed_by=actor_name(db, user.id),
    )
    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.post("/{task_id}/restore", response_model=TaskResponse)
def restore_task(task_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    if task.bucket != "deleted":
        raise HTTPException(409, "Task is not in Deleted Tasks.")
    target_status = task.previous_status or task.status or "To Do"
    target_bucket = (
        task.previous_bucket
        if task.previous_bucket in {"active", "archived"}
        else "active"
    )
    change_task(
        db,
        task,
        {"status": target_status, "bucket": target_bucket},
        performed_by=actor_name(db, user.id),
    )
    db.commit()
    refreshed = owned_task(db, user.id, task.id)
    totals = expense_totals(db, user.id, [refreshed.id])
    return response_task(refreshed, totals.get(refreshed.id, 0))


@router.delete("/{task_id}/permanent")
def permanent_delete_endpoint(task_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    old_id = permanently_delete_task(db, task, actor_name(db, user.id))
    db.commit()
    return {"message": "Task permanently deleted.", "id": old_id}


@router.delete("/{task_id}")
def soft_delete_task(task_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = owned_task(db, user.id, task_id)
    guard_no_active_timer(db, task)
    change_task(db, task, {"bucket": "deleted"}, performed_by=actor_name(db, user.id))
    db.commit()
    return {"message": "Task moved to Deleted Tasks.", "id": task.id}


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
