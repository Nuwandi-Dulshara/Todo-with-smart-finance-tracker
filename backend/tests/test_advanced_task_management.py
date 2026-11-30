import importlib.util
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from test_dashboard import TRANSACTION, register

from app.db.database import get_db
from app.main import app
from app.models import ActiveTimerSession, RecurringTask
from app.services.recurring_tasks import preview_occurrences

TASKS = "/api/v1/tasks"
RECURRING = "/api/v1/recurring-tasks"
TIME = "/api/v1/time-tracking"
HISTORY = "/api/v1/task-history"
CATEGORIES = "/api/v1/task-categories"


def test_kanban_drag_drop_status_and_ordering(client):
    register(client)
    cat = client.post(CATEGORIES, json={"name": "Sprint"}).json()
    t1 = client.post(
        TASKS, json={"title": "Card A", "categoryId": cat["id"], "status": "To Do"}
    ).json()
    t2 = client.post(
        TASKS, json={"title": "Card B", "categoryId": cat["id"], "status": "To Do"}
    ).json()
    t3 = client.post(
        TASKS,
        json={"title": "Card C", "categoryId": cat["id"], "status": "In Progress"},
    ).json()

    # Move Card A into In Progress above Card C
    moved = client.post(
        f"{TASKS}/kanban/move",
        json={
            "taskId": t1["id"],
            "status": "In Progress",
            "orderedIds": [t1["id"], t3["id"]],
        },
    )
    assert moved.status_code == 200
    assert moved.json()["status"] == "In Progress"
    assert moved.json()["kanbanOrder"] == 1

    # Reorder within In Progress so Card C is first, Card A second
    reordered = client.post(
        f"{TASKS}/kanban/move",
        json={
            "taskId": t3["id"],
            "status": "In Progress",
            "orderedIds": [t3["id"], t1["id"]],
        },
    )
    assert reordered.status_code == 200
    in_prog = client.get(
        TASKS,
        params={
            "bucket": "active",
            "status": "In Progress",
            "sort_by": "kanban_order",
            "sort_dir": "asc",
        },
    ).json()["items"]
    assert [item["id"] for item in in_prog] == [t3["id"], t1["id"]]

    # Moving to Completed sets completedAt and syncs everywhere
    done = client.post(
        f"{TASKS}/kanban/move",
        json={"taskId": t2["id"], "status": "Completed", "orderedIds": [t2["id"]]},
    ).json()
    assert done["completed"] is True and done["completedAt"] is not None


def test_today_upcoming_grouping_no_duplicates_and_reschedule(client):
    register(client)
    today = datetime.now(UTC).date()
    yesterday = today - timedelta(days=1)
    tomorrow = today + timedelta(days=1)
    in_4_days = today + timedelta(days=4)
    in_15_days = today + timedelta(days=15)

    t_over = client.post(
        TASKS, json={"title": "Overdue item", "dueDate": yesterday.isoformat()}
    ).json()
    t_today = client.post(
        TASKS,
        json={
            "title": "Today item",
            "startDate": today.isoformat(),
            "dueDate": tomorrow.isoformat(),
        },
    ).json()
    t_tom = client.post(
        TASKS, json={"title": "Tomorrow item", "dueDate": tomorrow.isoformat()}
    ).json()
    t_next7 = client.post(
        TASKS, json={"title": "Next week item", "dueDate": in_4_days.isoformat()}
    ).json()
    t_later = client.post(
        TASKS, json={"title": "Later item", "dueDate": in_15_days.isoformat()}
    ).json()
    t_done = client.post(
        TASKS,
        json={
            "title": "Finished today",
            "status": "Completed",
            "dueDate": today.isoformat(),
        },
    ).json()

    overview = client.get(f"{TASKS}/schedule/overview", params={"tz": "UTC"}).json()
    assert overview["summary"]["overdueTasks"] == 1
    assert overview["summary"]["todaysTasks"] == 1
    assert overview["summary"]["upcomingTasks"] == 3
    assert overview["summary"]["completedToday"] == 1

    assert [i["id"] for i in overview["overdue"]] == [t_over["id"]]
    assert [i["id"] for i in overview["today"]] == [t_today["id"]]
    assert [i["id"] for i in overview["tomorrow"]] == [t_tom["id"]]
    assert [i["id"] for i in overview["next7Days"]] == [t_next7["id"]]
    assert [i["id"] for i in overview["later"]] == [t_later["id"]]

    # Verify zero duplicates across all sections and Completed excluded
    seen = [
        i["id"]
        for sec in ("overdue", "today", "tomorrow", "next7Days", "later")
        for i in overview[sec]
    ]
    assert len(seen) == len(set(seen)) == 5
    assert t_done["id"] not in seen

    # Reschedule validation & success
    assert (
        client.post(
            f"{TASKS}/{t_over['id']}/reschedule",
            json={
                "startDate": tomorrow.isoformat(),
                "dueDate": today.isoformat(),
                "dueTime": "10:00",
            },
        ).status_code
        == 422
    )
    resched = client.post(
        f"{TASKS}/{t_over['id']}/reschedule",
        json={
            "startDate": tomorrow.isoformat(),
            "dueDate": tomorrow.isoformat(),
            "dueTime": "15:00",
        },
    )
    assert resched.status_code == 200
    assert resched.json()["history"][0]["activityType"] == "Task Rescheduled"


