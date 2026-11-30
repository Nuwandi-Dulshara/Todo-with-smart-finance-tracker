from datetime import UTC, date, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import select

from app.models import ActiveTimerSession, DashboardTask, TimeEntry
from app.services.tasks import (
    actor_name,
    owned_task,
    recompute_task_tracked_seconds,
    record_history,
    resolve_tz,
    utc,
)


def session_elapsed_seconds(
    session: ActiveTimerSession, now: datetime | None = None
) -> int:
    ref = now or datetime.now(UTC)
    running_extra = (
        max(0, int((ref - utc(session.resumed_at)).total_seconds()))
        if session.status == "running" and session.resumed_at is not None
        else 0
    )
    return session.accumulated_seconds + running_extra


def serialize_active_timer(db, session: ActiveTimerSession | None) -> dict | None:
    if session is None:
        return None
    task = db.get(DashboardTask, session.task_id)
    if task is None or task.user_id != session.user_id or task.bucket == "deleted":
        return None
    now = datetime.now(UTC)
    return {
        "id": session.id,
        "task_id": task.id,
        "task_name": task.title,
        "category": task.category,
        "status": session.status,
        "started_at": utc(session.started_at).isoformat(),
        "resumed_at": utc(session.resumed_at).isoformat()
        if session.resumed_at
        else None,
        "accumulated_seconds": session.accumulated_seconds,
        "elapsed_seconds": session_elapsed_seconds(session, now),
        "description": session.description or "",
    }


def serialize_time_entry(entry: TimeEntry, task: DashboardTask | None = None) -> dict:
    resolved = task or entry.task
    return {
        "id": entry.id,
        "task_id": entry.task_id,
        "task_name": resolved.title if resolved else f"Task #{entry.task_id}",
        "category": resolved.category if resolved else "",
        "entry_date": entry.entry_date.isoformat(),
        "start_time": utc(entry.start_time).isoformat(),
        "end_time": utc(entry.end_time).isoformat(),
        "duration_seconds": entry.duration_seconds,
        "entry_type": entry.entry_type,
        "description": entry.description or "",
        "created_at": utc(entry.created_at).isoformat(),
        "updated_at": utc(entry.updated_at).isoformat(),
    }


def ensure_no_overlap(
    db,
    user_id: int,
    start_time: datetime,
    end_time: datetime,
    exclude_entry_id: int | None = None,
) -> None:
    s_utc = utc(start_time)
    e_utc = utc(end_time)
    if e_utc <= s_utc:
        raise HTTPException(422, "End time must be after start time.")
    conditions = [
        TimeEntry.user_id == user_id,
        TimeEntry.start_time < e_utc,
        TimeEntry.end_time > s_utc,
    ]
    if exclude_entry_id is not None:
        conditions.append(TimeEntry.id != exclude_entry_id)
    conflict = db.scalar(select(TimeEntry.id).where(*conditions).limit(1))
    if conflict is not None:
        raise HTTPException(
            409,
            f"This time entry overlaps with existing time entry #{conflict}.",
        )


def start_user_timer(db, user_id: int, task_id: int, description: str = "") -> dict:
    existing = db.scalar(
        select(ActiveTimerSession).where(ActiveTimerSession.user_id == user_id)
    )
    if existing is not None:
        raise HTTPException(
            409,
            "You already have an active timer session. Stop it before starting a new timer.",
        )
    task = owned_task(db, user_id, task_id)
    if (
        task.bucket != "active"
        or task.is_archived
        or task.status in {"Completed", "Cancelled"}
    ):
        raise HTTPException(
            422,
            "Timers can only be started on active, incomplete tasks.",
        )

    now = datetime.now(UTC)
    session = ActiveTimerSession(
        user_id=user_id,
        task_id=task.id,
        status="running",
        started_at=now,
        resumed_at=now,
        accumulated_seconds=0,
        description=description.strip()[:500],
        updated_at=now,
    )
    db.add(session)
    performer = actor_name(db, user_id)
    record_history(
        db,
        task,
        "timer_started",
        "Timer started.",
        {"task_id": task.id},
        now,
        activity_type="Timer Started",
        new_value="Running",
        performed_by=performer,
    )
    db.commit()
    db.refresh(session)
    return serialize_active_timer(db, session)


