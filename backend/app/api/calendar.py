from datetime import UTC, date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.auth import get_current_user
from app.db.database import get_db
from app.models import (
    CalendarEvent,
    CalendarNotification,
    DashboardTask,
    DashboardTransaction,
    FinanceBill,
    FinanceBudget,
    ScheduleReminder,
    TaskCategory,
    User,
    WorkspaceProject,
)
from app.schemas import MAX_RECORD_ID
from app.schemas.calendar import (
    CalendarBootstrapResponse,
    CalendarEventCreate,
    CalendarEventResponse,
    CalendarEventUpdate,
    CalendarFeedResponse,
    CalendarItemActionRequest,
    CalendarNotificationResponse,
    NotificationListResponse,
    ReminderSnoozeRequest,
    RemindersOverviewResponse,
    ScheduleReminderCreate,
    ScheduleReminderResponse,
    ScheduleReminderUpdate,
    WorkspaceProjectCreate,
    WorkspaceProjectResponse,
    WorkspaceProjectUpdate,
)
from app.services.calendar_scheduling import (
    EVENT_TYPE_COLORS,
    build_unified_calendar_feed,
    compute_trigger_utc,
    dispatch_calendar_item_action,
    process_due_reminders_and_notifications,
    reminder_label_for_minutes,
    serialize_project,
    snooze_schedule_reminder,
    sync_event_companion_reminder,
)
from app.services.finance.ledger import lock_finance_owner, name_key, utc_iso

router = APIRouter(prefix="/api/v1/calendar", tags=["calendar-scheduling"])
CurrentUser = Annotated[User, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]
PathId = Annotated[int, Path(ge=1, le=MAX_RECORD_ID)]


def _validate_owned_links(
    db: Session,
    user_id: int,
    *,
    task_id: int | None = None,
    project_id: int | None = None,
    transaction_id: int | None = None,
) -> None:
    if task_id is not None:
        exists = db.scalar(
            select(DashboardTask.id).where(
                DashboardTask.id == task_id, DashboardTask.user_id == user_id
            )
        )
        if exists is None:
            raise HTTPException(404, "Linked task not found.")
    if project_id is not None:
        exists = db.scalar(
            select(WorkspaceProject.id).where(
                WorkspaceProject.id == project_id,
                WorkspaceProject.user_id == user_id,
            )
        )
        if exists is None:
            raise HTTPException(404, "Linked project not found.")
    if transaction_id is not None:
        exists = db.scalar(
            select(DashboardTransaction.id).where(
                DashboardTransaction.id == transaction_id,
                DashboardTransaction.user_id == user_id,
            )
        )
        if exists is None:
            raise HTTPException(404, "Linked transaction not found.")


def _serialize_event(
    ev: CalendarEvent,
    tasks_map: dict[int, str],
    projects_map: dict[int, str],
    txs_map: dict[int, str],
) -> dict:
    return {
        "id": ev.id,
        "title": ev.title,
        "event_type": ev.event_type,
        "description": ev.description or "",
        "start_date": ev.start_date.isoformat(),
        "start_time": ev.start_time or "",
        "end_date": ev.end_date.isoformat(),
        "end_time": ev.end_time or "",
        "all_day": bool(ev.all_day),
        "color": ev.color or EVENT_TYPE_COLORS.get(ev.event_type, "#8b5cf6"),
        "priority": ev.priority,
        "status": ev.status,
        "location": ev.location or "",
        "category_name": ev.category_name or "",
        "linked_task_id": ev.linked_task_id,
        "linked_task_title": tasks_map.get(ev.linked_task_id, "")
        if ev.linked_task_id
        else "",
        "linked_project_id": ev.linked_project_id,
        "linked_project_name": projects_map.get(ev.linked_project_id, "")
        if ev.linked_project_id
        else "",
        "linked_transaction_id": ev.linked_transaction_id,
        "linked_transaction_title": txs_map.get(ev.linked_transaction_id, "")
        if ev.linked_transaction_id
        else "",
        "recurrence_type": ev.recurrence_type,
        "repeat_interval": ev.repeat_interval,
        "repeat_unit": ev.repeat_unit,
        "recurrence_end_date": ev.recurrence_end_date.isoformat()
        if ev.recurrence_end_date
        else None,
        "reminder_minutes_before": ev.reminder_minutes_before,
        "reminder_summary": reminder_label_for_minutes(ev.reminder_minutes_before),
        "notes": ev.notes or "",
        "completed_at": utc_iso(ev.completed_at),
        "created_at": utc_iso(ev.created_at) or "",
        "updated_at": utc_iso(ev.updated_at) or "",
    }


def _load_event_maps(
    db: Session, user_id: int
) -> tuple[dict[int, str], dict[int, str], dict[int, str]]:
    tasks_map = dict(
        db.execute(
            select(DashboardTask.id, DashboardTask.title).where(
                DashboardTask.user_id == user_id
            )
        ).all()
    )
    projects_map = dict(
        db.execute(
            select(WorkspaceProject.id, WorkspaceProject.name).where(
                WorkspaceProject.user_id == user_id
            )
        ).all()
    )
    txs_map = dict(
        db.execute(
            select(DashboardTransaction.id, DashboardTransaction.title).where(
                DashboardTransaction.user_id == user_id
            )
        ).all()
    )
    return tasks_map, projects_map, txs_map


