from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from sqlalchemy import case, func, or_, select, update
from sqlalchemy.orm import selectinload

from app.models import (
    ActiveTimerSession,
    DashboardTask,
    DashboardTransaction,
    TaskHistoryEntry,
    TaskNote,
    TaskSubtask,
    TimeEntry,
    User,
)

SCALAR_FIELDS = {
    "title",
    "description",
    "category",
    "category_id",
    "priority",
    "status",
    "start_date",
    "due_date",
    "due_time",
    "bucket",
    "kanban_order",
}
DETAIL_DEFAULTS = {
    "tags": [],
    "estimated_minutes": 0,
    "planned_budget": Decimal(0),
    "attachments": [],
    "links": [],
    "reminder": "None",
    "recurrence": "None",
    "dependencies": [],
    "milestones": [],
}

ACTION_DEFAULT_TYPE = {
    "created": "Task Created",
    "duplicated": "Task Duplicated",
    "updated": "Task Updated",
    "status_changed": "Task Status Changed",
    "priority_changed": "Task Priority Changed",
    "category_changed": "Task Category Changed",
    "rescheduled": "Task Rescheduled",
    "completed": "Task Completed",
    "reopened": "Task Reopened",
    "archived": "Task Archived",
    "unarchived": "Task Unarchived",
    "deleted": "Task Deleted",
    "restored": "Task Restored",
    "permanently_deleted": "Task Permanently Deleted",
    "subtask_created": "Subtask Created",
    "subtask_updated": "Subtask Updated",
    "subtask_completed": "Subtask Completed",
    "subtask_deleted": "Subtask Deleted",
    "note_added": "Note Added",
    "note_updated": "Note Updated",
    "note_deleted": "Note Deleted",
}


def resolve_tz(tz_name: str | None) -> ZoneInfo:
    if not tz_name:
        return ZoneInfo("UTC")
    try:
        return ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        return ZoneInfo("UTC")


def utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def iso_or_none(value: datetime | None) -> str | None:
    return utc(value).isoformat() if value is not None else None


def elapsed(task: DashboardTask) -> int:
    return task.tracked_seconds + (
        max(0, int((datetime.now(UTC) - utc(task.timer_started_at)).total_seconds()))
        if task.timer_started_at
        else 0
    )


def stop_timer(task: DashboardTask) -> None:
    task.tracked_seconds = elapsed(task)
    task.timer_started_at = None


def recompute_task_tracked_seconds(db, task: DashboardTask) -> int:
    total = (
        db.scalar(
            select(func.coalesce(func.sum(TimeEntry.duration_seconds), 0)).where(
                TimeEntry.user_id == task.user_id,
                TimeEntry.task_id == task.id,
            )
        )
        or 0
    )
    task.tracked_seconds = int(total)
    return task.tracked_seconds


def has_active_timer(db, user_id: int, task_id: int) -> bool:
    session_id = db.scalar(
        select(ActiveTimerSession.id).where(
            ActiveTimerSession.user_id == user_id,
            ActiveTimerSession.task_id == task_id,
        )
    )
    if session_id is not None:
        return True
    legacy = db.scalar(
        select(DashboardTask.timer_started_at).where(
            DashboardTask.user_id == user_id,
            DashboardTask.id == task_id,
        )
    )
    return legacy is not None


def guard_no_active_timer(db, task: DashboardTask) -> None:
    if has_active_timer(db, task.user_id, task.id):
        raise HTTPException(
            409,
            "Stop the active timer for this task before archiving or deleting it.",
        )


def actor_name(db, user_id: int) -> str:
    name = db.scalar(select(User.full_name).where(User.id == user_id))
    return name or "User"


def lock_owner(db, user_id: int) -> None:
    db.scalar(select(User.id).where(User.id == user_id).with_for_update())


def task_query_options():
    return (
        selectinload(DashboardTask.subtasks_rel),
        selectinload(DashboardTask.notes_rel),
        selectinload(DashboardTask.history_rel),
    )


def owned_task(db, user_id: int, task_id: int) -> DashboardTask:
    task = db.scalar(
        select(DashboardTask)
        .options(*task_query_options())
        .where(DashboardTask.user_id == user_id, DashboardTask.id == task_id)
    )
    if task is None:
        raise HTTPException(404, "Task not found.")
    return task


def next_kanban_order(db, user_id: int, status: str) -> int:
    current_max = db.scalar(
        select(func.max(DashboardTask.kanban_order)).where(
            DashboardTask.user_id == user_id,
            DashboardTask.status == status,
            DashboardTask.bucket != "deleted",
        )
    )
    return (current_max or 0) + 1


