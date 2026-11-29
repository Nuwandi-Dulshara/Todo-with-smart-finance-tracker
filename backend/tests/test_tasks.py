from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from test_dashboard import register

from app.db.database import get_db
from app.main import app
from app.models import DashboardTask, TaskHistoryEntry, TaskNote, TaskSubtask

BASE = "/api/v1/tasks"
CATEGORIES = "/api/v1/task-categories"
TASK = {
    "title": "Real task",
    "category": "Work",
    "priority": "High",
    "startDate": "2026-11-20",
    "dueDate": "2026-11-22",
}


def test_tasks_auth_and_empty_account(client):
    assert client.get(BASE).status_code == 401
    assert client.post(BASE, json=TASK).status_code == 401
    user = register(client)
    response = client.get(BASE, params={"bucket": "active"})
    assert response.status_code == 200
    body = response.json()
    assert body["user"] == user
    assert body["items"] == []
    assert body["total"] == 0
    assert body["timerId"] is None


def test_crud_relational_subtasks_notes_history_and_dashboard_sync(client):
    register(client)
    category = client.post(CATEGORIES, json={"name": "Engineering"}).json()
    payload = {
        "title": "Launch All Tasks",
        "description": "Complete full relational implementation",
        "categoryId": category["id"],
        "priority": "Urgent",
        "status": "In Progress",
        "startDate": "2026-11-20",
        "dueDate": "2026-11-25",
        "dueTime": "14:30",
        "subtasks": [
            {"title": "Database migration", "completed": True},
            {"title": "Frontend pages", "completed": False},
        ],
        "notes": [
            {"content": "Verify category FK"},
            {"content": "Verify history entries"},
        ],
    }
    created_resp = client.post(
        BASE, json=payload, headers={"Idempotency-Key": str(uuid4())}
    )
    assert created_resp.status_code == 201, created_resp.text
    created = created_resp.json()
    assert created["categoryId"] == category["id"]
    assert created["category"] == "Engineering"
    assert created["priority"] == "Urgent"
    assert created["status"] == "In Progress"
    assert created["startDate"] == "2026-11-20"
    assert created["dueDate"] == "2026-11-25"
    assert created["dueTime"] == "14:30"
    assert len(created["subtasks"]) == 2
    assert len(created["notes"]) == 2
    assert created["history"][0]["action"] == "created"

    # Detail read returns full relational record
    detail = client.get(f"{BASE}/{created['id']}").json()
    assert detail["id"] == created["id"]
    assert [s["title"] for s in detail["subtasks"]] == [
        "Database migration",
        "Frontend pages",
    ]
    assert [n["content"] for n in detail["notes"]] == [
        "Verify category FK",
        "Verify history entries",
    ]

    # Direct subtask toggle on View page
    second_sub_id = detail["subtasks"][1]["id"]
    toggled = client.patch(
        f"{BASE}/{created['id']}/subtasks/{second_sub_id}",
        json={"completed": True},
    )
    assert toggled.status_code == 200
    assert all(s["completed"] for s in toggled.json()["subtasks"])
    assert toggled.json()["history"][0]["action"] == "subtask_updated"

    # Full PUT update: edit first subtask, remove second, add third; edit/add notes
    first_sub_id = detail["subtasks"][0]["id"]
    first_note_id = detail["notes"][0]["id"]
    updated_resp = client.put(
        f"{BASE}/{created['id']}",
        json={
            "title": "Launch All Tasks v2",
            "description": "Updated description",
            "categoryId": category["id"],
            "priority": "Medium",
            "status": "On Hold",
            "startDate": "2026-11-21",
            "dueDate": "2026-11-28",
            "dueTime": "09:15",
            "subtasks": [
                {"id": first_sub_id, "title": "DB migration done", "completed": True},
                {"title": "Run final checks", "completed": False},
            ],
            "notes": [
                {"id": first_note_id, "content": "Edited first note"},
                {"content": "Brand new note"},
            ],
        },
    )
    assert updated_resp.status_code == 200, updated_resp.text
    updated = updated_resp.json()
    assert updated["title"] == "Launch All Tasks v2"
    assert updated["status"] == "On Hold"
    assert [s["title"] for s in updated["subtasks"]] == [
        "DB migration done",
        "Run final checks",
    ]
    assert updated["subtasks"][0]["id"] == first_sub_id
    assert [n["content"] for n in updated["notes"]] == [
        "Edited first note",
        "Brand new note",
    ]
    assert updated["notes"][0]["id"] == first_note_id
    assert any(h["action"] == "status_changed" for h in updated["history"])

    # Verify DB rows were actually removed, not orphaned
    with next(app.dependency_overrides[get_db]()) as db:
        assert db.query(TaskSubtask).filter_by(task_id=created["id"]).count() == 2
        assert db.query(TaskNote).filter_by(task_id=created["id"]).count() == 2

    # Status Completed syncs with Dashboard completed flag
    assert (
        client.patch(
            f"{BASE}/{created['id']}", json={"status": "Completed"}
        ).status_code
        == 200
    )
    dashboard = client.get("/api/v1/dashboard").json()
    assert dashboard["tasks"][0]["completed"] is True
    assert dashboard["tasks"][0]["priority"] == "Medium"

    client.patch(f"/api/v1/dashboard/tasks/{created['id']}", json={"completed": False})
    assert client.get(f"{BASE}/{created['id']}").json()["status"] == "To Do"