def _resolve_linked_record_info(
    rem: ScheduleReminder,
    tasks_map: dict[int, str],
    projects_map: dict[int, str],
    bills_map: dict[int, str],
    txs_map: dict[int, str],
    budgets_map: dict[int, str],
    events_map: dict[int, str],
) -> tuple[str, str | None]:
    rtype = rem.linked_record_type
    rid = rem.linked_record_id
    if not rtype or not rid:
        return "", None
    if rtype == "task" and rid in tasks_map:
        return f"Task #{rid}: {tasks_map[rid]}", f"/task-management/all-tasks/{rid}"
    if rtype == "project" and rid in projects_map:
        return f"Project #{rid}: {projects_map[rid]}", "/calendar/today-and-upcoming"
    if rtype == "bill" and rid in bills_map:
        return (
            f"Bill #{rid}: {bills_map[rid]}",
            f"/finance/bills-upcoming-transactions/{rid}",
        )
    if rtype == "transaction" and rid in txs_map:
        return (
            f"Transaction #{rid}: {txs_map[rid]}",
            f"/finance/all-transactions/{rid}",
        )
    if rtype == "budget" and rid in budgets_map:
        return f"Budget #{rid}: {budgets_map[rid]}", f"/finance/budget-management/{rid}"
    if rtype == "event" and rid in events_map:
        return f"Event #{rid}: {events_map[rid]}", f"/calendar/calendar/events/{rid}"
    return f"{rtype.capitalize()} #{rid}", None


def _serialize_reminder(rem: ScheduleReminder, maps: dict) -> dict:
    label, route = _resolve_linked_record_info(
        rem,
        maps["tasks"],
        maps["projects"],
        maps["bills"],
        maps["txs"],
        maps["budgets"],
        maps["events"],
    )
    return {
        "id": rem.id,
        "name": rem.name,
        "reminder_type": rem.reminder_type,
        "description": rem.description or "",
        "scheduled_date": rem.scheduled_date.isoformat(),
        "scheduled_time": rem.scheduled_time or "09:00",
        "next_trigger_at": utc_iso(rem.next_trigger_at),
        "snoozed_until": utc_iso(rem.snoozed_until),
        "priority": rem.priority,
        "linked_record_type": rem.linked_record_type,
        "linked_record_id": rem.linked_record_id,
        "linked_record_label": label,
        "linked_record_route": route,
        "frequency": rem.frequency,
        "repeat_interval": rem.repeat_interval,
        "repeat_unit": rem.repeat_unit,
        "end_date": rem.end_date.isoformat() if rem.end_date else None,
        "notification_method": rem.notification_method,
        "status": rem.status,
        "timezone": rem.timezone or "UTC",
        "last_notified_at": utc_iso(rem.last_notified_at),
        "completed_at": utc_iso(rem.completed_at),
        "created_at": utc_iso(rem.created_at) or "",
        "updated_at": utc_iso(rem.updated_at) or "",
    }


def _load_reminder_maps(db: Session, user_id: int) -> dict:
    tasks_map, projects_map, txs_map = _load_event_maps(db, user_id)
    bills_map = dict(
        db.execute(
            select(FinanceBill.id, FinanceBill.name).where(
                FinanceBill.user_id == user_id, FinanceBill.bucket == "active"
            )
        ).all()
    )
    budgets_map = dict(
        db.execute(
            select(FinanceBudget.id, FinanceBudget.name).where(
                FinanceBudget.user_id == user_id
            )
        ).all()
    )
    events_map = dict(
        db.execute(
            select(CalendarEvent.id, CalendarEvent.title).where(
                CalendarEvent.user_id == user_id
            )
        ).all()
    )
    return {
        "tasks": tasks_map,
        "projects": projects_map,
        "txs": txs_map,
        "bills": bills_map,
        "budgets": budgets_map,
        "events": events_map,
    }