def validate_dependencies(
    db, user_id: int, dependencies: list[int], task_id=None
) -> None:
    if not dependencies and task_id is None:
        return
    rows = db.scalars(
        select(DashboardTask).where(DashboardTask.user_id == user_id)
    ).all()
    graph = {
        row.id: [int(dep) for dep in (row.details or {}).get("dependencies", [])]
        for row in rows
    }
    deps = [int(dep) for dep in dependencies]
    if any(dep not in graph for dep in deps):
        raise HTTPException(404, "Task dependency not found.")
    if task_id is None:
        return
    target = int(task_id)
    visited = set()
    pending = list(deps)
    while pending:
        node = pending.pop()
        if node == target:
            raise HTTPException(422, "Task dependencies cannot form a cycle.")
        if node not in visited:
            visited.add(node)
            pending.extend(graph.get(node, []))


def record_history(
    db,
    task: DashboardTask | None,
    action: str,
    summary: str,
    changes: dict | None = None,
    when: datetime | None = None,
    *,
    user_id: int | None = None,
    task_display_id: int | None = None,
    task_name: str | None = None,
    category_name: str | None = None,
    activity_type: str | None = None,
    previous_value: str = "",
    new_value: str = "",
    performed_by: str | None = None,
) -> TaskHistoryEntry:
    owner_id = user_id if user_id is not None else (task.user_id if task else 0)
    performer = performed_by or actor_name(db, owner_id)
    resolved_type = activity_type or ACTION_DEFAULT_TYPE.get(action, "Task Updated")
    entry = TaskHistoryEntry(
        task_id=task.id if task is not None else None,
        task_display_id=(
            task_display_id
            if task_display_id is not None
            else (task.id if task is not None else 0)
        ),
        task_name=(
            task_name
            if task_name is not None
            else (task.title if task is not None else "")
        )[:150],
        category_name=(
            category_name
            if category_name is not None
            else (task.category if task is not None else "")
        )[:60],
        user_id=owner_id,
        activity_type=resolved_type,
        action=action,
        summary=summary[:500],
        previous_value=str(previous_value or "")[:1000],
        new_value=str(new_value or "")[:1000],
        performed_by=performer[:120],
        changes=changes or {},
        created_at=when or datetime.now(UTC),
    )
    db.add(entry)
    return entry


def extract_detail_fields(payload_json: dict) -> dict:
    return {key: payload_json[key] for key in DETAIL_DEFAULTS if key in payload_json}


def sync_subtasks(
    db, task: DashboardTask, items: list[dict], now: datetime, performer: str
) -> bool:
    existing = {row.id: row for row in list(task.subtasks_rel)}
    kept_ids: set[int] = set()
    changed = False
    for pos, item in enumerate(items):
        sub_id = item.get("id")
        if sub_id is not None:
            row = existing.get(sub_id)
            if row is None:
                raise HTTPException(404, "Subtask not found.")
            kept_ids.add(sub_id)
            old_title, old_done = row.title, row.completed
            new_done = bool(item["completed"])
            if old_title != item["title"] or old_done != new_done:
                changed = True
                row.updated_at = now
                if old_done != new_done and new_done:
                    record_history(
                        db,
                        task,
                        "subtask_updated",
                        f"Subtask '{item['title']}' completed.",
                        {"subtask_id": row.id, "completed": True},
                        now,
                        activity_type="Subtask Completed",
                        previous_value="Incomplete",
                        new_value="Completed",
                        performed_by=performer,
                    )
                else:
                    record_history(
                        db,
                        task,
                        "subtask_updated",
                        f"Subtask '{item['title']}' updated.",
                        {"subtask_id": row.id, "title": item["title"]},
                        now,
                        activity_type="Subtask Updated",
                        previous_value=old_title,
                        new_value=item["title"],
                        performed_by=performer,
                    )
            row.title = item["title"]
            row.completed = new_done
            row.position = pos
        else:
            changed = True
            sub = TaskSubtask(
                task_id=task.id,
                user_id=task.user_id,
                title=item["title"],
                completed=bool(item["completed"]),
                position=pos,
                created_at=now,
                updated_at=now,
            )
            task.subtasks_rel.append(sub)
            db.flush()
            record_history(
                db,
                task,
                "subtask_created",
                f"Subtask '{item['title']}' added.",
                {"subtask_id": sub.id, "title": item["title"]},
                now,
                activity_type="Subtask Created",
                new_value=item["title"],
                performed_by=performer,
            )
    for sub_id, row in existing.items():
        if sub_id not in kept_ids:
            changed = True
            record_history(
                db,
                task,
                "subtask_deleted",
                f"Subtask #{row.id} removed.",
                {"subtask_id": row.id},
                now,
                activity_type="Subtask Deleted",
                previous_value=row.title,
                performed_by=performer,
            )
            task.subtasks_rel.remove(row)
            db.delete(row)
    return changed