def test_filtering_sorting_pagination_archive_and_soft_delete(client):
    register(client)
    work = client.post(CATEGORIES, json={"name": "Work"}).json()
    personal = client.post(CATEGORIES, json={"name": "Personal"}).json()

    t1 = client.post(
        BASE,
        json={
            "title": "Alpha report",
            "description": "Quarterly numbers",
            "categoryId": work["id"],
            "priority": "Low",
            "status": "To Do",
            "startDate": "2026-11-01",
            "dueDate": "2026-11-05",
        },
    ).json()
    t2 = client.post(
        BASE,
        json={
            "title": "Beta deployment",
            "description": "Production rollout",
            "categoryId": work["id"],
            "priority": "Urgent",
            "status": "In Progress",
            "startDate": "2026-11-10",
            "dueDate": "2026-11-15",
        },
    ).json()
    t3 = client.post(
        BASE,
        json={
            "title": "Gamma groceries",
            "description": "Buy fruit and milk",
            "categoryId": personal["id"],
            "priority": "Medium",
            "status": "Cancelled",
            "startDate": "2026-11-20",
            "dueDate": "2026-11-22",
        },
    ).json()

    # Search by title or description
    assert (
        client.get(BASE, params={"bucket": "active", "search": "rollout"}).json()[
            "total"
        ]
        == 1
    )
    assert (
        client.get(BASE, params={"bucket": "active", "search": "ALPHA"}).json()["total"]
        == 1
    )

    # Filter by category, priority, status, date range
    assert (
        client.get(
            BASE, params={"bucket": "active", "category_id": personal["id"]}
        ).json()["total"]
        == 1
    )
    assert (
        client.get(BASE, params={"bucket": "active", "priority": "Urgent"}).json()[
            "items"
        ][0]["id"]
        == t2["id"]
    )
    assert (
        client.get(BASE, params={"bucket": "active", "status": "Cancelled"}).json()[
            "items"
        ][0]["id"]
        == t3["id"]
    )
    date_filtered = client.get(
        BASE,
        params={
            "bucket": "active",
            "date_from": "2026-11-08",
            "date_to": "2026-11-16",
        },
    ).json()
    assert [item["id"] for item in date_filtered["items"]] == [t2["id"]]

    # Sorting by priority desc -> Urgent, Medium, Low
    by_priority = client.get(
        BASE,
        params={"bucket": "active", "sort_by": "priority", "sort_dir": "desc"},
    ).json()["items"]
    assert [item["priority"] for item in by_priority] == ["Urgent", "Medium", "Low"]

    # Pagination
    paged = client.get(
        BASE,
        params={
            "bucket": "active",
            "sort_by": "id",
            "sort_dir": "asc",
            "page": 2,
            "page_size": 1,
        },
    ).json()
    assert paged["total"] == 3 and paged["page"] == 2 and paged["pageSize"] == 1
    assert paged["items"][0]["id"] == t2["id"]

    # Archive removes from active My Tasks, keeps archived metadata & history
    archived = client.post(f"{BASE}/{t1['id']}/archive")
    assert archived.status_code == 200
    assert archived.json()["bucket"] == "archived"
    assert archived.json()["archivedAt"] is not None
    assert archived.json()["history"][0]["action"] == "archived"

    # Soft delete removes from active My Tasks, keeps record in deleted bucket
    deleted = client.delete(f"{BASE}/{t3['id']}")
    assert deleted.status_code == 200
    active_ids = [
        item["id"]
        for item in client.get(BASE, params={"bucket": "active"}).json()["items"]
    ]
    assert active_ids == [t2["id"]]
    assert (
        client.get(BASE, params={"bucket": "archived"}).json()["items"][0]["id"]
        == t1["id"]
    )
    deleted_item = client.get(BASE, params={"bucket": "deleted"}).json()["items"][0]
    assert deleted_item["id"] == t3["id"]
    assert deleted_item["deletedAt"] is not None
    with next(app.dependency_overrides[get_db]()) as db:
        actions = [
            row.action
            for row in db.query(TaskHistoryEntry).filter_by(task_id=t3["id"]).all()
        ]
        assert "deleted" in actions