@router.get("/bootstrap", response_model=CalendarBootstrapResponse)
def get_calendar_bootstrap(user: CurrentUser, db: Database):
    projects = db.scalars(
        select(WorkspaceProject)
        .where(WorkspaceProject.user_id == user.id)
        .order_by(WorkspaceProject.id.desc())
    ).all()
    categories = db.scalars(
        select(TaskCategory)
        .where(TaskCategory.user_id == user.id)
        .order_by(TaskCategory.name.asc())
    ).all()
    tasks = db.scalars(
        select(DashboardTask)
        .where(DashboardTask.user_id == user.id, DashboardTask.bucket == "active")
        .order_by(DashboardTask.id.desc())
        .limit(100)
    ).all()
    bills = db.scalars(
        select(FinanceBill)
        .where(FinanceBill.user_id == user.id, FinanceBill.bucket == "active")
        .order_by(FinanceBill.due_date.asc())
        .limit(100)
    ).all()
    txs = db.scalars(
        select(DashboardTransaction)
        .where(
            DashboardTransaction.user_id == user.id,
            DashboardTransaction.bucket != "deleted",
        )
        .order_by(DashboardTransaction.id.desc())
        .limit(100)
    ).all()
    budgets = db.scalars(
        select(FinanceBudget)
        .where(FinanceBudget.user_id == user.id)
        .order_by(FinanceBudget.id.desc())
    ).all()

    return {
        "projects": [serialize_project(p) for p in projects],
        "categories": [{"id": c.id, "name": c.name} for c in categories],
        "tasks": [
            {
                "id": t.id,
                "title": t.title,
                "status": t.status,
                "dueDate": t.due_date.isoformat() if t.due_date else None,
            }
            for t in tasks
        ],
        "bills": [
            {
                "id": b.id,
                "name": b.name,
                "dueDate": b.due_date.isoformat(),
                "status": b.status,
            }
            for b in bills
        ],
        "transactions": [
            {
                "id": tx.id,
                "title": tx.title,
                "type": tx.type,
                "date": tx.date.isoformat(),
            }
            for tx in txs
        ],
        "budgets": [
            {"id": bg.id, "name": bg.name, "status": bg.status} for bg in budgets
        ],
    }


@router.get("/projects", response_model=list[WorkspaceProjectResponse])
def list_projects(user: CurrentUser, db: Database):
    rows = db.scalars(
        select(WorkspaceProject)
        .where(WorkspaceProject.user_id == user.id)
        .order_by(WorkspaceProject.id.desc())
    ).all()
    return [serialize_project(r) for r in rows]


@router.post("/projects", response_model=WorkspaceProjectResponse, status_code=201)
def create_project(payload: WorkspaceProjectCreate, user: CurrentUser, db: Database):
    return persist_project(payload, user, db)


def persist_project(payload, user, db, *, commit=True):
    lock_finance_owner(db, user.id)
    pkey = name_key(payload.name)
    dup = db.scalar(
        select(WorkspaceProject.id).where(
            WorkspaceProject.user_id == user.id, WorkspaceProject.name_key == pkey
        )
    )
    if dup is not None:
        raise HTTPException(
            409, f"A project named '{payload.name.strip()}' already exists."
        )
    now = datetime.now(UTC)
    proj = WorkspaceProject(
        user_id=user.id,
        name=payload.name.strip(),
        name_key=pkey,
        description=payload.description.strip(),
        color=payload.color.strip() or "#ec4899",
        target_date=payload.target_date,
        priority=payload.priority,
        status=payload.status,
        completed_at=now if payload.status == "Completed" else None,
        created_at=now,
        updated_at=now,
    )
    db.add(proj)
    if commit:
        db.commit()
    else:
        db.flush()
    return serialize_project(proj)


@router.patch("/projects/{project_id}", response_model=WorkspaceProjectResponse)
def update_project(
    project_id: PathId,
    payload: WorkspaceProjectUpdate,
    user: CurrentUser,
    db: Database,
):
    return patch_project(project_id, payload, user, db)


def patch_project(project_id, payload, user, db, *, commit=True):
    lock_finance_owner(db, user.id)
    proj = db.scalar(
        select(WorkspaceProject).where(
            WorkspaceProject.id == project_id,
            WorkspaceProject.user_id == user.id,
        )
    )
    if proj is None:
        raise HTTPException(404, "Project not found.")

    if payload.name is not None:
        pkey = name_key(payload.name)
        dup = db.scalar(
            select(WorkspaceProject.id).where(
                WorkspaceProject.user_id == user.id,
                WorkspaceProject.name_key == pkey,
                WorkspaceProject.id != proj.id,
            )
        )
        if dup is not None:
            raise HTTPException(
                409, f"A project named '{payload.name.strip()}' already exists."
            )
        proj.name = payload.name.strip()
        proj.name_key = pkey

    if payload.description is not None:
        proj.description = payload.description.strip()
    if payload.color is not None:
        proj.color = payload.color.strip()
    if payload.clear_target_date:
        proj.target_date = None
    elif payload.target_date is not None:
        proj.target_date = payload.target_date
    if payload.priority is not None:
        proj.priority = payload.priority
    if payload.status is not None:
        proj.status = payload.status
        proj.completed_at = datetime.now(UTC) if payload.status == "Completed" else None
    proj.updated_at = datetime.now(UTC)
    if commit:
        db.commit()
    else:
        db.flush()
    return serialize_project(proj)


@router.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: PathId, user: CurrentUser, db: Database):
    proj = db.scalar(
        select(WorkspaceProject).where(
            WorkspaceProject.id == project_id,
            WorkspaceProject.user_id == user.id,
        )
    )
    if proj is None:
        raise HTTPException(404, "Project not found.")
    db.delete(proj)
    db.commit()


