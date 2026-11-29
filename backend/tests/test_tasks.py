from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from test_dashboard import register

from app.db.database import get_db
from app.main import app
from app.models import DashboardTask

BASE = "/api/v1/tasks"
TASK = {
    "title": "Real task",
    "category": "Work",
    "priority": "High",
    "dueDate": "2026-11-22",
}


def test_tasks_auth_and_empty_account(client):
    assert client.get(BASE).status_code == 401
    assert client.post(BASE, json=TASK).status_code == 401
    user = register(client)
    response = client.get(BASE)
    assert response.status_code == 200
    assert response.json() == {"user": user, "tasks": [], "timerId": None}


def test_rich_task_roundtrip_and_dashboard_sync(client):
    register(client)
    payload = {
        **TASK,
        "status": "In Progress",
        "description": "Details",
        "dueTime": "14:30",
        "tags": ["Client"],
        "estimatedMinutes": 90,
        "plannedBudget": 12.35,
        "subtasks": [{"id": "sub-1", "title": "Review", "done": False}],
        "notes": "Note",
        "attachments": ["brief.pdf"],
        "links": ["https://example.com"],
        "reminder": "1 day before",
        "recurrence": "Weekly",
        "milestones": ["Launch"],
    }
    response = client.post(
        BASE, json=payload, headers={"Idempotency-Key": str(uuid4())}
    )
    assert response.status_code == 201, response.text
    task = response.json()
    saved = client.get(BASE).json()["tasks"][0]
    for field, value in payload.items():
        assert saved[field] == value
    assert saved["linkedExpenses"] == 0
    assert saved["bucket"] == "active"
    assert (
        client.patch(BASE + "/" + task["id"], json={"status": "Done"}).status_code
        == 200
    )
    dashboard = client.get("/api/v1/dashboard").json()
    assert dashboard["tasks"][0]["completed"] is True
    client.patch("/api/v1/dashboard/tasks/" + task["id"], json={"completed": False})
    assert client.get(BASE).json()["tasks"][0]["status"] == "To Do"
    assert (
        client.patch(BASE + "/" + task["id"], json={"dueDate": ""}).status_code == 200
    )
    assert client.get("/api/v1/dashboard").status_code == 200


def test_owned_bulk_updates_soft_delete_restore_and_linked_expenses(client):
    register(client)
    first = client.post(BASE, json=TASK).json()
    second = client.post(
        "/api/v1/dashboard/tasks", json={**TASK, "title": "Dashboard task"}
    ).json()
    client.post(
        "/api/v1/dashboard/transactions",
        json={
            "title": "Expense",
            "amount": 12.35,
            "type": "expense",
            "category": "Work",
            "date": "2026-11-22",
            "taskId": first["id"],
        },
    )
    tasks = client.get(BASE).json()["tasks"]
    assert next(t for t in tasks if t["id"] == first["id"])["linkedExpenses"] == 12.35
    response = client.post(
        BASE + "/bulk",
        json={"ids": [first["id"], second["id"]], "changes": {"bucket": "deleted"}},
    )
    assert response.status_code == 200
    assert client.get("/api/v1/dashboard").json()["tasks"] == []
    assert all(t["bucket"] == "deleted" for t in client.get(BASE).json()["tasks"])
    client.patch(BASE + "/" + first["id"], json={"bucket": "active"})
    assert len(client.get("/api/v1/dashboard").json()["tasks"]) == 1
    assert client.get(BASE).json()["tasks"][0]["linkedExpenses"] >= 0
    client.cookies.clear()
    register(client, "other@example.com")
    own = client.post(BASE, json=TASK).json()
    for path, method, payload in [
        ("/" + first["id"], "patch", {"title": "Stolen"}),
        ("/" + first["id"] + "/duplicate", "post", {}),
        ("/" + first["id"] + "/timer", "put", {"running": True}),
        (
            "/bulk",
            "post",
            {"ids": [own["id"], first["id"]], "changes": {"status": "Done"}},
        ),
    ]:
        assert client.request(method, BASE + path, json=payload).status_code == 404
    assert client.get(BASE).json()["tasks"][0]["status"] == "To Do"
    assert (
        client.post(BASE, json={**TASK, "dependencies": [first["id"]]}).status_code
        == 404
    )
    assert client.post(BASE, json={**TASK, "userId": str(uuid4())}).status_code == 422


def test_duplicate_retries_validation_and_dependency_cycles(client):
    register(client)
    task = client.post(BASE, json=TASK).json()
    headers = {"Idempotency-Key": str(uuid4())}
    copy = client.post(BASE + "/" + task["id"] + "/duplicate", headers=headers)
    retry = client.post(BASE + "/" + task["id"] + "/duplicate", headers=headers)
    assert copy.status_code == retry.status_code == 201
    assert copy.json()["id"] == retry.json()["id"]
    assert copy.json()["trackedSeconds"] == copy.json()["linkedExpenses"] == 0
    assert (
        client.patch(
            BASE + "/" + task["id"], json={"dependencies": [copy.json()["id"]]}
        ).status_code
        == 200
    )
    assert (
        client.patch(
            BASE + "/" + copy.json()["id"], json={"dependencies": [task["id"]]}
        ).status_code
        == 422
    )
    for changes in (
        {"plannedBudget": -1},
        {"plannedBudget": 1.001},
        {"links": ["javascript:alert(1)"]},
        {"estimatedMinutes": -1},
        {"status": "Oops"},
        {"title": " "},
        {"linkedExpenses": 999},
    ):
        assert client.patch(BASE + "/" + task["id"], json=changes).status_code == 422


def test_timer_survives_reload_and_stops_on_switch_and_completion(client):
    register(client)
    first = client.post(BASE, json=TASK).json()
    second = client.post(BASE, json={**TASK, "title": "Second"}).json()
    assert (
        client.put(
            BASE + "/" + first["id"] + "/timer", json={"running": True}
        ).status_code
        == 200
    )
    assert client.get(BASE).json()["timerId"] == first["id"]
    with next(app.dependency_overrides[get_db]()) as db:
        record = db.get(DashboardTask, UUID(first["id"]))
        record.timer_started_at = datetime.now(UTC) - timedelta(seconds=65)
        db.commit()
    assert (
        client.put(
            BASE + "/" + second["id"] + "/timer", json={"running": True}
        ).status_code
        == 200
    )
    data = client.get(BASE).json()
    assert data["timerId"] == second["id"]
    assert (
        next(t for t in data["tasks"] if t["id"] == first["id"])["trackedSeconds"] >= 65
    )
    client.patch(BASE + "/" + second["id"], json={"status": "Done"})
    assert client.get(BASE).json()["timerId"] is None