def sync_notes(
    db, task: DashboardTask, items: list[dict], now: datetime, performer: str
) -> bool:
    existing = {row.id: row for row in list(task.notes_rel)}
    kept_ids: set[int] = set()
    changed = False
    for pos, item in enumerate(items):
        note_id = item.get("id")
        if note_id is not None:
            row = existing.get(note_id)
            if row is None:
                raise HTTPException(404, "Note not found.")
            kept_ids.add(note_id)
            if row.content != item["content"]:
                changed = True
                old_snippet = row.content[:120]
                row.content = item["content"]
                row.updated_at = now
                record_history(
                    db,
                    task,
                    "note_updated",
                    f"Note #{row.id} updated.",
                    {"note_id": row.id},
                    now,
                    activity_type="Note Updated",
                    previous_value=old_snippet,
                    new_value=item["content"][:120],
                    performed_by=performer,
                )
            row.position = pos
        else:
            changed = True
            note = TaskNote(
                task_id=task.id,
                user_id=task.user_id,
                content=item["content"],
                position=pos,
                created_at=now,
                updated_at=now,
            )
            task.notes_rel.append(note)
            db.flush()
            record_history(
                db,
                task,
                "note_added",
                f"Note #{note.id} added.",
                {"note_id": note.id},
                now,
                activity_type="Note Added",
                new_value=item["content"][:120],
                performed_by=performer,
            )
    for note_id, row in existing.items():
        if note_id not in kept_ids:
            changed = True
            record_history(
                db,
                task,
                "note_deleted",
                f"Note #{row.id} removed.",
                {"note_id": row.id},
                now,
                activity_type="Note Deleted",
                previous_value=row.content[:120],
                performed_by=performer,
            )
            task.notes_rel.remove(row)
            db.delete(row)
    return changed