@router.get("/feed", response_model=CalendarFeedResponse)
def get_calendar_feed(
    user: CurrentUser,
    db: Database,
    start_date: Annotated[date | None, Query(alias="startDate")] = None,
    end_date: Annotated[date | None, Query(alias="endDate")] = None,
    search: Annotated[str | None, Query(max_length=200)] = None,
    event_type: Annotated[str | None, Query(alias="eventType")] = None,
    category: Annotated[str | None, Query(max_length=80)] = None,
    project_id: Annotated[
        int | None, Query(alias="projectId", ge=1, le=MAX_RECORD_ID)
    ] = None,
    priority: Annotated[str | None, Query()] = None,
    status: Annotated[str | None, Query()] = None,
):
    today = date.today()
    resolved_start = start_date or (today - timedelta(days=90))
    resolved_end = end_date or (today + timedelta(days=180))
    if resolved_end < resolved_start:
        raise HTTPException(422, "End date cannot be earlier than start date.")

    return build_unified_calendar_feed(
        db,
        user.id,
        start_date=resolved_start,
        end_date=resolved_end,
        search=search,
        event_type=event_type,
        category=category,
        project_id=project_id,
        priority=priority,
        status=status,
    )


@router.post("/items/action")
def calendar_item_action_endpoint(
    payload: CalendarItemActionRequest, user: CurrentUser, db: Database
):
    return dispatch_calendar_item_action(
        db,
        user,
        source_type=payload.source_type,
        record_id=payload.record_id,
        action=payload.action,
        target_date=payload.target_date,
        target_time=payload.target_time,
    )


@router.get("/events", response_model=list[CalendarEventResponse])
def list_events(user: CurrentUser, db: Database):
    rows = db.scalars(
        select(CalendarEvent)
        .where(CalendarEvent.user_id == user.id)
        .order_by(CalendarEvent.start_date.asc(), CalendarEvent.id.asc())
    ).all()
    tasks_map, projects_map, txs_map = _load_event_maps(db, user.id)
    return [_serialize_event(ev, tasks_map, projects_map, txs_map) for ev in rows]


@router.post("/events", response_model=CalendarEventResponse, status_code=201)
def create_event(payload: CalendarEventCreate, user: CurrentUser, db: Database):
    return persist_event(payload, user, db)


def persist_event(payload, user, db, *, commit=True):
    lock_finance_owner(db, user.id)
    _validate_owned_links(
        db,
        user.id,
        task_id=payload.linked_task_id,
        project_id=payload.linked_project_id,
        transaction_id=payload.linked_transaction_id,
    )
    now = datetime.now(UTC)
    default_color = EVENT_TYPE_COLORS.get(payload.event_type, "#8b5cf6")
    ev = CalendarEvent(
        user_id=user.id,
        title=payload.title.strip(),
        event_type=payload.event_type,
        description=payload.description.strip(),
        start_date=payload.start_date,
        start_time="" if payload.all_day else payload.start_time,
        end_date=payload.end_date,
        end_time="" if payload.all_day else payload.end_time,
        all_day=payload.all_day,
        color=payload.color.strip() or default_color,
        priority=payload.priority,
        status=payload.status,
        location=payload.location.strip(),
        category_name=payload.category_name.strip(),
        linked_task_id=payload.linked_task_id,
        linked_project_id=payload.linked_project_id,
        linked_transaction_id=payload.linked_transaction_id,
        recurrence_type=payload.recurrence_type,
        repeat_interval=payload.repeat_interval,
        repeat_unit=payload.repeat_unit,
        recurrence_end_date=(
            payload.recurrence_end_date if payload.recurrence_type != "None" else None
        ),
        completed_occurrences=[],
        reminder_minutes_before=payload.reminder_minutes_before,
        notes=payload.notes.strip(),
        completed_at=now if payload.status == "Completed" else None,
        created_at=now,
        updated_at=now,
    )
    db.add(ev)
    db.flush()
    sync_event_companion_reminder(db, ev)
    if commit:
        db.commit()
    else:
        db.flush()
    tasks_map, projects_map, txs_map = _load_event_maps(db, user.id)
    return _serialize_event(ev, tasks_map, projects_map, txs_map)


@router.get("/events/{event_id}", response_model=CalendarEventResponse)
def get_event(event_id: PathId, user: CurrentUser, db: Database):
    ev = db.scalar(
        select(CalendarEvent).where(
            CalendarEvent.id == event_id, CalendarEvent.user_id == user.id
        )
    )
    if ev is None:
        raise HTTPException(404, "Calendar event not found.")
    tasks_map, projects_map, txs_map = _load_event_maps(db, user.id)
    return _serialize_event(ev, tasks_map, projects_map, txs_map)