@pytest.mark.parametrize(
    "payload",
    [
        {"title": ""},
        {"title": "   "},
        {"title": "x" * 121},
        {"title": "Valid", "priority": "Invalid"},
        {"title": "Valid", "status": "Done"},
        {"title": "Valid", "startDate": "2026-11-25", "dueDate": "2026-11-20"},
        {"title": "Valid", "dueTime": "25:00"},
        {"title": "Valid", "subtasks": [{"title": "  "}]},
        {"title": "Valid", "notes": [{"content": "  "}]},
        {"title": "Valid", "userId": 1},
    ],
)
def test_task_validation_rules(client, payload):
    register(client)
    assert client.post(BASE, json=payload).status_code == 422


def test_patch_date_order_and_foreign_category_isolation(client):
    register(client)
    own_cat = client.post(CATEGORIES, json={"name": "Mine"}).json()
    task = client.post(
        BASE,
        json={
            "title": "Schedule check",
            "categoryId": own_cat["id"],
            "startDate": "2026-11-20",
            "dueDate": "2026-11-25",
        },
    ).json()
    # Partial patch making due_date < existing start_date must fail
    assert (
        client.patch(f"{BASE}/{task['id']}", json={"dueDate": "2026-11-10"}).status_code
        == 422
    )
    assert (
        client.get(
            BASE, params={"date_from": "2026-11-25", "date_to": "2026-11-20"}
        ).status_code
        == 422
    )

    # Another user cannot use own_cat or mutate task
    client.cookies.clear()
    register(client, "second@example.com")
    assert (
        client.post(
            BASE, json={"title": "Steal cat", "categoryId": own_cat["id"]}
        ).status_code
        == 404
    )


def test_duplicate_and_timer_behavior(client):
    register(client)
    source = client.post(
        BASE,
        json={
            **TASK,
            "status": "Completed",
            "description": "Copy me",
            "subtasks": [{"title": "Step 1", "completed": True}],
            "notes": [{"content": "Keep note"}],
        },
    ).json()
    headers = {"Idempotency-Key": str(uuid4())}
    copy = client.post(f"{BASE}/{source['id']}/duplicate", headers=headers)
    retry = client.post(f"{BASE}/{source['id']}/duplicate", headers=headers)
    assert copy.status_code == retry.status_code == 201
    dup = copy.json()
    assert dup["id"] == retry.json()["id"] != source["id"]
    assert dup["title"] == "Real task (Copy)"
    assert dup["status"] == "To Do"
    assert dup["subtasks"][0]["completed"] is False
    assert dup["notes"][0]["content"] == "Keep note"

    # Timer starts on active unfinished task, stops when Completed
    assert (
        client.put(f"{BASE}/{dup['id']}/timer", json={"running": True}).status_code
        == 200
    )
    with next(app.dependency_overrides[get_db]()) as db:
        record = db.get(DashboardTask, dup["id"])
        record.timer_started_at = datetime.now(UTC) - timedelta(seconds=30)
        db.commit()
    client.patch(f"{BASE}/{dup['id']}", json={"status": "Completed"})
    refreshed = client.get(f"{BASE}/{dup['id']}").json()
    assert refreshed["trackedSeconds"] >= 30
    assert client.get(BASE).json()["timerId"] is None