def change_task(
    db,
    task: DashboardTask,
    changes: dict,
    *,
    history_action: str | None = None,
    history_summary: str | None = None,
    activity_type: str | None = None,
    performed_by: str | None = None,
) -> None:
    target_bucket = changes.get("bucket", task.bucket)
    if task.bucket == "deleted" and target_bucket == "deleted":
        raise HTTPException(
            409, "Deleted tasks cannot be edited. Restore the task first."
        )

    if target_bucket in {"archived", "deleted"} and target_bucket != task.bucket:
        guard_no_active_timer(db, task)

    eff_start = changes.get("start_date", task.start_date)
    eff_due = changes.get("due_date", task.due_date)
    if eff_start is not None and eff_due is not None and eff_due < eff_start:
        raise HTTPException(422, "Due date cannot be earlier than start date.")

    now = datetime.now(UTC)
    performer = performed_by or actor_name(db, task.user_id)
    before = {
        "title": task.title,
        "description": task.description,
        "category": task.category,
        "priority": task.priority,
        "status": task.status,
        "start_date": task.start_date.isoformat() if task.start_date else "",
        "due_date": task.due_date.isoformat() if task.due_date else "",
        "due_time": task.due_time or "",
        "bucket": task.bucket,
        "is_archived": task.is_archived,
    }
    changed_fields: list[str] = []
    field_diffs: dict[str, dict[str, str]] = {}

    details = dict(task.details or {})
    for key, value in changes.items():
        if key in {"subtasks", "notes"}:
            continue
        if key in SCALAR_FIELDS:
            old_val = getattr(task, key)
            if old_val != value:
                changed_fields.append(key)
                if key != "category_id":
                    field_diffs[key] = {
                        "previous": str(old_val if old_val is not None else ""),
                        "new": str(value if value is not None else ""),
                    }
                setattr(task, key, value)
        elif key in DETAIL_DEFAULTS and details.get(key) != value:
            changed_fields.append(key)
            details[key] = value

    if "subtasks" in changes and sync_subtasks(
        db, task, changes["subtasks"], now, performer
    ):
        changed_fields.append("subtasks")
    if "notes" in changes and sync_notes(db, task, changes["notes"], now, performer):
        changed_fields.append("notes")

    # Completion state & timestamps
    if before["status"] != task.status:
        if task.status == "Completed":
            task.completed = True
            task.completed_at = now
        else:
            task.completed = False
            task.completed_at = None
    else:
        task.completed = task.status == "Completed"
        if task.completed and task.completed_at is None:
            task.completed_at = now

    if task.completed or task.bucket != "active":
        stop_timer(task)

    # Bucket / Archive / Soft-delete transitions
    if before["bucket"] != task.bucket:
        if task.bucket == "archived":
            task.is_archived = True
            task.archived_at = now
            task.deleted_at = None
        elif task.bucket == "deleted":
            task.previous_status = before["status"]
            task.previous_bucket = (
                "archived"
                if before["is_archived"] or before["bucket"] == "archived"
                else "active"
            )
            task.deleted_at = now
        else:
            # Moving back to active
            task.is_archived = False
            task.archived_at = None
            task.deleted_at = None
            task.previous_status = None
            task.previous_bucket = None

    task.updated_at = now
    task.details = details

    # Record high-fidelity history entries
    if before["bucket"] != task.bucket:
        if task.bucket == "archived":
            record_history(
                db,
                task,
                "archived",
                "Task archived.",
                {"fields": ["bucket"], "diffs": field_diffs},
                now,
                activity_type="Task Archived",
                previous_value="Unarchived",
                new_value="Archived",
                performed_by=performer,
            )
        elif task.bucket == "deleted":
            record_history(
                db,
                task,
                "deleted",
                "Task moved to Deleted Tasks.",
                {"fields": ["bucket"], "previous_status": task.previous_status},
                now,
                activity_type="Task Deleted",
                previous_value=before["status"],
                new_value="Deleted",
                performed_by=performer,
            )
        elif before["bucket"] == "archived":
            record_history(
                db,
                task,
                "unarchived",
                "Task unarchived.",
                {"fields": ["bucket"]},
                now,
                activity_type="Task Unarchived",
                previous_value="Archived",
                new_value="Active",
                performed_by=performer,
            )
        else:
            record_history(
                db,
                task,
                "restored",
                "Task restored from Deleted Tasks.",
                {"fields": ["bucket"], "status": task.status},
                now,
                activity_type="Task Restored",
                previous_value="Deleted",
                new_value=task.status,
                performed_by=performer,
            )
        return

    if activity_type == "Task Reopened" or history_action == "reopened":
        record_history(
            db,
            task,
            "reopened",
            history_summary or "Task reopened.",
            {"fields": changed_fields, "diffs": field_diffs},
            now,
            activity_type="Task Reopened",
            previous_value=before["status"],
            new_value=task.status,
            performed_by=performer,
        )
        return

    if activity_type == "Task Rescheduled" or history_action == "rescheduled":
        prev_sched = f"{before['start_date'] or '—'} → {before['due_date'] or '—'} {before['due_time']}".strip()
        new_sched = (
            f"{task.start_date.isoformat() if task.start_date else '—'} → "
            f"{task.due_date.isoformat() if task.due_date else '—'} {task.due_time or ''}"
        ).strip()
        record_history(
            db,
            task,
            "rescheduled",
            history_summary or f"Task rescheduled to {task.due_date}.",
            {"fields": changed_fields, "diffs": field_diffs},
            now,
            activity_type="Task Rescheduled",
            previous_value=prev_sched,
            new_value=new_sched,
            performed_by=performer,
        )
        return

    if before["status"] != task.status:
        act_type = (
            "Task Completed" if task.status == "Completed" else "Task Status Changed"
        )
        summary = (
            "Task marked as Completed."
            if task.status == "Completed"
            else f"Status changed from {before['status']} to {task.status}."
        )
        record_history(
            db,
            task,
            "status_changed",
            summary,
            {
                "from": before["status"],
                "to": task.status,
                "fields": changed_fields,
                "diffs": field_diffs,
            },
            now,
            activity_type=act_type,
            previous_value=before["status"],
            new_value=task.status,
            performed_by=performer,
        )

    if before["priority"] != task.priority:
        record_history(
            db,
            task,
            "priority_changed",
            f"Priority changed from {before['priority']} to {task.priority}.",
            {"from": before["priority"], "to": task.priority, "diffs": field_diffs},
            now,
            activity_type="Task Priority Changed",
            previous_value=before["priority"],
            new_value=task.priority,
            performed_by=performer,
        )

    if before["category"] != task.category:
        record_history(
            db,
            task,
            "category_changed",
            f"Category changed from {before['category']} to {task.category}.",
            {"from": before["category"], "to": task.category, "diffs": field_diffs},
            now,
            activity_type="Task Category Changed",
            previous_value=before["category"],
            new_value=task.category,
            performed_by=performer,
        )

    other_scalar_changes = [
        f
        for f in changed_fields
        if f
        not in {"status", "priority", "category", "category_id", "subtasks", "notes"}
    ]
    if other_scalar_changes or history_action:
        prev_summary = ", ".join(
            f"{k}: {field_diffs[k]['previous'] or 'empty'}"
            for k in other_scalar_changes
            if k in field_diffs
        )
        new_summary = ", ".join(
            f"{k}: {field_diffs[k]['new'] or 'empty'}"
            for k in other_scalar_changes
            if k in field_diffs
        )
        record_history(
            db,
            task,
            history_action or "updated",
            history_summary or "Task details updated.",
            {"fields": changed_fields, "diffs": field_diffs},
            now,
            activity_type=activity_type or "Task Updated",
            previous_value=prev_summary,
            new_value=new_summary,
            performed_by=performer,
        )


def permanently_delete_task(db, task: DashboardTask, performer: str) -> int:
    guard_no_active_timer(db, task)
    old_id = task.id
    user_id = task.user_id
    category_name = task.category
    now = datetime.now(UTC)

    # Preserve financial transactions while detaching deleted task FK
    db.execute(
        update(DashboardTransaction)
        .where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.task_id == old_id,
        )
        .values(task_id=None)
    )

    # Scrub sensitive deleted task text from retained history records
    db.execute(
        update(TaskHistoryEntry)
        .where(
            TaskHistoryEntry.user_id == user_id,
            or_(
                TaskHistoryEntry.task_id == old_id,
                TaskHistoryEntry.task_display_id == old_id,
            ),
        )
        .values(
            task_id=None,
            task_name=f"Deleted Task #{old_id}",
            summary=f"Historical activity on permanently deleted Task #{old_id}.",
            previous_value="",
            new_value="",
            changes={},
        )
    )

    db.delete(task)
    db.flush()

    record_history(
        db,
        None,
        "permanently_deleted",
        f"Task #{old_id} was permanently deleted.",
        {"task_display_id": old_id},
        now,
        user_id=user_id,
        task_display_id=old_id,
        task_name=f"Deleted Task #{old_id}",
        category_name=category_name,
        activity_type="Task Permanently Deleted",
        previous_value="Soft Deleted",
        new_value="Permanently Deleted",
        performed_by=performer,
    )
    return old_id