@router.patch("/events/{event_id}", response_model=CalendarEventResponse)
def update_event(
    event_id: PathId,
    payload: CalendarEventUpdate,
    user: CurrentUser,
    db: Database,
):
    lock_finance_owner(db, user.id)
    ev = db.scalar(
        select(CalendarEvent).where(
            CalendarEvent.id == event_id, CalendarEvent.user_id == user.id
        )
    )
    if ev is None:
        raise HTTPException(404, "Calendar event not found.")

    next_task_id = (
        None
        if payload.clear_linked_task
        else (
            payload.linked_task_id
            if payload.linked_task_id is not None
            else ev.linked_task_id
        )
    )
    next_proj_id = (
        None
        if payload.clear_linked_project
        else (
            payload.linked_project_id
            if payload.linked_project_id is not None
            else ev.linked_project_id
        )
    )
    next_tx_id = (
        None
        if payload.clear_linked_transaction
        else (
            payload.linked_transaction_id
            if payload.linked_transaction_id is not None
            else ev.linked_transaction_id
        )
    )
    _validate_owned_links(
        db,
        user.id,
        task_id=next_task_id,
        project_id=next_proj_id,
        transaction_id=next_tx_id,
    )

    new_start = payload.start_date if payload.start_date is not None else ev.start_date
    new_end = payload.end_date if payload.end_date is not None else ev.end_date
    if new_end < new_start:
        raise HTTPException(422, "End date cannot be earlier than start date.")

    new_all_day = payload.all_day if payload.all_day is not None else ev.all_day
    new_st_time = (
        ""
        if new_all_day
        else (payload.start_time if payload.start_time is not None else ev.start_time)
    )
    new_en_time = (
        ""
        if new_all_day
        else (payload.end_time if payload.end_time is not None else ev.end_time)
    )
    if (
        not new_all_day
        and new_start == new_end
        and new_st_time
        and new_en_time
        and new_en_time < new_st_time
    ):
        raise HTTPException(
            422, "End time cannot be earlier than start time on the same day."
        )

    if payload.title is not None:
        ev.title = payload.title.strip()
    if payload.event_type is not None:
        ev.event_type = payload.event_type
    if payload.description is not None:
        ev.description = payload.description.strip()
    ev.start_date = new_start
    ev.end_date = new_end
    ev.all_day = new_all_day
    ev.start_time = new_st_time
    ev.end_time = new_en_time
    if payload.color is not None:
        ev.color = payload.color.strip()
    if payload.priority is not None:
        ev.priority = payload.priority
    if payload.status is not None:
        ev.status = payload.status
        ev.completed_at = datetime.now(UTC) if payload.status == "Completed" else None
    if payload.location is not None:
        ev.location = payload.location.strip()
    if payload.category_name is not None:
        ev.category_name = payload.category_name.strip()
    ev.linked_task_id = next_task_id
    ev.linked_project_id = next_proj_id
    ev.linked_transaction_id = next_tx_id
    if payload.recurrence_type is not None:
        ev.recurrence_type = payload.recurrence_type
    if payload.repeat_interval is not None:
        ev.repeat_interval = payload.repeat_interval
    if payload.repeat_unit is not None:
        ev.repeat_unit = payload.repeat_unit
    if payload.clear_recurrence_end_date or ev.recurrence_type == "None":
        ev.recurrence_end_date = None
    elif payload.recurrence_end_date is not None:
        if payload.recurrence_end_date < ev.start_date:
            raise HTTPException(
                422, "Recurrence end date cannot be earlier than start date."
            )
        ev.recurrence_end_date = payload.recurrence_end_date

    if payload.clear_reminder:
        ev.reminder_minutes_before = None
    elif payload.reminder_minutes_before is not None:
        ev.reminder_minutes_before = payload.reminder_minutes_before

    if payload.notes is not None:
        ev.notes = payload.notes.strip()

    ev.updated_at = datetime.now(UTC)
    sync_event_companion_reminder(db, ev)
    db.commit()
    tasks_map, projects_map, txs_map = _load_event_maps(db, user.id)
    return _serialize_event(ev, tasks_map, projects_map, txs_map)


@router.delete("/events/{event_id}", status_code=204)
def delete_event(event_id: PathId, user: CurrentUser, db: Database):
    ev = db.scalar(
        select(CalendarEvent).where(
            CalendarEvent.id == event_id, CalendarEvent.user_id == user.id
        )
    )
    if ev is None:
        raise HTTPException(404, "Calendar event not found.")
    db.delete(ev)
    db.commit()


