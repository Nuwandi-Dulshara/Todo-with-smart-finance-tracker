from uuid import uuid4

import pytest

BASE = "/api/v1/personal-finance"


def sign_in(client, email):
    client.cookies.clear()
    credentials = {"email": email, "password": "TemporaryPassword123!"}
    assert (
        client.post(
            "/api/v1/auth/register", json={"full_name": "Finance Tester", **credentials}
        ).status_code
        == 201
    )
    assert client.post("/api/v1/auth/login", json=credentials).status_code == 200
    assert client.get(f"{BASE}/currencies").json() == ["USD"]


def movement(amount, **fields):
    return {
        "request_key": str(uuid4()),
        "amount": amount,
        "date": "2026-12-09",
        **fields,
    }


def create(client, kind, **fields):
    response = client.post(
        f"{BASE}/{kind}", json={"name": "Test", "currency": "USD", **fields}
    )
    assert response.status_code == 201, response.text
    return f"{BASE}/{kind}/{response.json()['id']}"


def test_savings_history_milestones_replay_and_owner_isolation(client):
    assert client.get(f"{BASE}/savings").status_code == 401
    sign_in(client, "saver@example.com")
    path = create(
        client, "savings", category="Travel", target="10", target_date="2027-12-09"
    )
    payload = movement("10")
    first = client.post(f"{path}/contributions", json=payload)
    assert first.status_code == 200, first.text
    assert first.json()["status"] == "Completed"
    assert client.post(f"{path}/contributions", json=payload).json()["current"] == 1000
    assert client.post(f"{path}/withdrawals", json=movement("11")).status_code == 422
    withdrawal = client.post(f"{path}/withdrawals", json=movement("3")).json()
    assert withdrawal["status"] == "Active"
    assert withdrawal["remaining"] == 300
    notifications = client.get("/api/v1/calendar/notifications").json()
    assert len(notifications["items"]) == 4
    assert (
        client.delete(
            f"/api/v1/calendar/notifications/{notifications['items'][0]['id']}"
        ).status_code
        == 204
    )
    assert client.post(f"{path}/contributions", json=movement("3")).status_code == 200
    assert len(client.get("/api/v1/calendar/notifications").json()["items"]) == 3
    assert client.patch(path, json={"status": "Deleted"}).json()["status"] == "Deleted"
    assert client.patch(path, json={"status": "Active"}).json()["status"] == "Completed"
    sign_in(client, "other@example.com")
    assert client.get(f"{BASE}/savings").json() == []
    assert client.patch(path, json={"name": "Changed"}).status_code == 404


