import importlib.util
from datetime import date, timedelta
from pathlib import Path

import sqlalchemy as sa
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext


def register_user(client, email="calendar@example.com", name="Calendar Owner"):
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


def test_projects_events_companion_reminders_and_no_duplicates(client):
    register_user(client)
    today = date.today()
    tomorrow = today + timedelta(days=1)
    next_week = today + timedelta(days=5)

    # 1. Projects CRUD + duplicate check
    proj_resp = client.post(
        "/api/v1/calendar/projects",
        json={
            "name": "Q4 Website Launch",
            "description": "Complete marketing & app launch",
            "color": "#ec4899",
            "targetDate": next_week.isoformat(),
            "priority": "High",
            "status": "Active",
        },
    )
    assert proj_resp.status_code == 201
    proj = proj_resp.json()
    assert isinstance(proj["id"], int)
    assert proj["name"] == "Q4 Website Launch"

    dup_proj = client.post(
        "/api/v1/calendar/projects",
        json={"name": "q4 website launch"},
    )
    assert dup_proj.status_code == 409

    # 2. Create Task + Transaction to link to Calendar Event
    task = client.post(
        "/api/v1/tasks",
        json={
            "title": "Finalize Launch Copy",
            "category": "Work",
            "priority": "High",
            "status": "To Do",
            "startDate": today.isoformat(),
            "dueDate": tomorrow.isoformat(),
            "dueTime": "14:00",
            "subtasks": [{"title": "Proofread hero headline", "completed": False}],
        },
    ).json()

    boot = client.get("/api/v1/finance/bootstrap").json()
    acc_id = boot["accounts"][0]["id"]
    exp_cat = next(c for c in boot["categories"] if c["transactionType"] == "expense")
    tx = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Domain Renewal",
            "type": "expense",
            "amount": 25.00,
            "currencyCode": "USD",
            "categoryId": exp_cat["id"],
            "accountId": acc_id,
            "date": tomorrow.isoformat(),
            "status": "Pending",
        },
    ).json()

    # 3. Validation checks on Calendar Event (end < start, endTime < startTime)
    bad_ev = client.post(
        "/api/v1/calendar/events",
        json={
            "title": "Invalid Event",
            "startDate": tomorrow.isoformat(),
            "endDate": today.isoformat(),
        },
    )
    assert bad_ev.status_code == 422

    bad_time_ev = client.post(
        "/api/v1/calendar/events",
        json={
            "title": "Invalid Time Event",
            "startDate": tomorrow.isoformat(),
            "startTime": "15:00",
            "endDate": tomorrow.isoformat(),
            "endTime": "13:00",
            "allDay": False,
        },
    )
    assert bad_time_ev.status_code == 422

    # 4. Create Recurring Event with Reminder Settings (30m before) & Linked Records
    ev_resp = client.post(
        "/api/v1/calendar/events",
        json={
            "title": "Launch Readiness Sync",
            "eventType": "Personal Events",
            "description": "Review launch checklist",
            "startDate": today.isoformat(),
            "startTime": "10:00",
            "endDate": today.isoformat(),
            "endTime": "11:00",
            "allDay": False,
            "color": "#8b5cf6",
            "priority": "Urgent",
            "status": "Scheduled",
            "location": "Room 4B",
            "categoryName": "Work",
            "linkedTaskId": task["id"],
            "linkedProjectId": proj["id"],
            "linkedTransactionId": tx["id"],
            "recurrenceType": "Daily",
            "repeatInterval": 1,
            "recurrenceEndDate": (today + timedelta(days=2)).isoformat(),
            "reminderMinutesBefore": 30,
            "notes": "Bring analytics deck",
        },
    )
    assert ev_resp.status_code == 201
    ev = ev_resp.json()
    assert ev["id"] >= 1
    assert ev["linkedTaskTitle"] == "Finalize Launch Copy"
    assert ev["linkedProjectName"] == "Q4 Website Launch"
    assert ev["linkedTransactionTitle"] == "Domain Renewal"
    assert ev["reminderSummary"] == "30 minutes before"

    # Companion reminder exists in Reminders list, NOT duplicated in Calendar feed!
    rems = client.get("/api/v1/calendar/reminders").json()
    assert rems["totalReminders"] == 1
    assert rems["items"][0]["linkedRecordType"] == "event"
    assert rems["items"][0]["linkedRecordId"] == ev["id"]

    feed = client.get(
        f"/api/v1/calendar/feed?startDate={today.isoformat()}&endDate={(today + timedelta(days=10)).isoformat()}"
    ).json()
    # Daily event over 3 days (today, today+1, today+2) -> 3 occurrences, no duplicate companion reminder item
    ev_occurrences = [
        x for x in feed["items"] if x["sourceType"] == "event" and x["id"] == ev["id"]
    ]
    assert len(ev_occurrences) == 3
    rem_items_in_feed = [x for x in feed["items"] if x["sourceType"] == "reminder"]
    assert len(rem_items_in_feed) == 0