def expense_totals(
    db, user_id: int, task_ids: list[int] | None = None
) -> dict[int, Decimal]:
    if task_ids is not None and not task_ids:
        return {}
    from app.services.finance.ledger import get_currency_map
    from app.services.task_finance import (
        allocation_offsets,
        convert_allocation,
        list_allocations,
    )

    rows = [
        row
        for row in list_allocations(db, user_id, task_ids=task_ids)
        if row[4].type == "expense" and row[4].status == "Completed"
    ]
    if not rows:
        return {}
    currencies = get_currency_map(db, user_id)
    default = next(currency for currency in currencies.values() if currency.is_default)
    offsets = allocation_offsets(
        db, user_id, {tx.id for _, link_id, _, _, tx, _ in rows if link_id is not None}
    )
    totals = {}
    for task_id, link_id, allocated, _, tx, _ in rows:
        converted = convert_allocation(
            tx, allocated, offsets.get(link_id, Decimal(0)), default.code, currencies
        )
        totals[task_id] = totals.get(task_id, Decimal(0)) + converted
    return totals


def response_task(task: DashboardTask, expenses: Decimal | int = 0) -> dict:
    raw_details = task.details or {}
    subtasks = sorted(task.subtasks_rel, key=lambda item: (item.position, item.id))
    notes = sorted(task.notes_rel, key=lambda item: (item.position, item.id))
    history = sorted(
        task.history_rel, key=lambda item: (utc(item.created_at), item.id), reverse=True
    )
    return {
        "id": task.id,
        "title": task.title,
        "description": task.description or "",
        "category_id": task.category_id,
        "category": task.category,
        "priority": task.priority,
        "status": task.status,
        "previous_status": task.previous_status,
        "previous_bucket": task.previous_bucket,
        "start_date": task.start_date,
        "due_date": task.due_date,
        "due_time": task.due_time or "",
        "completed": task.completed,
        "completed_at": iso_or_none(task.completed_at),
        "is_archived": bool(task.is_archived),
        "bucket": task.bucket,
        "kanban_order": task.kanban_order,
        "recurring_task_id": task.recurring_task_id,
        "occurrence_date": task.occurrence_date,
        "subtasks": [
            {"id": item.id, "title": item.title, "completed": item.completed}
            for item in subtasks
        ],
        "notes": [
            {
                "id": item.id,
                "content": item.content,
                "created_at": utc(item.created_at).isoformat(),
                "updated_at": utc(item.updated_at).isoformat(),
            }
            for item in notes
        ],
        "history": [
            {
                "id": item.id,
                "task_id": item.task_id,
                "task_display_id": item.task_display_id or task.id,
                "task_name": item.task_name or task.title,
                "category_name": item.category_name or task.category,
                "activity_type": item.activity_type or "Task Updated",
                "action": item.action,
                "summary": item.summary,
                "previous_value": item.previous_value or "",
                "new_value": item.new_value or "",
                "performed_by": item.performed_by or "User",
                "changes": item.changes or {},
                "created_at": utc(item.created_at).isoformat(),
            }
            for item in history
        ],
        "tags": list(raw_details.get("tags", [])),
        "estimated_minutes": int(raw_details.get("estimated_minutes", 0)),
        "planned_budget": Decimal(str(raw_details.get("planned_budget", 0))),
        "attachments": list(raw_details.get("attachments", [])),
        "links": list(raw_details.get("links", [])),
        "reminder": str(raw_details.get("reminder", "None")),
        "recurrence": str(raw_details.get("recurrence", "None")),
        "dependencies": [int(dep) for dep in raw_details.get("dependencies", [])],
        "milestones": list(raw_details.get("milestones", [])),
        "tracked_seconds": elapsed(task),
        "linked_expenses": Decimal(str(expenses)),
        "archived_at": iso_or_none(task.archived_at),
        "deleted_at": iso_or_none(task.deleted_at),
        "created_at": utc(task.created_at).isoformat(),
        "updated_at": utc(task.updated_at).isoformat(),
    }