@pytest.mark.parametrize(
    ("kind", "value", "expected"),
    [("none", "0", 0), ("fixed", "15", 1500), ("simple", "10", 1000)],
)
def test_loan_interest_and_repayment_bounds(client, kind, value, expected):
    sign_in(client, "loan@example.com")
    path = create(
        client,
        "loans",
        direction="Borrowing",
        principal="100",
        start_date="2026-01-01",
        due_date="2027-01-01",
        interest_type=kind,
        interest_value=value,
    )
    payment = client.post(f"{path}/repayments", json=movement("25"))
    assert payment.status_code == 200, payment.text
    data = payment.json()
    assert data["interest"] == expected
    assert data["outstanding"] == 7500 + expected
    assert data["history"][0]["interest"] == expected
    assert client.post(f"{path}/repayments", json=movement("100")).status_code == 422
    full = client.post(f"{path}/repayments", json=movement(str(75 + expected // 100)))
    assert full.json()["status"] == "Settled"


@pytest.mark.parametrize(
    ("method", "participants", "expected"),
    [
        ("equal", {"A": "1", "B": "1", "C": "1"}, {"A": 334, "B": 334, "C": 333}),
        ("exact", {"A": "5", "B": "3", "C": "2.01"}, {"A": 500, "B": 300, "C": 201}),
        (
            "percentage",
            {"A": "50", "B": "30", "C": "20"},
            {"A": 501, "B": 300, "C": 200},
        ),
        ("shares", {"A": "2", "B": "1", "C": "1"}, {"A": 501, "B": 250, "C": 250}),
    ],
)
def test_group_splits_and_reverse_settlement(client, method, participants, expected):
    sign_in(client, "group@example.com")
    path = create(client, "groups", category="Travel", members=["A", "B", "C"])
    payload = movement(
        "10.01",
        title="Dinner",
        method=method,
        participants=participants,
        payers={"A": "8.01", "B": "2"},
    )
    assert client.post(f"{path}/preview", json=payload).json()["shares"] == expected
    expense = client.post(f"{path}/expenses", json=payload)
    assert expense.status_code == 200, expense.text
    balances = expense.json()["balances"]
    assert sum(balances.values()) == 0
    assert client.post(f"{path}/expenses", json=payload).json()["balances"] == balances
    assert (
        client.post(
            f"{path}/settlements", json=movement("10", sender="C", recipient="A")
        ).status_code
        == 422
    )
    settlement = client.post(
        f"{path}/settlements", json=movement("1", sender="C", recipient="A")
    ).json()
    assert settlement["balances"]["C"] == balances["C"] + 100
    entry = settlement["history"][-1]["id"]
    reversed_payment = client.post(
        f"{path}/settlements/{entry}/reverse", json={"request_key": str(uuid4())}
    )
    assert reversed_payment.json()["balances"] == balances
    assert (
        client.post(
            f"{path}/settlements/{entry}/reverse", json={"request_key": str(uuid4())}
        ).status_code
        == 422
    )


def test_registered_viewer_can_read_but_cannot_write(client):
    sign_in(client, "owner@example.com")
    path = create(client, "groups", category="Travel", members=["Owner", "Friend"])
    sign_in(client, "friend@example.com")
    assert client.get(f"{BASE}/groups").json() == []
    owner = {"email": "owner@example.com", "password": "TemporaryPassword123!"}
    assert client.post("/api/v1/auth/login", json=owner).status_code == 200
    invite = client.post(
        f"{path}/invitations",
        json={
            "email": "friend@example.com",
            "role": "Viewer",
            "member_name": "Friend",
        },
    )
    assert invite.status_code == 201, invite.text
    response = {"token": invite.json()["token"]}
    assert (
        client.post(f"{BASE}/groups/invitations/respond", json=response).status_code
        == 404
    )
    assert (
        client.post(
            "/api/v1/auth/login",
            json={
                "email": "friend@example.com",
                "password": "TemporaryPassword123!",
            },
        ).status_code
        == 200
    )
    assert (
        client.post(f"{BASE}/groups/invitations/respond", json=response).status_code
        == 200
    )
    assert client.get(f"{BASE}/groups").json()[0]["role"] == "Viewer"
    expense = movement(
        "10",
        title="Dinner",
        method="equal",
        participants={"Owner": "1"},
        payers={"Owner": "10"},
    )
    assert client.post(f"{path}/expenses", json=expense).status_code == 403
    assert client.patch(path, json={"status": "Archived"}).status_code == 403


def test_virtual_reservations_and_linked_transfer(client):
    sign_in(client, "accounts@example.com")
    account_api = "/api/v1/finance/accounts"
    source = client.post(
        account_api,
        json={
            "name": "Checking",
            "currency_code": "USD",
            "opening_balance": "100",
        },
    ).json()["id"]
    destination = client.post(
        account_api,
        json={
            "name": "Savings",
            "currency_code": "USD",
            "opening_balance": "0",
        },
    ).json()["id"]
    goal = {
        "category": "Travel",
        "target": "100",
        "target_date": "2027-12-09",
        "account_id": source,
    }
    virtual = create(client, "savings", **goal)
    transfer = create(client, "savings", **goal, destination_account_id=destination)
    assert (
        client.post(f"{virtual}/contributions", json=movement("60")).status_code == 200
    )
    assert (
        client.post(f"{transfer}/contributions", json=movement("41")).status_code == 422
    )
    deposit = client.post(f"{transfer}/contributions", json=movement("40"))
    assert deposit.status_code == 200, deposit.text
    balances = {
        row["id"]: row["currentBalance"] for row in client.get(account_api).json()
    }
    assert balances[source] == 60
    assert balances[destination] == 40
    assert (
        client.post(f"{transfer}/withdrawals", json=movement("10")).status_code == 200
    )
    balances = {
        row["id"]: row["currentBalance"] for row in client.get(account_api).json()
    }
    assert balances[destination] == 30


def test_savings_calculator_and_installment_totals(client):
    sign_in(client, "calculator@example.com")
    response = client.post(
        f"{BASE}/savings/calculator",
        json={
            "currency": "USD",
            "target": "100",
            "current": "25",
            "target_date": "2099-01-01",
            "monthly_contribution": "30",
        },
    )
    assert response.json()["estimated_months"] == 3
    assert response.json()["remaining"] == 7500
    path = create(
        client,
        "loans",
        direction="Lending",
        principal="100.01",
        start_date="2026-01-01",
        due_date="2027-01-01",
        installments=3,
        installment_days=30,
    )
    result = client.post(f"{path}/repayments", json=movement("34")).json()
    schedule = result["installment_schedule"]
    assert sum(item["total"] for item in schedule) == 10001
    assert schedule[0]["status"] == "Paid"
    assert sum(item["paid"] for item in schedule) == 3400


def test_loan_cashflow_posts_principal_and_interest_separately(client):
    sign_in(client, "cashflow@example.com")
    account_api = "/api/v1/finance/accounts"
    account = client.post(
        account_api,
        json={
            "name": "Checking",
            "currency_code": "USD",
            "opening_balance": "100",
        },
    ).json()["id"]
    path = create(
        client,
        "loans",
        direction="Borrowing",
        principal="50",
        account_id=account,
        start_date="2026-01-01",
        due_date="2027-01-01",
        interest_type="fixed",
        interest_value="5",
    )
    payment = client.post(f"{path}/repayments", json=movement("55"))
    assert payment.status_code == 200, payment.text
    balances = {
        row["id"]: row["currentBalance"] for row in client.get(account_api).json()
    }
    assert balances[account] == 95


def test_scheduled_contribution_and_expense_only_post_once(client):
    from datetime import date

    from app.api.shared_finance import process_personal_finance_schedules
    from app.db.database import get_db
    from app.main import app

    sign_in(client, "schedule@example.com")
    savings = create(
        client, "savings", category="Travel", target="100", target_date="2027-12-09"
    )
    group = create(client, "groups", category="Travel", members=["A", "B"])
    expense = client.post(
        f"{group}/expenses",
        json=movement(
            "10",
            title="Dinner",
            method="equal",
            participants={"A": "1", "B": "1"},
            payers={"A": "10"},
        ),
    ).json()["history"][0]["id"]
    rules = {"frequency": "Monthly", "next_date": "2026-12-31"}
    assert (
        client.put(f"{savings}/schedule", json={**rules, "amount": "5"}).status_code
        == 200
    )
    assert (
        client.put(
            f"{group}/schedule", json={**rules, "expense_id": expense}
        ).status_code
        == 200
    )
    dependency = app.dependency_overrides[get_db]()
    try:
        db = next(dependency)
        process_personal_finance_schedules(db, date(2026, 12, 31))
        process_personal_finance_schedules(db, date(2026, 12, 31))
    finally:
        dependency.close()
    assert client.get(f"{BASE}/savings").json()[0]["current"] == 500
    assert len(client.get(f"{BASE}/groups").json()[0]["history"]) == 2


def test_initial_savings_idempotency(client):
    sign_in(client, "initial@example.com")
    payload = {
        "name": "Emergency Fund",
        "currency": "USD",
        "category": "Emergency Fund",
        "target": "100",
        "target_date": "2027-12-09",
        "initial_savings": "20",
        "request_key": str(uuid4()),
    }
    first = client.post(f"{BASE}/savings", json=payload)
    assert first.status_code == 201, first.text
    assert first.json()["current"] == 2000
    second = client.post(f"{BASE}/savings", json=payload)
    assert second.json() == first.json()
    assert (
        client.post(
            f"{BASE}/savings", json={**payload, "initial_savings": "30"}
        ).status_code
        == 409
    )


def test_group_owner_account_payments_and_reversal(client):
    sign_in(client, "groupcash@example.com")
    account_api = "/api/v1/finance/accounts"
    account = client.post(
        account_api,
        json={
            "name": "Checking",
            "currency_code": "USD",
            "opening_balance": "100",
        },
    ).json()["id"]
    path = create(
        client,
        "groups",
        category="Travel",
        members=["Me", "Friend"],
        owner_member_name="Me",
    )

    def balance():
        return client.get(f"{account_api}/{account}").json()["currentBalance"]

    expense = client.post(
        f"{path}/expenses",
        json=movement(
            "20",
            title="Dinner",
            method="equal",
            participants={"Me": "1", "Friend": "1"},
            payers={"Me": "20"},
            account_id=account,
        ),
    )
    assert expense.status_code == 200, expense.text
    assert balance() == 80
    assert "account_id" not in expense.json()["history"][0]["request"]
    settlement = client.post(
        f"{path}/settlements",
        json=movement(
            "10",
            sender="Friend",
            recipient="Me",
            account_id=account,
        ),
    )
    assert settlement.status_code == 200, settlement.text
    assert balance() == 90
    entry = settlement.json()["history"][-1]["id"]
    reversal = client.post(
        f"{path}/settlements/{entry}/reverse", json={"request_key": str(uuid4())}
    )
    assert reversal.status_code == 200, reversal.text
    assert balance() == 80


def test_private_contact_link_and_summary(client):
    sign_in(client, "contacts@example.com")
    contact = client.post(
        f"{BASE}/contacts", json={"name": "Alex", "relationship": "Friend"}
    )
    assert contact.status_code == 201, contact.text
    contact_id = contact.json()["id"]
    loan = create(
        client,
        "loans",
        direction="Lending",
        principal="100",
        contact_id=contact_id,
        start_date="2026-01-01",
        due_date="2027-01-01",
    )
    group = create(
        client,
        "groups",
        category="Trip",
        members=["Me", "Alex"],
        contact_ids=[contact_id],
    )
    details = client.get(f"{BASE}/contacts/{contact_id}").json()
    assert loan.endswith("/" + str(details["loans"][0]["id"]))
    assert group.endswith("/" + str(details["groups"][0]["id"]))
    overview = client.get(f"{BASE}/overview").json()
    assert {row["kind"] for row in overview} == {"loans", "groups"}
    assert client.get(f"{BASE}/loans/report.csv").status_code == 200
    sign_in(client, "not-contact-owner@example.com")
    assert client.get(f"{BASE}/contacts/{contact_id}").status_code == 404


def test_financial_ai_grounded_responses_use_currency_minor_units():
    from app.services.ai_assistant import grounded_answer

    context = {
        "personal_finance": [
            {
                "kind": "savings",
                "currency": "USD",
                "precision": 2,
                "month_activity": 301,
            },
            {
                "kind": "savings",
                "currency": "JPY",
                "precision": 0,
                "month_activity": 100,
            },
        ]
    }
    answer = grounded_answer("How much have I saved this month?", context)
    assert "USD 3.01" in answer
    assert "JPY 100" in answer


def test_repayment_portions_and_receipt_ownership(client):
    sign_in(client, "repayment@example.com")
    path = create(
        client,
        "loans",
        direction="Lending",
        principal="100",
        start_date="2026-01-01",
        due_date="2027-01-01",
        interest_type="fixed",
        interest_value="10",
    )
    assert (
        client.post(
            f"{path}/repayments",
            json=movement(
                "25",
                principal_portion="15",
                interest_portion="5",
            ),
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"{path}/repayments", json=movement("25", attachment_id=999)
        ).status_code
        == 404
    )
    response = client.post(
        f"{path}/repayments",
        json=movement(
            "25",
            principal_portion="22",
            interest_portion="3",
            reference="Example",
        ),
    )
    assert response.status_code == 200, response.text
    entry = response.json()["history"][0]
    assert (entry["principal"], entry["interest"], entry["reference"]) == (
        2200,
        300,
        "Example",
    )
