from datetime import date, timedelta

from sqlalchemy import select

from app.db.database import get_db
from app.main import app
from app.models import CalendarNotification
from app.services.ai_assistant import AssistantReply
from app.services.smart_automation import process_automations


def sign_in(client, email):
    client.cookies.clear()
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Workspace Owner",
                "email": email,
                "password": "SecurePassword123!",
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/v1/auth/login",
            json={
                "email": email,
                "password": "SecurePassword123!",
            },
        ).status_code
        == 200
    )


def test_ai_routes_require_session(client):
    for endpoint in (
        "conversations",
        "scans",
        "automations",
        "insights",
        "savings-goals",
    ):
        assert client.get(f"/api/v1/ai/{endpoint}").status_code == 401


def test_conversations_and_savings_are_private(client):
    sign_in(client, "first@example.com")
    conversation = client.post("/api/v1/ai/conversations", json={"name": "Planning"})
    assert conversation.status_code == 201, conversation.text
    record_id = conversation.json()["id"]
    assert client.get(f"/api/v1/ai/conversations/{record_id}").json()["messages"] == []
    goal = client.post(
        "/api/v1/ai/savings-goals",
        json={
            "name": "Reserve",
            "currency_code": "USD",
            "target": "50",
            "saved": "50",
        },
    )
    assert goal.status_code == 201, goal.text
    sign_in(client, "second@example.com")
    assert client.get(f"/api/v1/ai/conversations/{record_id}").status_code == 404
    assert client.get("/api/v1/ai/savings-goals").json() == []
    assert (
        client.put(
            f"/api/v1/ai/savings-goals/{goal.json()['id']}",
            json={
                "name": "Reserve",
                "currency_code": "USD",
                "target": "50",
                "saved": "50",
            },
        ).status_code
        == 404
    )


def test_assistant_confirmation_creates_one_task(client, monkeypatch):
    sign_in(client, "assistant@example.com")
    monkeypatch.setattr(
        "app.api.ai_workspace.ask_ollama",
        lambda _: AssistantReply.model_validate(
            {
                "reply": "Create a task for Friday?",
                "action": {
                    "kind": "create_task",
                    "fields": {"title": "Plan the week", "priority": "High"},
                },
            }
        ),
    )
    conversation = client.post(
        "/api/v1/ai/conversations", json={"name": "Weekly plan"}
    ).json()
    proposal = client.post(
        f"/api/v1/ai/conversations/{conversation['id']}/messages",
        json={
            "content": "Create a high priority task to plan the week",
        },
    )
    assert proposal.status_code == 201, proposal.text
    assert proposal.json()["status"] == "Pending"
    insights = client.get("/api/v1/ai/insights")
    assert insights.status_code == 200, insights.text
    assert insights.json()["productivity"]["total"] == 0
    confirmation = f"/api/v1/ai/messages/{proposal.json()['id']}/confirm"
    applied = client.post(confirmation, json={"confirm": True})
    assert applied.status_code == 200, applied.text
    assert applied.json()["status"] == "Applied"
    assert client.post(confirmation, json={"confirm": True}).status_code == 409
    assert client.get("/api/v1/ai/insights").json()["productivity"]["total"] == 1


def test_scan_duplicate_and_confirmed_conversion(client, monkeypatch):
    sign_in(client, "scanner@example.com")
    monkeypatch.setattr(
        "app.api.ai_workspace.run_ocr",
        lambda _: (
            f"Local Market\nReceipt\n{date.today().isoformat()}\nBread 2.00\nTotal USD 2.00"
        ),
    )
    files = {"file": ("receipt.png", b"\x89PNG\r\n\x1a\nfixture", "image/png")}
    upload = client.post("/api/v1/ai/scans", files=files)
    assert upload.status_code == 201, upload.text
    data = upload.json()
    assert data["status"] == "Pending Review"
    assert data["data"]["merchant"] == "Local Market"
    assert data["data"]["amount"] == "2.00"
    assert client.post("/api/v1/ai/scans", files=files).status_code == 409
    assert client.get("/api/v1/ai/scans?search=Market").json()["total"] == 1
    endpoint = f"/api/v1/ai/scans/{data['id']}/convert"
    assert client.post(endpoint, json={"confirm": False}).status_code == 409
    converted = client.post(endpoint, json={"confirm": True})
    assert converted.status_code == 200, converted.text
    assert converted.json()["transaction_id"] > 0
    assert client.post(endpoint, json={"confirm": True}).status_code == 409