def _sort_expression(sort_by: str):
    if sort_by == "id":
        return DashboardTask.id
    if sort_by == "title":
        return func.lower(DashboardTask.title)
    if sort_by == "category":
        return func.lower(DashboardTask.category)
    if sort_by == "priority":
        return case(
            (DashboardTask.priority == "Low", 1),
            (DashboardTask.priority == "Medium", 2),
            (DashboardTask.priority == "High", 3),
            (DashboardTask.priority == "Urgent", 4),
            else_=0,
        )
    if sort_by == "status":
        return case(
            (DashboardTask.status == "To Do", 1),
            (DashboardTask.status == "In Progress", 2),
            (DashboardTask.status == "On Hold", 3),
            (DashboardTask.status == "Completed", 4),
            (DashboardTask.status == "Cancelled", 5),
            else_=0,
        )
    if sort_by == "start_date":
        return DashboardTask.start_date
    if sort_by == "due_date":
        return DashboardTask.due_date
    if sort_by == "completed_at":
        return DashboardTask.completed_at
    if sort_by == "deleted_at":
        return DashboardTask.deleted_at
    if sort_by == "kanban_order":
        return DashboardTask.kanban_order
    if sort_by == "updated_at":
        return DashboardTask.updated_at
    return DashboardTask.created_at