@router.get("/reminders", response_model=RemindersOverviewResponse)
def list_reminders(
    user: CurrentUser,
    db: Database,
    search: Annotated[str | None, Query(max_length=200)] = None,
    reminder_type: Annotated[str | None, Query(alias="reminderType")] = None,
    priority: Annotated[str | None, Query()] = None,
    frequency: Annotated[str | None, Query()] = None,
    scheduled_date: Annotated[date | None, Query(alias="scheduledDate")] = None,
    status: Annotated[str | None, Query()] = None,
):
    process_due_reminders_and_notifications(db, user.id)
    all_rows = db.scalars(
        select(ScheduleReminder)
        .where(ScheduleReminder.user_id == user.id)
        .order_by(
            ScheduleReminder.scheduled_date.asc(),
            ScheduleReminder.scheduled_time.asc(),
            ScheduleReminder.id.asc(),
        )
    ).all()

    today = date.today()
    total_cnt = len(all_rows)
    active_cnt = sum(1 for r in all_rows if r.status in {"Active", "Snoozed"})
    today_cnt = sum(
        1
        for r in all_rows
        if r.status in {"Active", "Snoozed"} and r.scheduled_date == today
    )
    upcoming_cnt = sum(
        1
        for r in all_rows
        if r.status in {"Active", "Snoozed"} and r.scheduled_date > today
    )
    comp_cnt = sum(1 for r in all_rows if r.status == "Completed")
    missed_cnt = sum(
        1
        for r in all_rows
        if r.status == "Missed" or (r.status == "Active" and r.scheduled_date < today)
    )

    conds = [ScheduleReminder.user_id == user.id]
    if reminder_type:
        conds.append(ScheduleReminder.reminder_type == reminder_type)
    if priority:
        conds.append(ScheduleReminder.priority == priority)
    if frequency:
        conds.append(ScheduleReminder.frequency == frequency)
    if scheduled_date is not None:
        conds.append(ScheduleReminder.scheduled_date == scheduled_date)
    if status:
        if status == "Missed":
            conds.append(
                (ScheduleReminder.status == "Missed")
                | (
                    (ScheduleReminder.status == "Active")
                    & (ScheduleReminder.scheduled_date < today)
                )
            )
        else:
            conds.append(ScheduleReminder.status == status)
    if search and search.strip():
        q = f"%{search.strip()}%"
        conds.append(
            or_(
                ScheduleReminder.name.ilike(q),
                ScheduleReminder.description.ilike(q),
                ScheduleReminder.reminder_type.ilike(q),
            )
        )

    filtered = db.scalars(
        select(ScheduleReminder)
        .where(*conds)
        .order_by(
            ScheduleReminder.scheduled_date.asc(),
            ScheduleReminder.scheduled_time.asc(),
            ScheduleReminder.id.asc(),
        )
    ).all()
    maps = _load_reminder_maps(db, user.id)

    return {
        "total_reminders": total_cnt,
        "active_reminders": active_cnt,
        "today_reminders": today_cnt,
        "upcoming_reminders": upcoming_cnt,
        "completed_reminders": comp_cnt,
        "missed_reminders": missed_cnt,
        "items": [_serialize_reminder(r, maps) for r in filtered],
    }


def _validate_reminder_linked_record(
    db: Session, user_id: int, rtype: str | None, rid: int | None
) -> None:
    if not rtype or not rid:
        return
    model_map = {
        "task": DashboardTask,
        "project": WorkspaceProject,
        "bill": FinanceBill,
        "transaction": DashboardTransaction,
        "budget": FinanceBudget,
        "event": CalendarEvent,
    }
    model = model_map.get(rtype)
    if model is None:
        raise HTTPException(422, f"Unsupported linked record type '{rtype}'.")
    found = db.scalar(select(model.id).where(model.id == rid, model.user_id == user_id))
    if found is None:
        raise HTTPException(404, f"Linked {rtype} #{rid} not found.")


@router.post("/reminders", response_model=ScheduleReminderResponse, status_code=201)
def create_reminder(payload: ScheduleReminderCreate, user: CurrentUser, db: Database):
    return persist_reminder(payload, user, db)


def persist_reminder(payload, user, db, *, commit=True):
    lock_finance_owner(db, user.id)
    _validate_reminder_linked_record(
        db, user.id, payload.linked_record_type, payload.linked_record_id
    )
    now = datetime.now(UTC)
    next_trig = (
        compute_trigger_utc(
            payload.scheduled_date, payload.scheduled_time, payload.timezone
        )
        if payload.status == "Active"
        else None
    )
    rem = ScheduleReminder(
        user_id=user.id,
        name=payload.name.strip(),
        reminder_type=payload.reminder_type,
        description=payload.description.strip(),
        scheduled_date=payload.scheduled_date,
        scheduled_time=payload.scheduled_time,
        next_trigger_at=next_trig,
        priority=payload.priority,
        linked_record_type=payload.linked_record_type
        if payload.linked_record_id
        else None,
        linked_record_id=payload.linked_record_id
        if payload.linked_record_type
        else None,
        frequency=payload.frequency,
        repeat_interval=payload.repeat_interval,
        repeat_unit=payload.repeat_unit,
        end_date=payload.end_date if payload.frequency != "Once" else None,
        notification_method=payload.notification_method,
        status=payload.status,
        timezone=payload.timezone or "UTC",
        completed_at=now if payload.status == "Completed" else None,
        created_at=now,
        updated_at=now,
    )
    db.add(rem)
    if commit:
        db.commit()
    else:
        db.flush()
    if commit:
        process_due_reminders_and_notifications(db, user.id)
    db.refresh(rem)
    return _serialize_reminder(rem, _load_reminder_maps(db, user.id))