def test_unified_feed_all_nine_event_types_and_cross_module_actions(client):
    register_user(client, email="sync@example.com")
    today = date.today()
    yesterday = today - timedelta(days=1)
    tomorrow = today + timedelta(days=1)
    in_4_days = today + timedelta(days=4)
    in_15_days = today + timedelta(days=15)
    in_40_days = today + timedelta(days=40)

    boot = client.get("/api/v1/finance/bootstrap").json()
    acc_id = boot["accounts"][0]["id"]
    inc_cat = next(c for c in boot["categories"] if c["transactionType"] == "income")
    exp_cat = next(c for c in boot["categories"] if c["transactionType"] == "expense")

    # 1. Task (Overdue) + Subtask
    overdue_task = client.post(
        "/api/v1/tasks",
        json={
            "title": "Overdue Tax Filing",
            "category": "Finance",
            "priority": "Urgent",
            "status": "In Progress",
            "startDate": (today - timedelta(days=3)).isoformat(),
            "dueDate": yesterday.isoformat(),
            "subtasks": [{"title": "Gather W-2 forms", "completed": False}],
        },
    ).json()

    # 2. Personal Event (Today)
    personal_ev = client.post(
        "/api/v1/calendar/events",
        json={
            "title": "Dentist Appointment",
            "eventType": "Personal Events",
            "startDate": today.isoformat(),
            "startTime": "15:30",
            "endDate": today.isoformat(),
            "endTime": "16:30",
            "allDay": False,
            "priority": "Medium",
        },
    ).json()

    # 3. Project Deadline (Tomorrow)
    proj = client.post(
        "/api/v1/calendar/projects",
        json={
            "name": "Mobile App Redesign",
            "targetDate": tomorrow.isoformat(),
            "priority": "High",
        },
    ).json()

    # 4. Standalone Reminder (Next 7 Days)
    standalone_rem = client.post(
        "/api/v1/calendar/reminders",
        json={
            "name": "Renew Passport",
            "reminderType": "Personal Reminder",
            "scheduledDate": in_4_days.isoformat(),
            "scheduledTime": "09:30",
            "priority": "High",
        },
    ).json()

    # 5. Bill and Payment (Next 30 Days)
    bill = client.post(
        "/api/v1/finance/bills",
        json={
            "name": "Fiber Internet Bill",
            "categoryId": exp_cat["id"],
            "amount": 79.99,
            "currencyCode": "USD",
            "dueDate": in_15_days.isoformat(),
            "priority": "Medium",
        },
    ).json()

    # 6. Recurring Transaction
    client.post(
        "/api/v1/finance/recurring",
        json={
            "title": "Cloud Server Subscription",
            "type": "expense",
            "amount": 45.00,
            "currencyCode": "USD",
            "categoryId": exp_cat["id"],
            "accountId": acc_id,
            "frequency": "Monthly",
            "startDate": tomorrow.isoformat(),
            "autoComplete": False,
        },
    )

    # 7. Upcoming Income (Later)
    inc_tx = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Client Retainer Payout",
            "type": "income",
            "amount": 1500.00,
            "currencyCode": "USD",
            "categoryId": inc_cat["id"],
            "accountId": acc_id,
            "date": in_40_days.isoformat(),
            "status": "Pending",
        },
    ).json()

    # 8. Upcoming Expense (Tomorrow)
    exp_tx = client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Equipment Delivery",
            "type": "expense",
            "amount": 220.00,
            "currencyCode": "USD",
            "categoryId": exp_cat["id"],
            "accountId": acc_id,
            "date": tomorrow.isoformat(),
            "status": "Pending",
        },
    ).json()

    feed_resp = client.get(
        f"/api/v1/calendar/feed?startDate={(today - timedelta(days=7)).isoformat()}&endDate={(today + timedelta(days=60)).isoformat()}"
    )
    assert feed_resp.status_code == 200
    feed = feed_resp.json()

    present_types = {item["eventType"] for item in feed["items"]}
    expected_9_types = {
        "Tasks",
        "Subtasks",
        "Personal Events",
        "Project Deadlines",
        "Reminders",
        "Bills and Payments",
        "Recurring Transactions",
        "Upcoming Income",
        "Upcoming Expenses",
    }
    assert expected_9_types.issubset(present_types)

    present_sections = {item["section"] for item in feed["items"]}
    assert {
        "Overdue",
        "Today",
        "Tomorrow",
        "Next 7 Days",
        "Next 30 Days",
        "Later",
    }.issubset(present_sections)

    summary = feed["summary"]
    assert summary["todayEvents"] == 1
    assert summary["overdueTasks"] == 1
    assert summary["upcomingPayments"] == 1
    assert summary["upcomingPaymentsAmount"] == 79.99
    assert summary["pendingReminders"] == 1

    # Drag-and-drop / Reschedule Task -> updates Task dueDate AND creates TaskHistoryEntry
    resched_task = client.post(
        "/api/v1/calendar/items/action",
        json={
            "sourceType": "task",
            "recordId": overdue_task["id"],
            "action": "reschedule",
            "targetDate": tomorrow.isoformat(),
            "targetTime": "11:00",
        },
    )
    assert resched_task.status_code == 200
    updated_task = client.get(f"/api/v1/tasks/{overdue_task['id']}").json()
    assert updated_task["dueDate"] == tomorrow.isoformat()
    assert updated_task["dueTime"] == "11:00"

    # Complete Subtask directly from Calendar/Schedule
    sub_id = updated_task["subtasks"][0]["id"]
    comp_sub = client.post(
        "/api/v1/calendar/items/action",
        json={"sourceType": "subtask", "recordId": sub_id, "action": "complete"},
    )
    assert comp_sub.status_code == 200
    assert (
        client.get(f"/api/v1/tasks/{overdue_task['id']}").json()["subtasks"][0][
            "completed"
        ]
        is True
    )

    # Reschedule Bill
    new_bill_due = (in_15_days + timedelta(days=3)).isoformat()
    assert (
        client.post(
            "/api/v1/calendar/items/action",
            json={
                "sourceType": "bill",
                "recordId": bill["id"],
                "action": "reschedule",
                "targetDate": new_bill_due,
            },
        ).status_code
        == 200
    )
    assert (
        client.get(f"/api/v1/finance/bills/{bill['id']}").json()["dueDate"]
        == new_bill_due
    )

    # Complete Pending Transaction from Schedule -> updates account balance!
    assert (
        client.post(
            "/api/v1/calendar/items/action",
            json={
                "sourceType": "transaction",
                "recordId": inc_tx["id"],
                "action": "complete",
            },
        ).status_code
        == 200
    )
    assert (
        client.get(f"/api/v1/finance/transactions/{inc_tx['id']}").json()["status"]
        == "Completed"
    )

    # Complete Personal Event & Project -> moves them to completedItems
    client.post(
        "/api/v1/calendar/items/action",
        json={
            "sourceType": "event",
            "recordId": personal_ev["id"],
            "action": "complete",
        },
    )
    client.post(
        "/api/v1/calendar/items/action",
        json={"sourceType": "project", "recordId": proj["id"], "action": "complete"},
    )
    client.post(
        "/api/v1/calendar/items/action",
        json={
            "sourceType": "reminder",
            "recordId": standalone_rem["id"],
            "action": "complete",
        },
    )
    client.post(
        "/api/v1/calendar/items/action",
        json={
            "sourceType": "transaction",
            "recordId": exp_tx["id"],
            "action": "delete",
        },
    )

    refreshed = client.get(
        f"/api/v1/calendar/feed?startDate={(today - timedelta(days=7)).isoformat()}&endDate={(today + timedelta(days=60)).isoformat()}"
    ).json()
    comp_uids = {x["uid"] for x in refreshed["completedItems"]}
    assert f"event:{personal_ev['id']}:{today.isoformat()}" in comp_uids
    assert f"project:{proj['id']}" in comp_uids
    assert f"reminder:{standalone_rem['id']}" in comp_uids


