def test_task_finance_routes_require_authentication(client):
    for route in ("tasks", "transactions", "budgets", "projects"):
        assert client.get(f"/api/v1/task-finance/{route}").status_code == 401


def test_partial_allocations_reject_overflow_and_preserve_transaction(client):
    account = {"email": "allocated@example.com", "password": "TemporaryPassword123!"}
    assert (
        client.post(
            "/api/v1/auth/register", json={"full_name": "Allocation Test", **account}
        ).status_code
        == 201
    )
    assert client.post("/api/v1/auth/login", json=account).status_code == 200
    first = client.post("/api/v1/tasks", json={"title": "First task"}).json()["id"]
    second = client.post("/api/v1/tasks", json={"title": "Second task"}).json()["id"]
    transaction = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Supplies",
            "date": "2026-12-01",
            "amount": "100",
            "type": "expense",
        },
    ).json()["id"]
    route = "/api/v1/task-finance/allocations"

    def allocate(task, amount):
        return client.post(
            route,
            json={"task_id": task, "transaction_id": transaction, "amount": amount},
        )

    first_link = allocate(first, "60")
    assert first_link.status_code == 201, first_link.text
    assert allocate(second, "41").status_code == 409
    assert allocate(second, "40").status_code == 201
    assert allocate(first, "1").status_code == 409
    assert client.delete(f"{route}/{first_link.json()['id']}").status_code == 200
    assert client.get(f"/api/v1/finance/transactions/{transaction}").status_code == 200


def log_in(client, email):
    account = {"email": email, "password": "TemporaryPassword123!"}
    client.cookies.clear()
    assert (
        client.post(
            "/api/v1/auth/register", json={"full_name": "Task Finance Test", **account}
        ).status_code
        == 201
    )
    assert client.post("/api/v1/auth/login", json=account).status_code == 200


def test_task_budget_and_project_rollup_count_one_expense(client):
    log_in(client, "rollup@example.com")
    first = client.post(
        "/api/v1/tasks", json={"title": "First", "estimatedMinutes": 180}
    ).json()["id"]
    second = client.post("/api/v1/tasks", json={"title": "Second"}).json()["id"]
    finance = "/api/v1/task-finance"
    allocated = client.post(
        f"{finance}/linked-transactions",
        json={
            "task_id": first,
            "transaction": {
                "title": "Labour invoice",
                "date": "2026-12-01",
                "amount": "100",
                "type": "expense",
            },
        },
    )
    assert allocated.status_code == 201, allocated.text
    link = allocated.json()
    assert (
        client.put(
            f"{finance}/allocations/{link['id']}", json={"amount": "60"}
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"{finance}/allocations",
            json={
                "task_id": second,
                "transaction_id": link["transaction_id"],
                "amount": "40",
            },
        ).status_code
        == 201
    )
    assert (
        client.patch(
            f"/api/v1/finance/transactions/{link['transaction_id']}",
            json={"amount": "99"},
        ).status_code
        == 409
    )
    budget = {
        "task_id": first,
        "name": "First budget",
        "amount": "40",
        "currency_code": "USD",
        "track_time": True,
        "hourly_rate": "20",
        "start_date": "2026-12-01",
        "end_date": "2026-12-31",
    }
    assert client.post(f"{finance}/budgets", json=budget).status_code == 201
    assert client.post(f"{finance}/budgets", json=budget).status_code == 409
    cost = client.post(
        f"{finance}/costs",
        json={
            "task_id": first,
            "name": "Invoice details",
            "category": "Labour",
            "cost_type": "Labour",
            "currency_code": "USD",
            "estimated": "50",
            "actual": "0",
            "cost_date": "2026-12-01",
            "allocation_id": link["id"],
        },
    )
    assert cost.status_code == 201, cost.text
    detail = client.get(f"{finance}/tasks/{first}").json()
    assert float(detail["expense"]) == float(detail["actual"]) == 60
    assert float(detail["remaining"]) == -20
    assert float(detail["estimated_labour"]) == 60
    assert detail["budget_status"] == "Over Budget"
    assert client.get(f"{finance}/tasks/{first}/history").json()["total"] >= 4
    project = client.post(
        f"{finance}/projects",
        json={
            "project": {"name": "Deliverables"},
            "finance": {"task_ids": [first, first, second], "currency_code": "USD"},
        },
    )
    assert project.status_code == 201, project.text
    project_id = project.json()["project_id"]
    result = client.get(f"{finance}/projects/{project_id}")
    assert result.status_code == 200, result.text
    totals = result.json()["totals"]
    assert float(totals["expense"]) == float(totals["actual"]) == 100
    for format, signature in (
        ("csv", b"\xef\xbb\xbf"),
        ("pdf", b"%PDF"),
        ("xlsx", b"PK"),
    ):
        report = client.get(f"{finance}/projects/{project_id}/report?format={format}")
        assert report.status_code == 200, report.text
        assert report.content.startswith(signature)
    assert client.delete(f"{finance}/projects/{project_id}").status_code == 200
    assert client.get(f"/api/v1/tasks/{first}").status_code == 200