@router.get("/reminders/{reminder_id}", response_model=ScheduleReminderResponse)
def get_reminder(reminder_id: PathId, user: CurrentUser, db: Database):
    rem = db.scalar(
        select(ScheduleReminder).where(
            ScheduleReminder.id == reminder_id,
            ScheduleReminder.user_id == user.id,
        )
    )
    if rem is None:
        raise HTTPException(404, "Reminder not found.")
    return _serialize_reminder(rem, _load_reminder_maps(db, user.id))


@router.patch("/reminders/{reminder_id}", response_model=ScheduleReminderResponse)
def update_reminder(
    reminder_id: PathId,
    payload: ScheduleReminderUpdate,
    user: CurrentUser,
    db: Database,
):
    lock_finance_owner(db, user.id)
    rem = db.scalar(
        select(ScheduleReminder).where(
            ScheduleReminder.id == reminder_id,
            ScheduleReminder.user_id == user.id,
        )
    )
    if rem is None:
        raise HTTPException(404, "Reminder not found.")

    next_rtype = (
        None
        if payload.clear_linked_record
        else (
            payload.linked_record_type
            if payload.linked_record_type is not None
            else rem.linked_record_type
        )
    )
    next_rid = (
        None
        if payload.clear_linked_record
        else (
            payload.linked_record_id
            if payload.linked_record_id is not None
            else rem.linked_record_id
        )
    )
    _validate_reminder_linked_record(db, user.id, next_rtype, next_rid)

    sched_changed = False
    if payload.name is not None:
        rem.name = payload.name.strip()
    if payload.reminder_type is not None:
        rem.reminder_type = payload.reminder_type
    if payload.description is not None:
        rem.description = payload.description.strip()
    if (
        payload.scheduled_date is not None
        and payload.scheduled_date != rem.scheduled_date
    ):
        rem.scheduled_date = payload.scheduled_date
        sched_changed = True
    if (
        payload.scheduled_time is not None
        and payload.scheduled_time != rem.scheduled_time
    ):
        rem.scheduled_time = payload.scheduled_time
        sched_changed = True
    if payload.timezone is not None and payload.timezone != rem.timezone:
        rem.timezone = payload.timezone
        sched_changed = True
    if payload.priority is not None:
        rem.priority = payload.priority
    rem.linked_record_type = next_rtype if next_rid else None
    rem.linked_record_id = next_rid if next_rtype else None
    if payload.frequency is not None:
        rem.frequency = payload.frequency
        sched_changed = True
    if payload.repeat_interval is not None:
        rem.repeat_interval = payload.repeat_interval
    if payload.repeat_unit is not None:
        rem.repeat_unit = payload.repeat_unit
    if payload.clear_end_date or rem.frequency == "Once":
        rem.end_date = None
    elif payload.end_date is not None:
        if payload.end_date < rem.scheduled_date:
            raise HTTPException(422, "End date cannot be earlier than reminder date.")
        rem.end_date = payload.end_date
    if payload.notification_method is not None:
        rem.notification_method = payload.notification_method
    if payload.status is not None:
        rem.status = payload.status
        if payload.status == "Completed":
            rem.completed_at = datetime.now(UTC)
            rem.next_trigger_at = None
            rem.snoozed_until = None
        elif payload.status == "Paused":
            rem.next_trigger_at = None
        elif payload.status == "Active":
            sched_changed = True

    if sched_changed and rem.status in {"Active", "Snoozed", "Missed"}:
        rem.snoozed_until = None
        rem.status = "Active"
        rem.next_trigger_at = compute_trigger_utc(
            rem.scheduled_date, rem.scheduled_time, rem.timezone
        )

    rem.updated_at = datetime.now(UTC)
    db.commit()
    return _serialize_reminder(rem, _load_reminder_maps(db, user.id))


@router.post("/reminders/{reminder_id}/snooze", response_model=ScheduleReminderResponse)
def snooze_reminder_endpoint(
    reminder_id: PathId,
    payload: ReminderSnoozeRequest,
    user: CurrentUser,
    db: Database,
):
    lock_finance_owner(db, user.id)
    rem = db.scalar(
        select(ScheduleReminder).where(
            ScheduleReminder.id == reminder_id,
            ScheduleReminder.user_id == user.id,
        )
    )
    if rem is None:
        raise HTTPException(404, "Reminder not found.")
    snooze_schedule_reminder(
        db, rem, payload.preset, payload.custom_date, payload.custom_time
    )
    # Mark any unread notification for this reminder as read when snoozed
    for notif in db.scalars(
        select(CalendarNotification).where(
            CalendarNotification.user_id == user.id,
            CalendarNotification.reminder_id == rem.id,
            CalendarNotification.is_read.is_(False),
        )
    ).all():
        notif.is_read = True
    db.commit()
    return _serialize_reminder(rem, _load_reminder_maps(db, user.id))