def list_user_tasks(
    db,
    user,
    *,
    bucket: str | None = None,
    search: str = "",
    category: str = "",
    category_id: int | None = None,
    priority: str | None = None,
    status: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    sort_by: str = "created_at",
    sort_dir: str = "desc",
    page: int = 1,
    page_size: int = 50,
) -> dict:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "Start date filter must be on or before end date.")

    conditions = [DashboardTask.user_id == user.id]
    if bucket is not None:
        conditions.append(DashboardTask.bucket == bucket)
    if search.strip():
        needle = search.strip().lower()
        conditions.append(
            or_(
                func.lower(DashboardTask.title).contains(needle, autoescape=True),
                func.lower(DashboardTask.description).contains(needle, autoescape=True),
            )
        )
    if category_id is not None:
        conditions.append(DashboardTask.category_id == category_id)
    elif category.strip():
        conditions.append(
            func.lower(DashboardTask.category) == category.strip().lower()
        )
    if priority is not None:
        conditions.append(DashboardTask.priority == priority)
    if status is not None:
        conditions.append(DashboardTask.status == status)
    if date_from is not None:
        effective_end = func.coalesce(DashboardTask.due_date, DashboardTask.start_date)
        conditions.append(effective_end >= date_from)
    if date_to is not None:
        effective_start = func.coalesce(
            DashboardTask.start_date, DashboardTask.due_date
        )
        conditions.append(effective_start <= date_to)

    total = (
        db.scalar(select(func.count()).select_from(DashboardTask).where(*conditions))
        or 0
    )

    expr = _sort_expression(sort_by)
    ordered = expr.asc() if sort_dir == "asc" else expr.desc()
    if sort_by in {"start_date", "due_date", "completed_at", "deleted_at"}:
        ordered = ordered.nulls_last()
    tie_breaker = (
        DashboardTask.id.asc() if sort_dir == "asc" else DashboardTask.id.desc()
    )

    rows = db.scalars(
        select(DashboardTask)
        .options(*task_query_options())
        .where(*conditions)
        .order_by(ordered, tie_breaker)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    totals = expense_totals(db, user.id, [row.id for row in rows])
    active_session_task = db.scalar(
        select(ActiveTimerSession.task_id).where(
            ActiveTimerSession.user_id == user.id,
            ActiveTimerSession.status == "running",
        )
    )
    legacy_timer = db.scalar(
        select(DashboardTask.id).where(
            DashboardTask.user_id == user.id,
            DashboardTask.timer_started_at.is_not(None),
        )
    )
    serialized = [response_task(row, totals.get(row.id, 0)) for row in rows]
    return {
        "user": user,
        "items": serialized,
        "tasks": serialized,
        "total": total,
        "page": page,
        "page_size": page_size,
        "timer_id": active_session_task or legacy_timer,
    }


def _is_overdue_in_tz(task: DashboardTask, now_local: datetime) -> bool:
    if task.due_date is None or task.status in {"Completed", "Cancelled"}:
        return False
    today = now_local.date()
    if task.due_date < today:
        return True
    if task.due_date > today:
        return False
    if not task.due_time:
        return False
    now_hhmm = now_local.strftime("%H:%M")
    return task.due_time < now_hhmm


def build_schedule_overview(
    db,
    user,
    *,
    tz_name: str = "UTC",
    search: str = "",
    category_id: int | None = None,
    priority: str | None = None,
    status: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "Start date filter must be on or before end date.")

    tz = resolve_tz(tz_name)
    now_local = datetime.now(tz)
    today = now_local.date()
    tomorrow = today + timedelta(days=1)
    next_7_end = today + timedelta(days=7)

    # Summary cards calculated from ALL real database records for this user
    all_user_tasks = db.scalars(
        select(DashboardTask).where(
            DashboardTask.user_id == user.id,
            DashboardTask.bucket != "deleted",
        )
    ).all()

    completed_today_count = 0
    unfiltered_overdue = 0
    unfiltered_today = 0
    unfiltered_upcoming = 0

    for row in all_user_tasks:
        if (
            row.status == "Completed"
            and row.completed_at is not None
            and utc(row.completed_at).astimezone(tz).date() == today
        ):
            completed_today_count += 1
        if (
            row.bucket != "active"
            or row.is_archived
            or row.status in {"Completed", "Cancelled"}
        ):
            continue
        if _is_overdue_in_tz(row, now_local):
            unfiltered_overdue += 1
        elif (
            row.due_date == today
            or row.start_date == today
            or (
                row.start_date is not None
                and row.due_date is not None
                and row.start_date <= today <= row.due_date
            )
        ):
            unfiltered_today += 1
        elif (row.due_date and row.due_date > today) or (
            row.start_date and row.start_date > today
        ):
            unfiltered_upcoming += 1

    # Filtered active incomplete tasks for section tables
    conditions = [
        DashboardTask.user_id == user.id,
        DashboardTask.bucket == "active",
        DashboardTask.is_archived.is_(False),
        DashboardTask.status.not_in(["Completed", "Cancelled"]),
    ]
    if search.strip():
        needle = search.strip().lower()
        conditions.append(
            func.lower(DashboardTask.title).contains(needle, autoescape=True)
        )
    if category_id is not None:
        conditions.append(DashboardTask.category_id == category_id)
    if priority is not None:
        conditions.append(DashboardTask.priority == priority)
    if status is not None:
        conditions.append(DashboardTask.status == status)
    if date_from is not None:
        conditions.append(
            func.coalesce(DashboardTask.due_date, DashboardTask.start_date) >= date_from
        )
    if date_to is not None:
        conditions.append(
            func.coalesce(DashboardTask.start_date, DashboardTask.due_date) <= date_to
        )

    rows = db.scalars(
        select(DashboardTask)
        .options(*task_query_options())
        .where(*conditions)
        .order_by(
            DashboardTask.due_date.asc().nulls_last(),
            DashboardTask.start_date.asc().nulls_last(),
            DashboardTask.id.asc(),
        )
    ).all()
    totals = expense_totals(db, user.id, [r.id for r in rows])

    overdue_sec: list[dict] = []
    today_sec: list[dict] = []
    tomorrow_sec: list[dict] = []
    next7_sec: list[dict] = []
    later_sec: list[dict] = []

    for row in rows:
        item = response_task(row, totals.get(row.id, 0))
        if _is_overdue_in_tz(row, now_local):
            overdue_sec.append(item)
            continue
        if (
            row.due_date == today
            or row.start_date == today
            or (
                row.start_date is not None
                and row.due_date is not None
                and row.start_date <= today <= row.due_date
            )
        ):
            today_sec.append(item)
            continue
        if row.due_date == tomorrow or row.start_date == tomorrow:
            tomorrow_sec.append(item)
            continue
        target_date = (
            row.start_date
            if (row.start_date and row.start_date > today)
            else row.due_date
        )
        if (
            row.due_date
            and row.due_date > today
            and (target_date is None or row.due_date < target_date)
        ):
            target_date = row.due_date
        if target_date is not None and tomorrow < target_date <= next_7_end:
            next7_sec.append(item)
        else:
            later_sec.append(item)

    return {
        "summary": {
            "todays_tasks": unfiltered_today,
            "upcoming_tasks": unfiltered_upcoming,
            "overdue_tasks": unfiltered_overdue,
            "completed_today": completed_today_count,
        },
        "overdue": overdue_sec,
        "today": today_sec,
        "tomorrow": tomorrow_sec,
        "next_7_days": next7_sec,
        "later": later_sec,
    }


def list_achieved_tasks(
    db,
    user,
    *,
    tab: str = "all",
    search: str = "",
    category_id: int | None = None,
    priority: str | None = None,
    completed_from: date | None = None,
    completed_to: date | None = None,
    archive_status: str = "all",
    tz_name: str = "UTC",
    page: int = 1,
    page_size: int = 10,
) -> dict:
    if completed_from and completed_to and completed_from > completed_to:
        raise HTTPException(422, "Completion start date must be on or before end date.")

    tz = resolve_tz(tz_name)
    now_local = datetime.now(tz)
    today = now_local.date()
    week_start = today - timedelta(days=today.weekday())
    month_start = today.replace(day=1)

    base_achieved = [
        DashboardTask.user_id == user.id,
        DashboardTask.bucket != "deleted",
        or_(
            DashboardTask.status == "Completed",
            DashboardTask.is_archived.is_(True),
            DashboardTask.bucket == "archived",
        ),
    ]
    all_rows = db.scalars(select(DashboardTask).where(*base_achieved)).all()
    completed_today = 0
    completed_week = 0
    completed_month = 0
    for row in all_rows:
        stamp = row.completed_at or (
            row.updated_at if row.status == "Completed" else None
        )
        if stamp is not None and row.status == "Completed":
            comp_date = utc(stamp).astimezone(tz).date()
            if comp_date == today:
                completed_today += 1
            if comp_date >= week_start:
                completed_week += 1
            if comp_date >= month_start:
                completed_month += 1

    conditions = list(base_achieved)
    if tab == "completed":
        conditions.extend(
            [
                DashboardTask.status == "Completed",
                DashboardTask.is_archived.is_(False),
                DashboardTask.bucket == "active",
            ]
        )
    elif tab == "archived":
        conditions.append(
            or_(DashboardTask.is_archived.is_(True), DashboardTask.bucket == "archived")
        )

    if archive_status == "archived":
        conditions.append(
            or_(DashboardTask.is_archived.is_(True), DashboardTask.bucket == "archived")
        )
    elif archive_status == "unarchived":
        conditions.extend(
            [DashboardTask.is_archived.is_(False), DashboardTask.bucket == "active"]
        )

    if search.strip():
        needle = search.strip().lower()
        conditions.append(
            func.lower(DashboardTask.title).contains(needle, autoescape=True)
        )
    if category_id is not None:
        conditions.append(DashboardTask.category_id == category_id)
    if priority is not None:
        conditions.append(DashboardTask.priority == priority)
    if completed_from is not None:
        start_utc = datetime.combine(
            completed_from, datetime.min.time(), tz
        ).astimezone(UTC)
        conditions.append(
            func.coalesce(DashboardTask.completed_at, DashboardTask.updated_at)
            >= start_utc
        )
    if completed_to is not None:
        end_utc = datetime.combine(completed_to, datetime.max.time(), tz).astimezone(
            UTC
        )
        conditions.append(
            func.coalesce(DashboardTask.completed_at, DashboardTask.updated_at)
            <= end_utc
        )

    total = (
        db.scalar(select(func.count()).select_from(DashboardTask).where(*conditions))
        or 0
    )
    rows = db.scalars(
        select(DashboardTask)
        .options(*task_query_options())
        .where(*conditions)
        .order_by(
            DashboardTask.completed_at.desc().nulls_last(),
            DashboardTask.updated_at.desc(),
            DashboardTask.id.desc(),
        )
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    totals = expense_totals(db, user.id, [r.id for r in rows])
    return {
        "summary": {
            "total_achieved": len(all_rows),
            "completed_today": completed_today,
            "completed_this_week": completed_week,
            "completed_this_month": completed_month,
        },
        "items": [response_task(r, totals.get(r.id, 0)) for r in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def list_deleted_tasks(
    db,
    user,
    *,
    search: str = "",
    category_id: int | None = None,
    priority: str | None = None,
    previous_status: str | None = None,
    deleted_from: date | None = None,
    deleted_to: date | None = None,
    tz_name: str = "UTC",
    page: int = 1,
    page_size: int = 10,
) -> dict:
    if deleted_from and deleted_to and deleted_from > deleted_to:
        raise HTTPException(422, "Deleted start date must be on or before end date.")

    tz = resolve_tz(tz_name)
    conditions = [
        DashboardTask.user_id == user.id,
        DashboardTask.bucket == "deleted",
    ]
    if search.strip():
        needle = search.strip().lower()
        conditions.append(
            func.lower(DashboardTask.title).contains(needle, autoescape=True)
        )
    if category_id is not None:
        conditions.append(DashboardTask.category_id == category_id)
    if priority is not None:
        conditions.append(DashboardTask.priority == priority)
    if previous_status is not None:
        conditions.append(
            func.coalesce(DashboardTask.previous_status, DashboardTask.status)
            == previous_status
        )
    if deleted_from is not None:
        start_utc = datetime.combine(deleted_from, datetime.min.time(), tz).astimezone(
            UTC
        )
        conditions.append(
            func.coalesce(DashboardTask.deleted_at, DashboardTask.updated_at)
            >= start_utc
        )
    if deleted_to is not None:
        end_utc = datetime.combine(deleted_to, datetime.max.time(), tz).astimezone(UTC)
        conditions.append(
            func.coalesce(DashboardTask.deleted_at, DashboardTask.updated_at) <= end_utc
        )

    total = (
        db.scalar(select(func.count()).select_from(DashboardTask).where(*conditions))
        or 0
    )
    rows = db.scalars(
        select(DashboardTask)
        .options(*task_query_options())
        .where(*conditions)
        .order_by(
            DashboardTask.deleted_at.desc().nulls_last(),
            DashboardTask.id.desc(),
        )
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    totals = expense_totals(db, user.id, [r.id for r in rows])
    return {
        "user": user,
        "items": [response_task(r, totals.get(r.id, 0)) for r in rows],
        "tasks": [response_task(r, totals.get(r.id, 0)) for r in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
        "timer_id": None,
    }


def patch_values(payload) -> dict:
    values = payload.model_dump(mode="json", exclude_unset=True)
    if "start_date" in values:
        values["start_date"] = payload.start_date
    if "due_date" in values:
        values["due_date"] = payload.due_date
    return values


def full_update_values(payload) -> dict:
    values = payload.model_dump(mode="json")
    values["start_date"] = payload.start_date
    values["due_date"] = payload.due_date
    return values
