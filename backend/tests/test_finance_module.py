import importlib.util
import io
import zipfile
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import sqlalchemy as sa
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext


def register_user(client, email="finance@example.com", name="Finance Owner"):
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": name,
            "email": email,
            "password": "SecurePass!1",
        },
    )
    assert resp.status_code == 201
    return resp.json()


def test_currencies_categories_accounts_transfers_and_exact_balances(
    client, monkeypatch
):
    register_user(client)

    # Bootstrap initializes USD, starter categories, Cash Wallet, and Cash payment method
    boot = client.get("/api/v1/finance/bootstrap")
    assert boot.status_code == 200
    bdata = boot.json()
    assert bdata["defaultCurrency"]["code"] == "USD"
    assert bdata["defaultCurrency"]["isDefault"] is True
    assert len(bdata["categories"]) >= 10
    assert len(bdata["accounts"]) == 1

    # Add EUR currency (1 EUR = 1.10 USD)
    eur_resp = client.post(
        "/api/v1/finance/currencies",
        json={
            "code": "eur",
            "name": "Euro",
            "symbol": "€",
            "exchangeRate": 1.10,
            "decimalPrecision": 2,
        },
    )
    assert eur_resp.status_code == 201
    eur = eur_resp.json()
    assert eur["code"] == "EUR"
    assert eur["exchangeRate"] == 1.1

    # Currency converter widget check
    conv = client.post(
        "/api/v1/finance/currencies/convert",
        json={"fromCurrency": "EUR", "toCurrency": "USD", "amount": 100},
    )
    assert conv.status_code == 200
    assert conv.json()["convertedAmount"] == 110.0

    # Simulate external exchange rate API outage -> preserves last valid rate (1.10)
    import httpx

    def broken_get(*_args, **_kwargs):
        raise httpx.ConnectError("Provider unreachable")

    monkeypatch.setattr(httpx.Client, "get", broken_get)
    fail_sync = client.post("/api/v1/finance/currencies/sync-rates")
    assert fail_sync.status_code == 502
    assert (
        client.get(f"/api/v1/finance/currencies/{eur['id']}").json()["exchangeRate"]
        == 1.1
    )

    # Create Checking (USD, opening 1000) and Euro Vault (EUR, opening 200)
    checking = client.post(
        "/api/v1/finance/accounts",
        json={
            "name": "Main Checking",
            "accountType": "Bank Account",
            "currencyCode": "USD",
            "openingBalance": 1000.00,
            "institution": "First National",
        },
    ).json()
    euro_acc = client.post(
        "/api/v1/finance/accounts",
        json={
            "name": "Euro Vault",
            "accountType": "Savings Account",
            "currencyCode": "EUR",
            "openingBalance": 200.00,
        },
    ).json()

    # Create cross-currency transfer: 110 USD -> 100 EUR with 5 USD fee
    tr_resp = client.post(
        "/api/v1/finance/transfers",
        json={
            "fromAccountId": checking["id"],
            "toAccountId": euro_acc["id"],
            "amount": 110.00,
            "feeAmount": 5.00,
            "transferDate": date.today().isoformat(),
            "description": "Move savings to EUR",
        },
    )
    assert tr_resp.status_code == 201
    tr = tr_resp.json()
    assert tr["convertedAmount"] == 100.00
    assert tr["feeAmount"] == 5.00

    # Verify exact account balances:
    # Checking: 1000 - 110 - 5 = 885.00 USD
    # Euro Vault: 200 + 100 = 300.00 EUR (330.00 USD converted)
    assert (
        client.get(f"/api/v1/finance/accounts/{checking['id']}").json()[
            "currentBalance"
        ]
        == 885.00
    )
    eur_after = client.get(f"/api/v1/finance/accounts/{euro_acc['id']}").json()
    assert eur_after["currentBalance"] == 300.00
    assert eur_after["convertedBalance"] == 330.00

    # Verify internal transfer legs do NOT inflate income, only the 5.00 fee counts as expense!
    tx_list = client.get("/api/v1/finance/transactions").json()
    assert tx_list["summary"]["totalIncome"] == 0.0
    assert tx_list["summary"]["totalExpenses"] == 5.00

    # Soft-deleting the transfer reverses BOTH account legs atomically
    assert client.delete(f"/api/v1/finance/transfers/{tr['id']}").status_code == 204
    assert (
        client.get(f"/api/v1/finance/accounts/{checking['id']}").json()[
            "currentBalance"
        ]
        == 1000.00
    )
    assert (
        client.get(f"/api/v1/finance/accounts/{euro_acc['id']}").json()[
            "currentBalance"
        ]
        == 200.00
    )

    # Restoring one deleted leg restores the entire transfer atomically
    assert (
        client.post(
            f"/api/v1/finance/transactions/{tr['outflowTxId']}/restore"
        ).status_code
        == 200
    )
    assert (
        client.get(f"/api/v1/finance/accounts/{checking['id']}").json()[
            "currentBalance"
        ]
        == 885.00
    )
    assert (
        client.get(f"/api/v1/finance/accounts/{euro_acc['id']}").json()[
            "currentBalance"
        ]
        == 300.00
    )

    # Balance adjustment creates reconciliation transaction cleanly
    adj = client.post(
        f"/api/v1/finance/accounts/{checking['id']}/adjust-balance",
        json={"targetBalance": 950.00, "reason": "Bank interest credit"},
    )
    assert adj.status_code == 200
    assert adj.json()["currentBalance"] == 950.00