def pause_user_timer(db, user_id: int) -> dict:
    session = db.scalar(
        select(ActiveTimerSession).where(ActiveTimerSession.user_id == user_id)
    )
    if session is None:
        raise HTTPException(404, "No active timer session found.")
    if session.status == "paused":
        return serialize_active_timer(db, session)

    now = datetime.now(UTC)
    session.accumulated_seconds = session_elapsed_seconds(session, now)
    session.resumed_at = None
    session.status = "paused"
    session.updated_at = now

    task = owned_task(db, user_id, session.task_id)
    performer = actor_name(db, user_id)
    record_history(
        db,
        task,
        "timer_paused",
        "Timer paused.",
        {"elapsed_seconds": session.accumulated_seconds},
        now,
        activity_type="Timer Paused",
        previous_value="Running",
        new_value="Paused",
        performed_by=performer,
    )
    db.commit()
    db.refresh(session)
    return serialize_active_timer(db, session)


def resume_user_timer(db, user_id: int) -> dict:
    session = db.scalar(
        select(ActiveTimerSession).where(ActiveTimerSession.user_id == user_id)
    )
    if session is None:
        raise HTTPException(404, "No active timer session found.")
    if session.status == "running":
        return serialize_active_timer(db, session)

    task = owned_task(db, user_id, session.task_id)
    if (
        task.bucket != "active"
        or task.is_archived
        or task.status in {"Completed", "Cancelled"}
    ):
        raise HTTPException(
            422, "Cannot resume timer for an inactive or completed task."
        )

    now = datetime.now(UTC)
    session.resumed_at = now
    session.status = "running"
    session.updated_at = now

    performer = actor_name(db, user_id)
    record_history(
        db,
        task,
        "timer_resumed",
        "Timer resumed.",
        {"accumulated_seconds": session.accumulated_seconds},
        now,
        activity_type="Timer Resumed",
        previous_value="Paused",
        new_value="Running",
        performed_by=performer,
    )
    db.commit()
    db.refresh(session)
    return serialize_active_timer(db, session)


def stop_user_timer(
    db, user_id: int, description: str | None = None, tz_name: str = "UTC"
) -> dict:
    session = db.scalar(
        select(ActiveTimerSession).where(ActiveTimerSession.user_id == user_id)
    )
    if session is None:
        raise HTTPException(404, "No active timer session found.")

    now = datetime.now(UTC)
    duration = max(1, session_elapsed_seconds(session, now))
    task = owned_task(db, user_id, session.task_id)
    tz = resolve_tz(tz_name)
    started_utc = utc(session.started_at)
    # Effective end_time reflects active tracked window (started_at + duration) if paused earlier,
    # or actual stop timestamp when >= started_at + 1s.
    end_utc = max(now, started_utc + timedelta(seconds=1))
    desc = (
        description.strip()[:1000]
        if description is not None
        else (session.description or "")
    )

    entry = TimeEntry(
        task_id=task.id,
        user_id=user_id,
        entry_date=started_utc.astimezone(tz).date(),
        start_time=started_utc,
        end_time=end_utc,
        duration_seconds=duration,
        entry_type="Automatic",
        description=desc,
        created_at=now,
        updated_at=now,
    )
    db.add(entry)
    db.delete(session)
    db.flush()
    recompute_task_tracked_seconds(db, task)

    performer = actor_name(db, user_id)
    mins = round(duration / 60, 1)
    record_history(
        db,
        task,
        "timer_stopped",
        f"Timer stopped ({duration}s recorded).",
        {"time_entry_id": entry.id, "duration_seconds": duration},
        now,
        activity_type="Timer Stopped",
        previous_value="Running",
        new_value=f"{mins} min",
        performed_by=performer,
    )
    db.commit()
    db.refresh(entry)
    return serialize_time_entry(entry, task)


