import importlib.util
from datetime import UTC, date, datetime
from pathlib import Path
from uuid import uuid4

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations


def load_migration(filename: str, mod_name: str):
    path = Path(__file__).parents[1] / "migrations/versions" / filename
    spec = importlib.util.spec_from_file_location(mod_name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_0007_migration_moves_legacy_json_to_relational_tables_and_downgrades():
    m6 = load_migration("0006_integer_ids.py", "mig_0006")
    m7 = load_migration("0007_all_tasks_management.py", "mig_0007")
    engine = sa.create_engine("sqlite://")
    v6 = m6.define(sa.MetaData(), integer=True)
    now = datetime(2026, 11, 20, 10, 0, tzinfo=UTC)

    with engine.begin() as connection:
        v6.create_all(connection)
        connection.execute(
            v6.tables["users"].insert(),
            {
                "id": 1,
                "full_name": "Owner",
                "email": "owner@x.io",
                "password_hash": "hash",
                "created_at": now,
            },
        )
        connection.execute(
            v6.tables["task_categories"].insert(),
            {
                "id": 1,
                "user_id": 1,
                "name": "Work",
                "name_key": "work",
                "created_at": now,
            },
        )
        connection.execute(
            v6.tables["dashboard_tasks"].insert(),
            {
                "id": 1,
                "user_id": 1,
                "category_id": 1,
                "request_id": uuid4(),
                "title": "Legacy Done Task",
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
                "details": {
                    "description": "Migrated description",
                    "due_time": "16:45",
                    "subtasks": [
                        {"id": 1, "title": "First sub", "done": True},
                        {"id": 2, "title": "Second sub", "done": False},
                    ],
                    "notes": "Preserved legacy note",
                },
            },
        )

        with Operations.context(MigrationContext.configure(connection)):
            m7.upgrade()

        reflected = sa.MetaData()
        reflected.reflect(connection)
        task_row = (
            connection.execute(sa.select(reflected.tables["dashboard_tasks"]))
            .mappings()
            .one()
        )
        assert task_row["status"] == "Completed"
        assert task_row["description"] == "Migrated description"
        assert task_row["due_time"] == "16:45"
        assert task_row["archived_at"] is not None

        sub_rows = (
            connection.execute(
                sa.select(reflected.tables["task_subtasks"]).order_by(
                    reflected.tables["task_subtasks"].c.position
                )
            )
            .mappings()
            .all()
        )
        assert [(r["id"], r["title"], r["completed"]) for r in sub_rows] == [
            (1, "First sub", True),
            (2, "Second sub", False),
        ]

        note_rows = (
            connection.execute(sa.select(reflected.tables["task_notes"]))
            .mappings()
            .all()
        )
        assert len(note_rows) == 1
        assert note_rows[0]["content"] == "Preserved legacy note"

        history_rows = (
            connection.execute(sa.select(reflected.tables["task_history"]))
            .mappings()
            .all()
        )
        assert len(history_rows) == 1 and history_rows[0]["action"] == "created"

        with Operations.context(MigrationContext.configure(connection)):
            m7.downgrade()

        tables_after = set(sa.inspect(connection).get_table_names())
        assert not {"task_subtasks", "task_notes", "task_history"} & tables_after