def test_transactions_status_attachments_task_sync_archive_delete_and_audit(client):
    register_user(client)
    boot = client.get("/api/v1/finance/bootstrap").json()
    acc_id = boot["accounts"][0]["id"]
    exp_cat = next(c for c in boot["categories"] if c["transactionType"] == "expense")
    inc_cat = next(c for c in boot["categories"] if c["transactionType"] == "income")

    # Create a Task to verify linkedExpenses synchronization
    task = client.post(
        "/api/v1/tasks",
        json={
            "title": "Server Upgrade",
            "category": "Work",
            "priority": "High",
            "status": "In Progress",
        },
    ).json()

    # Upload a receipt attachment
    att_resp = client.post(
        "/api/v1/finance/attachments",
        files={"file": ("invoice.pdf", b"%PDF-1.4 sample invoice", "application/pdf")},
    )
    assert att_resp.status_code == 201
    att_id = att_resp.json()["id"]
    dl = client.get(f"/api/v1/finance/attachments/{att_id}/download")
    assert dl.status_code == 200
    assert dl.content.startswith(b"%PDF-1.4")

    # Income cannot link to task (422)
    bad_inc = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Client Retainer",
            "type": "income",
            "categoryId": inc_cat["id"],
            "accountId": acc_id,
            "amount": 2000.00,
            "date": date.today().isoformat(),
            "taskId": task["id"],
        },
    )
    assert bad_inc.status_code == 422

    # Valid Completed Income (+2000)
    inc = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Client Retainer",
            "type": "income",
            "categoryId": inc_cat["id"],
            "accountId": acc_id,
            "amount": 2000.00,
            "date": date.today().isoformat(),
            "party": "Acme Corp",
        },
    ).json()
    assert inc["id"] >= 1
    assert (
        client.get(f"/api/v1/finance/accounts/{acc_id}").json()["currentBalance"]
        == 2000.0
    )

    # Pending Expense linked to task -> does NOT deduct account balance or task linkedExpenses yet!
    exp = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Cloud Hosting",
            "type": "expense",
            "categoryId": exp_cat["id"],
            "accountId": acc_id,
            "amount": 150.25,
            "date": date.today().isoformat(),
            "status": "Pending",
            "attachmentId": att_id,
            "taskId": task["id"],
            "notes": "Confidential vendor token XYZ",
        },
    ).json()
    assert (
        client.get(f"/api/v1/finance/accounts/{acc_id}").json()["currentBalance"]
        == 2000.0
    )
    assert client.get(f"/api/v1/tasks/{task['id']}").json()["linkedExpenses"] == 0.0

    # Cannot archive a Pending transaction (422)
    assert (
        client.post(f"/api/v1/finance/transactions/{exp['id']}/archive").status_code
        == 422
    )

    # Mark Expense Completed -> deducts balance (1849.75) and updates task linkedExpenses (150.25)!
    patched = client.patch(
        f"/api/v1/finance/transactions/{exp['id']}/status",
        json={"status": "Completed"},
    )
    assert patched.status_code == 200
    assert (
        client.get(f"/api/v1/finance/accounts/{acc_id}").json()["currentBalance"]
        == 1849.75
    )
    assert client.get(f"/api/v1/tasks/{task['id']}").json()["linkedExpenses"] == 150.25

    # Archive Completed Expense -> moves to archived bucket while keeping financial totals intact!
    arch = client.post(f"/api/v1/finance/transactions/{exp['id']}/archive")
    assert arch.status_code == 200
    assert arch.json()["bucket"] == "archived"
    assert (
        client.get(f"/api/v1/finance/accounts/{acc_id}").json()["currentBalance"]
        == 1849.75
    )
    archived_list = client.get("/api/v1/finance/transactions?bucket=archived").json()
    assert archived_list["total"] == 1

    # Soft-delete Archived Expense -> reverses balance (2000.0) & task linkedExpenses (0.0)
    sdel = client.delete(f"/api/v1/finance/transactions/{exp['id']}")
    assert sdel.status_code == 200
    assert sdel.json()["bucket"] == "deleted"
    assert (
        client.get(f"/api/v1/finance/accounts/{acc_id}").json()["currentBalance"]
        == 2000.0
    )
    assert client.get(f"/api/v1/tasks/{task['id']}").json()["linkedExpenses"] == 0.0

    # Restore -> goes back to Archived bucket and reapplies balance (1849.75)!
    rest = client.post(f"/api/v1/finance/transactions/{exp['id']}/restore")
    assert rest.status_code == 200
    assert rest.json()["bucket"] == "archived"
    assert (
        client.get(f"/api/v1/finance/accounts/{acc_id}").json()["currentBalance"]
        == 1849.75
    )

    # Permanently delete requires soft-delete first
    assert (
        client.delete(f"/api/v1/finance/transactions/{exp['id']}/permanent").status_code
        == 409
    )
    client.delete(f"/api/v1/finance/transactions/{exp['id']}")
    assert (
        client.delete(f"/api/v1/finance/transactions/{exp['id']}/permanent").status_code
        == 204
    )

    # Audit history retains sanitized permanent deletion entry without leaking notes
    hist = client.get("/api/v1/finance/history").json()
    assert hist["total"] >= 5
    assert any(
        item["activityType"] == "Transaction Permanently Deleted"
        for item in hist["items"]
    )
    assert "Confidential vendor token XYZ" not in str(hist)