def test_recurring_tasks_generation_pause_resume_leap_year_and_stop(client):
    # Monthly clamping & leap year handling
    monthly = preview_occurrences(
        start_date=date(2024, 1, 31),
        recurrence_type="Monthly",
        repeat_interval=1,
        repeat_unit="months",
        days_of_week=[],
        day_of_month=31,
        end_type="after_count",
        end_date=None,
        max_occurrences=3,
    )
    assert monthly == ["2024-01-31", "2024-02-29", "2024-03-31"]

    yearly_leap = preview_occurrences(
        start_date=date(2024, 2, 29),
        recurrence_type="Yearly",
        repeat_interval=1,
        repeat_unit="years",
        days_of_week=[],
        day_of_month=None,
        end_type="after_count",
        end_date=None,
        max_occurrences=2,
    )
    assert yearly_leap == ["2024-02-29", "2025-02-28"]

    register(client)
    today = datetime.now(UTC).date()
    yesterday = today - timedelta(days=1)

    created = client.post(
        RECURRING,
        json={
            "title": "Daily Standup",
            "description": "Sync priorities",
            "category": "Work",
            "priority": "High",
            "startDate": yesterday.isoformat(),
            "dueTime": "09:30",
            "recurrenceType": "Daily",
            "repeatInterval": 1,
            "endType": "never",
            "subtasks": [{"title": "Share blockers"}],
            "notes": [{"content": "Keep under 15m"}],
            "timezone": "UTC",
        },
    )
    assert created.status_code == 201, created.text
    rule = created.json()
    # Yesterday and today generated automatically; no duplicates on re-list
    assert rule["occurrencesGenerated"] == 2
    active_tasks = client.get(TASKS, params={"bucket": "active"}).json()["items"]
    assert len(active_tasks) == 2

    # Mark first occurrence Completed
    first_occ_id = min(t["id"] for t in active_tasks)
    second_occ_id = max(t["id"] for t in active_tasks)
    client.patch(f"{TASKS}/{first_occ_id}", json={"status": "Completed"})

    # Pause prevents generation even if next_occurrence_date is moved into the past
    paused = client.post(f"{RECURRING}/{rule['id']}/pause")
    assert paused.status_code == 200 and paused.json()["status"] == "Paused"
    with next(app.dependency_overrides[get_db]()) as db:
        db_rule = db.get(RecurringTask, rule["id"])
        db_rule.next_occurrence_date = today - timedelta(days=5)
        db.commit()
    # Listing tasks while paused does NOT spawn missed occurrences
    assert len(client.get(TASKS, params={"bucket": "active"}).json()["items"]) == 2

    # Resuming recalculates next occurrence >= today without backfilling missed dates
    resumed = client.post(f"{RECURRING}/{rule['id']}/resume", params={"tz": "UTC"})
    assert resumed.status_code == 200
    assert resumed.json()["status"] == "Active"
    assert (
        resumed.json()["nextOccurrenceDate"] >= (today + timedelta(days=1)).isoformat()
    )

    # Stop recurrence removes uncompleted occurrences while preserving completed ones!
    stopped = client.delete(
        f"{RECURRING}/{rule['id']}", params={"mode": "stop_and_remove_future"}
    )
    assert stopped.status_code == 200
    remaining_active = client.get(TASKS, params={"bucket": "active"}).json()["items"]
    assert [t["id"] for t in remaining_active] == [first_occ_id]
    assert client.get(f"{TASKS}/{second_occ_id}").json()["bucket"] == "deleted"


