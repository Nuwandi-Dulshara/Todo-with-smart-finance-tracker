import importlib.util
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations


def load_migration():
    path = Path(__file__).parents[1] / "migrations/versions/0006_integer_ids.py"
    spec = importlib.util.spec_from_file_location("integer_id_migration", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    return migration


def at(day):
    return datetime(2026, 11, day, tzinfo=UTC)


def test_integer_id_migration_preserves_data_relationships_and_ownership():
    migration = load_migration()
    engine = sa.create_engine("sqlite://")
    old = migration.define(sa.MetaData(), integer=False)
    # The later-created user must receive the higher integer ID.
    first_user, second_user = uuid4(), uuid4()
    work, home = uuid4(), uuid4()
    first_task, second_task = uuid4(), uuid4()
    user = {"full_name": "User", "password_hash": "hash"}
    task = {
        "title": "Task",
        "category": "Work",
        "priority": "High",
        "due_date": None,
        "completed": False,
        "status": "To Do",
        "bucket": "active",
        "tracked_seconds": 0,
        "timer_started_at": None,
    }
    with engine.begin() as connection:
        old.create_all(connection)
        connection.execute(
            old.tables["users"].insert(),
            [
                {**user, "id": second_user, "email": "b@x.io", "created_at": at(2)},
                {**user, "id": first_user, "email": "a@x.io", "created_at": at(1)},
            ],
        )
        connection.execute(
            old.tables["task_categories"].insert(),
            [
                {
                    "id": work,
                    "user_id": first_user,
                    "name": "Work",
                    "name_key": "work",
                    "created_at": at(3),
                },
                {
                    "id": home,
                    "user_id": second_user,
                    "name": "Home",
                    "name_key": "home",
                    "created_at": at(4),
                },
            ],
        )
        connection.execute(
            old.tables["dashboard_tasks"].insert(),
            [
                {
                    **task,
                    "id": first_task,
                    "user_id": first_user,
                    "category_id": work,
                    "request_id": uuid4(),
                    "created_at": at(5),
                    "updated_at": at(5),
                    "details": {
                        "subtasks": [
                            {"id": "a1b2", "title": "Sub", "done": True},
                            {"id": "zz", "title": "Two", "done": False},
                        ],
                        "notes": "Keep these notes",
                    },
                },
                {
                    **task,
                    "id": second_task,
                    "user_id": first_user,
                    "category_id": work,
                    "request_id": uuid4(),
                    "created_at": at(6),
                    "updated_at": at(6),
                    "details": {
                        "dependencies": [str(first_task), str(uuid4())],
                        "duplicate_source": str(first_task),
                    },
                },
            ],
        )
        connection.execute(
            old.tables["dashboard_transactions"].insert(),
            {
                "id": uuid4(),
                "user_id": first_user,
                "task_id": second_task,
                "request_id": uuid4(),
                "title": "Paint",
                "amount": Decimal("12.50"),
                "type": "expense",
                "category": "Home",
                "date": date(2026, 11, 7),
                "created_at": at(7),
            },
        )
        connection.execute(
            old.tables["monthly_budgets"].insert(),
            {"user_id": second_user, "month": "2026-11", "amount": Decimal("100.00")},
        )
        connection.execute(
            old.tables["dashboard_widgets"].insert(),
            {"user_id": first_user, "key": "tasks", "visible": False},
        )

        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()

        new = migration.define(sa.MetaData(), integer=True)

        def rows(name):
            table = new.tables[name]
            return connection.execute(sa.select(table)).mappings().all()

        users = {row["email"]: row["id"] for row in rows("users")}
        assert users == {"a@x.io": 1, "b@x.io": 2}
        categories = {row["name"]: row for row in rows("task_categories")}
        assert (categories["Work"]["id"], categories["Work"]["user_id"]) == (1, 1)
        assert (categories["Home"]["id"], categories["Home"]["user_id"]) == (2, 2)
        tasks = {row["id"]: row for row in rows("dashboard_tasks")}
        assert set(tasks) == {1, 2}
        assert all(
            row["user_id"] == 1 and row["category_id"] == 1 for row in tasks.values()
        )
        assert tasks[1]["details"]["subtasks"] == [
            {"id": 1, "title": "Sub", "done": True},
            {"id": 2, "title": "Two", "done": False},
        ]
        assert tasks[1]["details"]["notes"] == "Keep these notes"
        # Dangling dependency IDs are dropped; real ones are remapped.
        assert tasks[2]["details"]["dependencies"] == [1]
        assert tasks[2]["details"]["duplicate_source"] == "1"
        [transaction] = rows("dashboard_transactions")
        assert (transaction["id"], transaction["user_id"], transaction["task_id"]) == (
            1,
            1,
            2,
        )
        assert transaction["amount"] == Decimal("12.50")
        assert rows("monthly_budgets")[0]["user_id"] == 2
        assert rows("dashboard_widgets")[0]["user_id"] == 1
        # New records continue the integer sequence and ownership FKs still apply.
        inserted = connection.execute(
            new.tables["users"]
            .insert()
            .values(
                full_name="New", email="c@x.io", password_hash="h", created_at=at(9)
            )
        )
        assert inserted.inserted_primary_key[0] == 3
        foreign_keys = sa.inspect(connection).get_foreign_keys("dashboard_tasks")
        assert any(fk["name"] == "fk_task_owned_category" for fk in foreign_keys)

        with Operations.context(MigrationContext.configure(connection)):
            migration.downgrade()
        restored = migration.define(sa.MetaData(), integer=False)
        counts = {
            name: connection.scalar(
                sa.select(sa.func.count()).select_from(restored.tables[name])
            )
            for name in migration.TABLE_ORDER
        }
        assert counts == {
            "users": 3,
            "task_categories": 2,
            "dashboard_tasks": 2,
            "dashboard_transactions": 1,
            "monthly_budgets": 1,
            "dashboard_widgets": 1,
        }