def test_budgets_recurring_bills_analytics_and_exports(client):
    register_user(client)
    boot = client.get("/api/v1/finance/bootstrap").json()
    acc_id = boot["accounts"][0]["id"]
    exp_cat = next(c for c in boot["categories"] if c["transactionType"] == "expense")
    inc_cat = next(c for c in boot["categories"] if c["transactionType"] == "income")

    today = date.today()
    month_start = date(today.year, today.month, 1)
    month_end = today + timedelta(days=15)

    # Seed opening balance
    client.patch(f"/api/v1/finance/accounts/{acc_id}", json={"openingBalance": 5000.00})

    # 1. Budget Management + overlap check + threshold/exceeded alerts
    b_resp = client.post(
        "/api/v1/finance/budgets",
        json={
            "name": "Monthly Dining Limit",
            "categoryId": exp_cat["id"],
            "amount": 200.00,
            "currencyCode": "USD",
            "periodType": "Monthly",
            "startDate": month_start.isoformat(),
            "endDate": month_end.isoformat(),
            "alertThreshold": 80,
        },
    )
    assert b_resp.status_code == 201
    budget_id = b_resp.json()["id"]

    # Overlapping active budget rejected (409)
    dup_b = client.post(
        "/api/v1/finance/budgets",
        json={
            "name": "Duplicate Dining",
            "categoryId": exp_cat["id"],
            "amount": 300.00,
            "currencyCode": "USD",
            "periodType": "Monthly",
            "startDate": month_start.isoformat(),
            "endDate": month_end.isoformat(),
        },
    )
    assert dup_b.status_code == 409

    # Spend 170 -> triggers Near Limit (85% >= 80%), then +50 = 220 -> Exceeded (110%)
    client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Team Dinner",
            "type": "expense",
            "categoryId": exp_cat["id"],
            "accountId": acc_id,
            "amount": 170.00,
            "date": month_start.isoformat(),
        },
    )
    b_mid = client.get(f"/api/v1/finance/budgets/{budget_id}").json()
    assert b_mid["healthStatus"] == "Near Limit"
    assert b_mid["usagePercent"] == 85.0

    client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Client Lunch",
            "type": "expense",
            "categoryId": exp_cat["id"],
            "accountId": acc_id,
            "amount": 50.00,
            "date": month_start.isoformat(),
        },
    )
    b_over = client.get(f"/api/v1/finance/budgets/{budget_id}").json()
    assert b_over["healthStatus"] == "Exceeded"
    assert b_over["spentAmount"] == 220.00
    assert b_over["remainingAmount"] == -20.00

    # 2. Recurring Transaction with month-end clamping (Jan 31 -> Feb 28)
    rec = client.post(
        "/api/v1/finance/recurring",
        json={
            "title": "Monthly Salary",
            "type": "income",
            "categoryId": inc_cat["id"],
            "accountId": acc_id,
            "amount": 3500.00,
            "currencyCode": "USD",
            "startDate": "2026-01-31",
            "frequency": "Monthly",
            "dayOfMonth": 31,
            "endType": "after_count",
            "maxOccurrences": 2,
            "autoComplete": True,
        },
    )
    assert rec.status_code == 201
    rec_data = rec.json()
    # Since 2026-01-31 and 2026-02-28 are both <= today, both occurrences generated and rule Completed!
    assert rec_data["occurrencesGenerated"] == 2
    assert rec_data["status"] == "Completed"
    rec_detail = client.get(f"/api/v1/finance/recurring/{rec_data['id']}").json()
    gen_dates = [g["date"] for g in rec_detail["generatedTransactions"]]
    assert "2026-01-31" in gen_dates
    assert "2026-02-28" in gen_dates

    # 3. Bills & Partial + Full Payment + Recurring Bill Auto-Rollover
    bill = client.post(
        "/api/v1/finance/bills",
        json={
            "name": "Fiber Internet",
            "categoryId": exp_cat["id"],
            "payee": "FastNet ISP",
            "amount": 100.00,
            "currencyCode": "USD",
            "expectedAccountId": acc_id,
            "dueDate": today.isoformat(),
            "priority": "High",
            "isRecurring": True,
            "recurrenceFrequency": "Monthly",
        },
    ).json()
    assert bill["displayStatus"] == "Due Today"

    # Partial payment of 40.00
    part = client.post(
        f"/api/v1/finance/bills/{bill['id']}/pay",
        json={
            "amount": 40.00,
            "accountId": acc_id,
            "paymentDate": today.isoformat(),
        },
    )
    assert part.status_code == 200
    assert part.json()["status"] == "Partially Paid"
    assert part.json()["remainingBalance"] == 60.00

    # Overpayment > 60 rejected (422)
    over = client.post(
        f"/api/v1/finance/bills/{bill['id']}/pay",
        json={
            "amount": 75.00,
            "accountId": acc_id,
            "paymentDate": today.isoformat(),
        },
    )
    assert over.status_code == 422

    # Pay remaining 60 -> Bill Paid + next month's recurring bill auto-created!
    full = client.post(
        f"/api/v1/finance/bills/{bill['id']}/pay",
        json={
            "amount": 60.00,
            "accountId": acc_id,
            "paymentDate": today.isoformat(),
        },
    )
    assert full.status_code == 200
    assert full.json()["status"] == "Paid"
    bills_overview = client.get("/api/v1/finance/bills").json()
    assert len(bills_overview["bills"]) == 2

    # 4. Financial Analytics & Financial Reports (PDF, Excel .xlsx, CSV)
    analytics = client.get(
        f"/api/v1/finance/analytics?startDate=2026-01-01&endDate={today.isoformat()}"
    )
    assert analytics.status_code == 200
    adata = analytics.json()
    assert adata["summary"]["totalIncome"] == 7000.00
    assert adata["summary"]["totalExpenses"] == 320.00
    assert len(adata["insights"]) == 9

    gen_rep = client.post(
        "/api/v1/finance/reports/generate",
        json={
            "name": "YTD Executive Summary",
            "reportType": "Income vs Expense Summary",
            "startDate": "2026-01-01",
            "endDate": today.isoformat(),
            "preferredFormat": "PDF",
            "saveReport": True,
        },
    )
    assert gen_rep.status_code == 200
    rep_id = gen_rep.json()["savedReportId"]
    assert rep_id >= 1

    pdf_dl = client.get(f"/api/v1/finance/reports/{rep_id}/export?format=PDF")
    assert pdf_dl.status_code == 200
    assert pdf_dl.content.startswith(b"%PDF-1.4")
    assert b"%%EOF" in pdf_dl.content

    xlsx_dl = client.get(f"/api/v1/finance/reports/{rep_id}/export?format=Excel")
    assert xlsx_dl.status_code == 200
    with zipfile.ZipFile(io.BytesIO(xlsx_dl.content)) as zf:
        assert "xl/workbook.xml" in zf.namelist()
        assert "xl/worksheets/sheet1.xml" in zf.namelist()

    csv_dl = client.get(f"/api/v1/finance/reports/{rep_id}/export?format=CSV")
    assert csv_dl.status_code == 200
    assert "YTD Executive Summary" in csv_dl.content.decode("utf-8-sig")