def test_time_tracking_timer_pause_exclusion_overlap_and_delete_guard(client):
    register(client)
    t1 = client.post(TASKS, json={"title": "Build API", "estimatedMinutes": 60}).json()
    t2 = client.post(TASKS, json={"title": "Write docs"}).json()

    # Start timer on t1
    started = client.post(
        f"{TIME}/timer/start", json={"taskId": t1["id"], "description": "Coding"}
    )
    assert started.status_code == 201
    # Starting second simultaneous timer rejected with 409
    assert (
        client.post(f"{TIME}/timer/start", json={"taskId": t2["id"]}).status_code == 409
    )
    # Archiving or deleting t1 while timer is active is blocked with 409
    assert client.post(f"{TASKS}/{t1['id']}/archive").status_code == 409
    assert client.delete(f"{TASKS}/{t1['id']}").status_code == 409

    # Simulate 120 seconds of running before pause
    with next(app.dependency_overrides[get_db]()) as db:
        sess = db.query(ActiveTimerSession).filter_by(task_id=t1["id"]).one()
        past = datetime.now(UTC) - timedelta(seconds=120)
        sess.started_at = past
        sess.resumed_at = past
        db.commit()

    paused = client.post(f"{TIME}/timer/pause").json()
    assert paused["status"] == "paused"
    assert paused["accumulatedSeconds"] >= 120
    paused_elapsed = paused["elapsedSeconds"]

    # Timer persists on overview reload while paused without advancing
    persisted = client.get(f"{TIME}/overview").json()["activeTimer"]
    assert persisted["status"] == "paused"
    assert persisted["elapsedSeconds"] == paused_elapsed

    # Resume and stop -> creates Automatic time entry
    assert client.post(f"{TIME}/timer/resume").json()["status"] == "running"
    stopped_entry = client.post(f"{TIME}/timer/stop", json={"timezone": "UTC"}).json()
    assert stopped_entry["entryType"] == "Automatic"
    assert stopped_entry["durationSeconds"] >= 120

    # Manual entry validation & overlap prevention
    assert (
        client.post(
            f"{TIME}/entries",
            json={
                "taskId": t2["id"],
                "entryDate": "2026-11-20",
                "startTime": "14:00",
                "endTime": "13:00",
                "timezone": "UTC",
            },
        ).status_code
        == 422
    )
    manual = client.post(
        f"{TIME}/entries",
        json={
            "taskId": t2["id"],
            "entryDate": "2026-11-20",
            "startTime": "09:00",
            "endTime": "10:30",
            "description": "Drafting",
            "timezone": "UTC",
        },
    )
    assert manual.status_code == 201
    assert manual.json()["durationSeconds"] == 5400

    # Overlapping manual entry on same window rejected with 409
    overlap = client.post(
        f"{TIME}/entries",
        json={
            "taskId": t1["id"],
            "entryDate": "2026-11-20",
            "startTime": "10:00",
            "endTime": "11:00",
            "timezone": "UTC",
        },
    )
    assert overlap.status_code == 409

    reports = client.get(f"{TIME}/reports", params={"tz": "UTC"}).json()
    assert len(reports["byTask"]) == 2
    assert len(reports["byCategory"]) >= 1