def test_reminders_snooze_presets_notifications_and_user_isolation(client):
    register_user(client, email="alerts@example.com")
    today = date.today()
    yesterday = today - timedelta(days=1)
    two_days_ago = today - timedelta(days=2)
    tomorrow = today + timedelta(days=1)

    # Create overdue task, approaching bill, and exceeded budget to trigger all notification streams
    client.post(
        "/api/v1/tasks",
        json={
            "title": "Submit Quarterly VAT",
            "category": "Work",
            "priority": "Urgent",
            "status": "To Do",
            "dueDate": yesterday.isoformat(),
        },
    )
    boot = client.get("/api/v1/finance/bootstrap").json()
    acc_id = boot["accounts"][0]["id"]
    exp_cat = next(c for c in boot["categories"] if c["transactionType"] == "expense")

    client.post(
        "/api/v1/finance/bills",
        json={
            "name": "Office Lease",
            "categoryId": exp_cat["id"],
            "amount": 1200.00,
            "currencyCode": "USD",
            "dueDate": tomorrow.isoformat(),
            "reminderDaysBefore": 3,
        },
    )
    client.post(
        "/api/v1/finance/budgets",
        json={
            "name": "Dining Cap",
            "categoryId": exp_cat["id"],
            "amount": 100.00,
            "currencyCode": "USD",
            "periodType": "Monthly",
            "startDate": today.replace(day=1).isoformat(),
            "endDate": (today + timedelta(days=28)).isoformat(),
            "alertThreshold": 80,
        },
    )
    client.post(
        "/api/v1/finance/transactions",
        json={
            "title": "Team Dinner",
            "type": "expense",
            "amount": 120.00,
            "currencyCode": "USD",
            "categoryId": exp_cat["id"],
            "accountId": acc_id,
            "date": today.isoformat(),
            "status": "Completed",
        },
    )
    client.post(
        "/api/v1/finance/recurring",
        json={
            "title": "Payroll Software",
            "type": "expense",
            "amount": 59.00,
            "currencyCode": "USD",
            "categoryId": exp_cat["id"],
            "accountId": acc_id,
            "frequency": "Monthly",
            "startDate": tomorrow.isoformat(),
            "reminderDaysBefore": 2,
            "autoComplete": False,
        },
    )

    # Past-due reminder (>24h ago) -> becomes Missed and emits Reminder Due notification
    missed_rem = client.post(
        "/api/v1/calendar/reminders",
        json={
            "name": "Call Accountant",
            "reminderType": "Bill Reminder",
            "scheduledDate": two_days_ago.isoformat(),
            "scheduledTime": "08:00",
            "priority": "Urgent",
            "frequency": "Once",
        },
    ).json()
    assert missed_rem["status"] == "Missed"

    # Active reminder for snooze/pause/resume/recalculate tests
    rem = client.post(
        "/api/v1/calendar/reminders",
        json={
            "name": "Weekly Sprint Check",
            "reminderType": "Task Reminder",
            "scheduledDate": tomorrow.isoformat(),
            "scheduledTime": "09:00",
            "priority": "Medium",
            "frequency": "Weekly",
            "repeatInterval": 1,
        },
    ).json()
    orig_trigger = rem["nextTriggerAt"]
    assert orig_trigger is not None

    # Update schedule time -> recalculates nextTriggerAt
    upd = client.patch(
        f"/api/v1/calendar/reminders/{rem['id']}",
        json={"scheduledTime": "14:30"},
    ).json()
    assert upd["nextTriggerAt"] != orig_trigger

    # Pause & Resume
    paused = client.post(f"/api/v1/calendar/reminders/{rem['id']}/pause").json()
    assert paused["status"] == "Paused"
    assert paused["nextTriggerAt"] is None

    resumed = client.post(f"/api/v1/calendar/reminders/{rem['id']}/resume").json()
    assert resumed["status"] == "Active"
    assert resumed["nextTriggerAt"] is not None

    # Test all 6 Snooze presets
    for preset in ["5_minutes", "15_minutes", "30_minutes", "1_hour", "tomorrow"]:
        sn = client.post(
            f"/api/v1/calendar/reminders/{rem['id']}/snooze",
            json={"preset": preset},
        )
        assert sn.status_code == 200
        assert sn.json()["status"] == "Snoozed"

    custom_sn = client.post(
        f"/api/v1/calendar/reminders/{rem['id']}/snooze",
        json={
            "preset": "custom",
            "customDate": (today + timedelta(days=3)).isoformat(),
            "customTime": "16:15",
        },
    )
    assert custom_sn.status_code == 200
    assert custom_sn.json()["scheduledTime"] == "16:15"

    # Verify notifications feed & deduplication
    notifs = client.get("/api/v1/calendar/notifications").json()
    notif_types = {n["notificationType"] for n in notifs["items"]}
    assert {
        "Reminder Due",
        "Overdue Task",
        "Bill Payment Due",
        "Budget Threshold",
        "Recurring Transaction",
    }.issubset(notif_types)
    first_count = len(notifs["items"])

    # Re-polling does NOT duplicate notifications
    notifs_again = client.get("/api/v1/calendar/notifications").json()
    assert len(notifs_again["items"]) == first_count

    # Mark single notification read & mark all read
    first_notif_id = notifs["items"][0]["id"]
    assert (
        client.post(f"/api/v1/calendar/notifications/{first_notif_id}/read").status_code
        == 200
    )
    assert client.post("/api/v1/calendar/notifications/read-all").status_code == 200
    assert client.get("/api/v1/calendar/notifications").json()["unreadCount"] == 0

    # Cross-user isolation check
    client.post("/api/v1/auth/logout")
    register_user(client, email="stranger@example.com", name="Other User")
    assert client.get(f"/api/v1/calendar/reminders/{rem['id']}").status_code == 404
    assert (
        client.post(f"/api/v1/calendar/notifications/{first_notif_id}/read").status_code
        == 404
    )
    assert client.get("/api/v1/calendar/reminders").json()["totalReminders"] == 0


def test_migration_0010_upgrade_and_downgrade():
    from app.db.database import Base

    mig_path = (
        Path(__file__).resolve().parents[1]
        / "migrations"
        / "versions"
        / "0010_calendar_and_scheduling.py"
    )
    assert mig_path.exists()
    spec = importlib.util.spec_from_file_location(mig_path.stem, mig_path)
    m10 = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m10)
    assert m10.down_revision == "0009_finance_management"

    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        Base.metadata.create_all(conn)
        with Operations.context(MigrationContext.configure(conn)):
            m10.downgrade()
            tables_after_down = set(sa.inspect(conn).get_table_names())
            assert "calendar_events" not in tables_after_down
            assert "schedule_reminders" not in tables_after_down
            assert "workspace_projects" not in tables_after_down
            assert "calendar_notifications" not in tables_after_down

            m10.upgrade()
            tables_after_up = set(sa.inspect(conn).get_table_names())
            assert {
                "workspace_projects",
                "calendar_events",
                "schedule_reminders",
                "calendar_notifications",
            }.issubset(tables_after_up)
    engine.dispose()