def test_legacy_task_link_can_be_split_and_ownership_is_enforced(client):
    log_in(client, "legacy-finance@example.com")
    task_id = client.post("/api/v1/tasks", json={"title": "Legacy"}).json()["id"]
    transaction = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Legacy expense",
            "date": "2026-12-01",
            "amount": "80",
            "type": "expense",
            "taskId": task_id,
        },
    ).json()["id"]
    base = "/api/v1/task-finance"
    assert float(client.get(f"{base}/tasks/{task_id}").json()["expense"]) == 80
    update = client.put(f"{base}/legacy-links/{transaction}", json={"amount": "30"})
    assert update.status_code == 200, update.text
    assert float(client.get(f"{base}/tasks/{task_id}").json()["expense"]) == 30
    log_in(client, "outside-finance@example.com")
    assert client.get(f"{base}/tasks/{task_id}").status_code == 404
    assert client.delete(f"{base}/allocations/{update.json()['id']}").status_code == 404
    assert (
        client.get(f"{base}/transactions/{transaction}/allocations").status_code == 404
    )


def test_cross_currency_split_reconciles_and_time_cost_updates(client):
    log_in(client, "currency-and-time@example.com")
    finance = "/api/v1/task-finance"
    response = client.post(
        "/api/v1/finance/currencies",
        json={
            "code": "EUR",
            "name": "Euro",
            "symbol": "EUR",
            "exchangeRate": 1.25,
            "decimalPrecision": 2,
        },
    )
    assert response.status_code == 201, response.text
    first = client.post("/api/v1/tasks", json={"title": "Measure time"}).json()["id"]
    second = client.post("/api/v1/tasks", json={"title": "Second allocation"}).json()[
        "id"
    ]
    tx = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Small split",
            "date": "2026-12-01",
            "amount": "0.02",
            "type": "expense",
            "currencyCode": "EUR",
        },
    )
    assert tx.status_code == 201, tx.text
    for task_id in (first, second):
        assert (
            client.post(
                f"{finance}/allocations",
                json={
                    "task_id": task_id,
                    "transaction_id": tx.json()["id"],
                    "amount": "0.01",
                },
            ).status_code
            == 201
        )
    from decimal import Decimal

    values = [
        Decimal(str(client.get(f"{finance}/tasks/{task_id}").json()["expense"]))
        for task_id in (first, second)
    ]
    assert sum(values) == Decimal("0.03")
    budget = client.post(
        f"{finance}/budgets",
        json={
            "task_id": first,
            "name": "Time",
            "amount": "0",
            "currency_code": "USD",
            "track_time": True,
            "hourly_rate": "20",
        },
    )
    assert budget.status_code == 201, budget.text
    entry = client.post(
        "/api/v1/time-tracking/entries",
        json={
            "taskId": first,
            "entryDate": "2026-12-01",
            "startTime": "10:00",
            "endTime": "11:30",
        },
    )
    assert entry.status_code == 201, entry.text
    summary = client.get(f"{finance}/tasks/{first}").json()
    assert summary["tracked_seconds"] == 5400
    assert float(summary["labour"]) == 30
    assert summary["utilisation"] is None
    assert summary["budget_status"] == "Over Budget"


def test_task_budget_worker_emits_one_alert_per_status(client):
    from sqlalchemy import select

    from app.db.database import get_db
    from app.main import app
    from app.models import CalendarNotification
    from app.services.task_finance import budget_alerts

    log_in(client, "budget-alert@example.com")
    task_id = client.post("/api/v1/tasks", json={"title": "Over budget"}).json()["id"]
    assert (
        client.post(
            "/api/v1/task-finance/budgets",
            json={
                "task_id": task_id,
                "name": "Limited",
                "amount": "10",
                "currency_code": "USD",
                "notify": True,
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/v1/task-finance/linked-transactions",
            json={
                "task_id": task_id,
                "transaction": {
                    "title": "Material",
                    "date": "2026-12-01",
                    "amount": "12",
                    "type": "expense",
                },
            },
        ).status_code
        == 201
    )
    session = app.dependency_overrides[get_db]()
    try:
        db = next(session)
        budget_alerts(db)
        budget_alerts(db)
        alerts = list(
            db.scalars(
                select(CalendarNotification).where(
                    CalendarNotification.notification_type == "Task Budget"
                )
            )
        )
        assert len(alerts) == 1
        assert alerts[0].title == "Over Budget: Over budget"
    finally:
        session.close()