def test_cross_user_isolation_across_finance_endpoints(client):
    register_user(client, "alice@example.com", "Alice")
    boot = client.get("/api/v1/finance/bootstrap").json()
    acc_id = boot["accounts"][0]["id"]
    cat_id = next(
        c["id"] for c in boot["categories"] if c["transactionType"] == "income"
    )
    tx = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Alice Secret Bonus",
            "type": "income",
            "categoryId": cat_id,
            "accountId": acc_id,
            "amount": 900.00,
            "date": date.today().isoformat(),
        },
    ).json()

    client.cookies.clear()
    register_user(client, "bob@example.com", "Bob")

    assert client.get(f"/api/v1/finance/transactions/{tx['id']}").status_code == 404
    assert (
        client.patch(
            f"/api/v1/finance/transactions/{tx['id']}", json={"title": "Hack"}
        ).status_code
        == 404
    )
    assert client.delete(f"/api/v1/finance/transactions/{tx['id']}").status_code == 404
    assert client.get(f"/api/v1/finance/accounts/{acc_id}").status_code == 404
    assert client.get("/api/v1/finance/transactions").json()["total"] == 0


def test_migration_0009_upgrade_and_downgrade_preserves_data():
    def load_mod(fname: str, mname: str):
        p = Path(__file__).parents[1] / "migrations/versions" / fname
        spec = importlib.util.spec_from_file_location(mname, p)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    m6 = load_mod("0006_integer_ids.py", "m6")
    m7 = load_mod("0007_all_tasks_management.py", "m7")
    m8 = load_mod("0008_advanced_task_management.py", "m8")
    m9 = load_mod("0009_finance_management.py", "m9")

    engine = sa.create_engine("sqlite://")
    v6 = m6.define(sa.MetaData(), integer=True)
    now = datetime(2026, 11, 20, 12, 0, tzinfo=UTC)

    with engine.begin() as conn:
        v6.create_all(conn)
        conn.execute(
            v6.tables["users"].insert(),
            {
                "id": 1,
                "full_name": "Legacy User",
                "email": "leg@example.com",
                "password_hash": "hash",
                "created_at": now,
            },
        )
        conn.execute(
            v6.tables["dashboard_transactions"].insert(),
            {
                "id": 1,
                "request_id": uuid4(),
                "user_id": 1,
                "title": "Legacy Coffee",
                "amount": Decimal("4.50"),
                "type": "expense",
                "category": "Dining",
                "date": date(2026, 1, 10),
                "created_at": now,
            },
        )
        with Operations.context(MigrationContext.configure(conn)):
            m7.upgrade()
            m8.upgrade()
            m9.upgrade()

        row = (
            conn.execute(
                sa.text(
                    "SELECT title, amount, currency_code, status, bucket, account_id, category_id "
                    "FROM dashboard_transactions WHERE id = 1"
                )
            )
            .mappings()
            .one()
        )
        assert row["title"] == "Legacy Coffee"
        assert float(row["amount"]) == 4.50
        assert row["currency_code"] == "USD"
        assert row["status"] == "Completed"
        assert row["bucket"] == "active"
        assert row["account_id"] is not None
        assert row["category_id"] is not None

        with Operations.context(MigrationContext.configure(conn)):
            m9.downgrade()

        row_back = (
            conn.execute(
                sa.text("SELECT title, amount FROM dashboard_transactions WHERE id = 1")
            )
            .mappings()
            .one()
        )
        assert row_back["title"] == "Legacy Coffee"
        assert float(row_back["amount"]) == 4.50
    engine.dispose()