def compute_time_summaries(db, user_id: int, tz_name: str = "UTC") -> dict:
    tz = resolve_tz(tz_name)
    now_local = datetime.now(tz)
    today = now_local.date()
    week_start = today - timedelta(days=today.weekday())
    month_start = today.replace(day=1)

    rows = db.scalars(select(TimeEntry).where(TimeEntry.user_id == user_id)).all()
    today_sec = 0
    week_sec = 0
    month_sec = 0
    total_sec = 0
    for row in rows:
        d = row.entry_date
        dur = row.duration_seconds
        total_sec += dur
        if d == today:
            today_sec += dur
        if d >= week_start:
            week_sec += dur
        if d >= month_start:
            month_sec += dur

    active = db.scalar(
        select(ActiveTimerSession).where(ActiveTimerSession.user_id == user_id)
    )
    if active is not None:
        extra = session_elapsed_seconds(active)
        active_day = utc(active.started_at).astimezone(tz).date()
        total_sec += extra
        if active_day == today:
            today_sec += extra
        if active_day >= week_start:
            week_sec += extra
        if active_day >= month_start:
            month_sec += extra

    return {
        "today_seconds": today_sec,
        "week_seconds": week_sec,
        "month_seconds": month_sec,
        "total_seconds": total_sec,
    }


def build_time_reports(db, user_id: int, tz_name: str = "UTC") -> dict:
    tz = resolve_tz(tz_name)
    today = datetime.now(tz).date()

    entries = db.scalars(
        select(TimeEntry)
        .where(TimeEntry.user_id == user_id)
        .order_by(TimeEntry.entry_date.asc())
    ).all()
    tasks = {
        t.id: t
        for t in db.scalars(
            select(DashboardTask).where(DashboardTask.user_id == user_id)
        ).all()
    }

    # Daily (last 14 days)
    daily_map: dict[date, int] = {
        today - timedelta(days=offset): 0 for offset in range(13, -1, -1)
    }
    # Weekly (last 8 ISO weeks)
    weekly_map: dict[date, int] = {}
    for w in range(7, -1, -1):
        wk_monday = (today - timedelta(days=today.weekday())) - timedelta(weeks=w)
        weekly_map[wk_monday] = 0
    # Monthly (last 6 months)
    monthly_map: dict[str, int] = {}
    cur_y, cur_m = today.year, today.month
    for offset in range(5, -1, -1):
        idx = (cur_y * 12 + (cur_m - 1)) - offset
        y, m = idx // 12, (idx % 12) + 1
        monthly_map[f"{y:04d}-{m:02d}"] = 0

    by_task_sec: dict[int, int] = {}
    by_cat_sec: dict[str, int] = {}

    for entry in entries:
        d = entry.entry_date
        dur = entry.duration_seconds
        if d in daily_map:
            daily_map[d] += dur
        wk_mon = d - timedelta(days=d.weekday())
        if wk_mon in weekly_map:
            weekly_map[wk_mon] += dur
        ym = f"{d.year:04d}-{d.month:02d}"
        if ym in monthly_map:
            monthly_map[ym] += dur

        by_task_sec[entry.task_id] = by_task_sec.get(entry.task_id, 0) + dur
        t = tasks.get(entry.task_id)
        cat_label = t.category if t else "Uncategorized"
        by_cat_sec[cat_label] = by_cat_sec.get(cat_label, 0) + dur

    by_task = []
    for tid, actual_sec in sorted(
        by_task_sec.items(), key=lambda kv: kv[1], reverse=True
    ):
        t = tasks.get(tid)
        est_mins = int((t.details or {}).get("estimated_minutes", 0)) if t else 0
        by_task.append(
            {
                "task_id": tid,
                "task_name": t.title if t else f"Task #{tid}",
                "category": t.category if t else "Uncategorized",
                "actual_seconds": actual_sec,
                "estimated_seconds": est_mins * 60,
            }
        )

    by_category = [
        {"category": cat, "seconds": secs}
        for cat, secs in sorted(by_cat_sec.items(), key=lambda kv: kv[1], reverse=True)
    ]

    return {
        "daily": [
            {"date": d.isoformat(), "seconds": secs} for d, secs in daily_map.items()
        ],
        "weekly": [
            {"week_start": d.isoformat(), "seconds": secs}
            for d, secs in weekly_map.items()
        ],
        "monthly": [{"month": ym, "seconds": secs} for ym, secs in monthly_map.items()],
        "by_task": by_task,
        "by_category": by_category,
    }


def owned_time_entry(db, user_id: int, entry_id: int) -> TimeEntry:
    entry = db.scalar(
        select(TimeEntry).where(
            TimeEntry.user_id == user_id,
            TimeEntry.id == entry_id,
        )
    )
    if entry is None:
        raise HTTPException(404, "Time entry not found.")
    return entry