@router.post(
    "/reminders/{reminder_id}/complete", response_model=ScheduleReminderResponse
)
def complete_reminder_endpoint(reminder_id: PathId, user: CurrentUser, db: Database):
    rem = db.scalar(
        select(ScheduleReminder).where(
            ScheduleReminder.id == reminder_id,
            ScheduleReminder.user_id == user.id,
        )
    )
    if rem is None:
        raise HTTPException(404, "Reminder not found.")
    now = datetime.now(UTC)
    rem.status = "Completed"
    rem.next_trigger_at = None
    rem.snoozed_until = None
    rem.completed_at = now
    rem.updated_at = now
    db.commit()
    return _serialize_reminder(rem, _load_reminder_maps(db, user.id))


@router.post("/reminders/{reminder_id}/pause", response_model=ScheduleReminderResponse)
def pause_reminder_endpoint(reminder_id: PathId, user: CurrentUser, db: Database):
    rem = db.scalar(
        select(ScheduleReminder).where(
            ScheduleReminder.id == reminder_id,
            ScheduleReminder.user_id == user.id,
        )
    )
    if rem is None:
        raise HTTPException(404, "Reminder not found.")
    rem.status = "Paused"
    rem.next_trigger_at = None
    rem.snoozed_until = None
    rem.updated_at = datetime.now(UTC)
    db.commit()
    return _serialize_reminder(rem, _load_reminder_maps(db, user.id))


@router.post("/reminders/{reminder_id}/resume", response_model=ScheduleReminderResponse)
def resume_reminder_endpoint(reminder_id: PathId, user: CurrentUser, db: Database):
    rem = db.scalar(
        select(ScheduleReminder).where(
            ScheduleReminder.id == reminder_id,
            ScheduleReminder.user_id == user.id,
        )
    )
    if rem is None:
        raise HTTPException(404, "Reminder not found.")
    rem.status = "Active"
    rem.snoozed_until = None
    rem.next_trigger_at = compute_trigger_utc(
        rem.scheduled_date, rem.scheduled_time, rem.timezone
    )
    rem.updated_at = datetime.now(UTC)
    db.commit()
    return _serialize_reminder(rem, _load_reminder_maps(db, user.id))


@router.delete("/reminders/{reminder_id}", status_code=204)
def delete_reminder_endpoint(reminder_id: PathId, user: CurrentUser, db: Database):
    rem = db.scalar(
        select(ScheduleReminder).where(
            ScheduleReminder.id == reminder_id,
            ScheduleReminder.user_id == user.id,
        )
    )
    if rem is None:
        raise HTTPException(404, "Reminder not found.")
    db.delete(rem)
    db.commit()


@router.get("/notifications", response_model=NotificationListResponse)
def list_notifications(user: CurrentUser, db: Database):
    process_due_reminders_and_notifications(db, user.id)
    rows = db.scalars(
        select(CalendarNotification)
        .where(CalendarNotification.user_id == user.id)
        .order_by(
            CalendarNotification.triggered_at.desc(),
            CalendarNotification.id.desc(),
        )
        .limit(60)
    ).all()
    unread = sum(1 for n in rows if not n.is_read)
    return {
        "unread_count": unread,
        "items": [
            {
                "id": n.id,
                "notification_type": n.notification_type,
                "title": n.title,
                "message": n.message,
                "priority": n.priority,
                "reminder_id": n.reminder_id,
                "target_route": n.target_route,
                "is_read": bool(n.is_read),
                "triggered_at": utc_iso(n.triggered_at) or "",
            }
            for n in rows
        ],
    }


@router.post(
    "/notifications/{notification_id}/read",
    response_model=CalendarNotificationResponse,
)
def mark_notification_read(notification_id: PathId, user: CurrentUser, db: Database):
    n = db.scalar(
        select(CalendarNotification).where(
            CalendarNotification.id == notification_id,
            CalendarNotification.user_id == user.id,
        )
    )
    if n is None:
        raise HTTPException(404, "Notification not found.")
    n.is_read = True
    db.commit()
    return {
        "id": n.id,
        "notification_type": n.notification_type,
        "title": n.title,
        "message": n.message,
        "priority": n.priority,
        "reminder_id": n.reminder_id,
        "target_route": n.target_route,
        "is_read": True,
        "triggered_at": utc_iso(n.triggered_at) or "",
    }


@router.post("/notifications/read-all")
def mark_all_notifications_read(user: CurrentUser, db: Database):
    rows = db.scalars(
        select(CalendarNotification).where(
            CalendarNotification.user_id == user.id,
            CalendarNotification.is_read.is_(False),
        )
    ).all()
    for r in rows:
        r.is_read = True
    db.commit()
    return {"markedCount": len(rows)}


@router.delete("/notifications/{notification_id}", status_code=204)
def delete_notification(notification_id: PathId, user: CurrentUser, db: Database):
    n = db.scalar(
        select(CalendarNotification).where(
            CalendarNotification.id == notification_id,
            CalendarNotification.user_id == user.id,
        )
    )
    if n is None:
        raise HTTPException(404, "Notification not found.")
    db.delete(n)
    db.commit()