def test_savings_trigger_records_one_notification(client):
    sign_in(client, "automation@example.com")
    rule = client.post(
        "/api/v1/ai/automations",
        json={
            "name": "Reserve complete",
            "trigger": "savings_goal_reached",
            "action": {"kind": "notify", "fields": {"message": "Goal reached"}},
        },
    )
    assert rule.status_code == 201, rule.text
    goal = client.post(
        "/api/v1/ai/savings-goals",
        json={
            "name": "Reserve",
            "currency_code": "USD",
            "target": "50",
            "saved": "50",
        },
    )
    assert goal.status_code == 201, goal.text
    session = app.dependency_overrides[get_db]()
    try:
        db = next(session)
        process_automations(db)
        process_automations(db)
        assert len(list(db.scalars(select(CalendarNotification)))) == 1
    finally:
        session.close()
    history = client.get("/api/v1/ai/automation-history").json()
    assert history["total"] == 1
    assert history["items"][0]["status"] == "Completed"


def test_recommendations_refresh_and_apply_are_idempotent(client):
    sign_in(client, "insights@example.com")
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    task = client.post(
        "/api/v1/tasks", json={"title": "Past deadline", "dueDate": yesterday}
    )
    assert task.status_code == 201, task.text
    for _ in range(2):
        response = client.post("/api/v1/ai/insights/refresh")
        assert response.status_code == 200, response.text
        assert response.json()["active_recommendations"] == 1
    recommendations = client.get("/api/v1/ai/recommendations?active=true").json()
    assert recommendations["total"] == 1
    endpoint = f"/api/v1/ai/recommendations/{recommendations['items'][0]['id']}"
    assert client.patch(endpoint, json={"operation": "apply"}).status_code == 422
    result = client.patch(endpoint, json={"operation": "apply", "confirm": True})
    assert result.status_code == 200, result.text
    assert result.json()["status"] == "Applied"
    assert client.get("/api/v1/ai/insights").json()["productivity"]["overdue"] == []


def test_task_trigger_schedules_a_linked_event_without_repeating(client):
    sign_in(client, "calendar-automation@example.com")
    rule = client.post(
        "/api/v1/ai/automations",
        json={
            "name": "Schedule urgent work",
            "trigger": "task_created",
            "condition": {"field": "priority", "operator": "equals", "value": "High"},
            "action": {
                "kind": "schedule_trigger_task",
                "fields": {"start_time": "10:00", "end_time": "11:00"},
            },
        },
    )
    assert rule.status_code == 201, rule.text
    task = client.post(
        "/api/v1/tasks", json={"title": "Prepare launch", "priority": "High"}
    )
    assert task.status_code == 201, task.text
    session = app.dependency_overrides[get_db]()
    try:
        db = next(session)
        process_automations(db)
        process_automations(db)
    finally:
        session.close()
    history = client.get("/api/v1/ai/automation-history").json()
    assert history["total"] == 1
    assert history["items"][0]["status"] == "Completed", history
    events = client.get("/api/v1/calendar/events").json()
    assert events[0]["linkedTaskId"] == task.json()["id"]


def test_explicit_transaction_is_a_proposal_and_does_not_call_model(
    client, monkeypatch
):
    sign_in(client, "transaction-assistant@example.com")

    def fail_if_called(_):
        raise AssertionError(
            "An explicit transaction command should be validated locally."
        )

    monkeypatch.setattr("app.api.ai_workspace.ask_ollama", fail_if_called)
    conversation = client.post(
        "/api/v1/ai/conversations", json={"name": "Receipts"}
    ).json()
    proposal = client.post(
        f"/api/v1/ai/conversations/{conversation['id']}/messages",
        json={
            "content": "Add 2,500 USD as a food expense",
        },
    )
    assert proposal.status_code == 201, proposal.text
    assert proposal.json()["status"] == "Pending"
    assert proposal.json()["action"]["fields"]["amount"] == "2500"
    summary = client.get("/api/v1/ai/insights").json()["finance"]["summary"]
    assert summary["totalExpenses"] == 0