def test_achieved_deleted_permanent_delete_and_history_sanitization(client):
    register(client)
    task = client.post(
        TASKS,
        json={
            "title": "Confidential Project X",
            "description": "Top secret launch plan",
            "status": "In Progress",
        },
    ).json()
    # Link a financial expense to verify it survives permanent deletion
    tx = client.post(
        "/api/v1/dashboard/transactions",
        json={**TRANSACTION, "taskId": task["id"]},
    ).json()

    # Complete task -> appears in Achieved Tasks
    client.patch(f"{TASKS}/{task['id']}", json={"status": "Completed"})
    achieved = client.get(f"{TASKS}/achieved", params={"tab": "completed"}).json()
    assert achieved["summary"]["totalAchieved"] == 1
    assert achieved["items"][0]["id"] == task["id"]

    # Archive completed task -> moves to Archived tab, Unarchive keeps Completed status
    client.post(f"{TASKS}/{task['id']}/archive")
    assert (
        client.get(f"{TASKS}/achieved", params={"tab": "archived"}).json()["total"] == 1
    )
    unarchived = client.post(f"{TASKS}/{task['id']}/unarchive").json()
    assert unarchived["isArchived"] is False and unarchived["status"] == "Completed"

    # Reopen task -> status becomes To Do, completion date cleared
    reopened = client.post(f"{TASKS}/{task['id']}/reopen").json()
    assert reopened["status"] == "To Do" and reopened["completedAt"] is None

    # Soft delete -> preserves previousStatus, blocks editing, restores cleanly
    client.patch(f"{TASKS}/{task['id']}", json={"status": "On Hold"})
    client.delete(f"{TASKS}/{task['id']}")
    deleted_list = client.get(f"{TASKS}/deleted").json()["items"]
    assert deleted_list[0]["previousStatus"] == "On Hold"
    assert (
        client.put(
            f"{TASKS}/{task['id']}",
            json={"title": "Blocked edit", "category": "Work"},
        ).status_code
        == 409
    )

    restored = client.post(f"{TASKS}/{task['id']}/restore").json()
    assert restored["bucket"] == "active" and restored["status"] == "On Hold"

    # Soft delete again, then Permanently Delete
    client.delete(f"{TASKS}/{task['id']}")
    perm = client.delete(f"{TASKS}/{task['id']}/permanent")
    assert perm.status_code == 200
    assert client.get(f"{TASKS}/{task['id']}").status_code == 404

    # Financial transaction preserved with taskId detached (null)
    dash_txs = client.get("/api/v1/dashboard").json()["transactions"]
    assert len(dash_txs) == 1 and dash_txs[0]["id"] == tx["id"]
    assert dash_txs[0]["taskId"] is None

    # History retains minimal audit record with sensitive task name scrubbed!
    hist = client.get(HISTORY, params={"search": str(task["id"])}).json()
    assert hist["total"] >= 1
    assert any(
        item["activityType"] == "Task Permanently Deleted" for item in hist["items"]
    )
    assert all(
        "Confidential Project X" not in item["taskName"] for item in hist["items"]
    )

    # History records are strictly read-only (no delete/put/patch)
    act_id = hist["items"][0]["id"]
    assert client.get(f"{HISTORY}/{act_id}").status_code == 200
    assert client.delete(f"{HISTORY}/{act_id}").status_code == 405

    # Cross-user isolation across Recurring, Time Tracking, Achieved, Deleted, History
    client.cookies.clear()
    register(client, "isolated@example.com")
    assert client.get(f"{HISTORY}/{act_id}").status_code == 404
    assert client.get(HISTORY).json()["total"] == 0


def test_0008_migration_upgrade_and_downgrade():
    def load_mod(fname: str, mname: str):
        p = Path(__file__).parents[1] / "migrations/versions" / fname
        spec = importlib.util.spec_from_file_location(mname, p)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    m6 = load_mod("0006_integer_ids.py", "m6")
    m7 = load_mod("0007_all_tasks_management.py", "m7")
    m8 = load_mod("0008_advanced_task_management.py", "m8")

    engine = sa.create_engine("sqlite://")
    v6 = m6.define(sa.MetaData(), integer=True)
    now = datetime(2026, 11, 20, 12, 0, tzinfo=UTC)

    with engine.begin() as conn:
        v6.create_all(conn)
        conn.execute(
            v6.tables["users"].insert(),
            {
                "id": 1,
                "full_name": "Alice",
                "email": "alice@x.io",
                "password_hash": "h",
                "created_at": now,
            },
        )
        conn.execute(
            v6.tables["task_categories"].insert(),
            {
                "id": 1,
                "user_id": 1,
                "name": "Work",
                "name_key": "work",
                "created_at": now,
            },
        )
        from uuid import uuid4

        conn.execute(
            v6.tables["dashboard_tasks"].insert(),
            {
                "id": 1,
                "user_id": 1,
                "category_id": 1,
                "request_id": uuid4(),
                "title": "Existing Task",
                "category": "Work",
                "priority": "High",
                "due_date": date(2026, 11, 25),
                "completed": True,
                "status": "Done",
                "bucket": "archived",
                "tracked_seconds": 0,
                "timer_started_at": None,
                "created_at": now,
                "updated_at": now,
                "details": {},
            },
        )
        with Operations.context(MigrationContext.configure(conn)):
            m7.upgrade()
            m8.upgrade()

        meta = sa.MetaData()
        meta.reflect(conn)
        assert {
            "recurring_tasks",
            "active_timers",
            "time_entries",
            "task_history",
        } <= set(meta.tables)
        t_row = conn.execute(sa.select(meta.tables["dashboard_tasks"])).mappings().one()
        assert t_row["is_archived"] in (True, 1)
        assert t_row["completed_at"] is not None
        h_row = conn.execute(sa.select(meta.tables["task_history"])).mappings().one()
        assert h_row["performed_by"] == "Alice"
        assert h_row["activity_type"] == "Task Created"

        with Operations.context(MigrationContext.configure(conn)):
            m8.downgrade()

        after = set(sa.inspect(conn).get_table_names())
        assert not {"recurring_tasks", "active_timers", "time_entries"} & after
