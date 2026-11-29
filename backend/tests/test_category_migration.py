import importlib.util
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations


def test_migration_backfills_real_names_preserves_tasks_and_restricts_ownership():
    path = Path(__file__).parents[1] / "migrations/versions/0005_task_categories.py"
    assert path.exists()
    spec = importlib.util.spec_from_file_location("category_migration", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = sa.create_engine("sqlite://")
    metadata = sa.MetaData()
    users = sa.Table("users", metadata, sa.Column("id", sa.Uuid(), primary_key=True))
    tasks = sa.Table(
        "dashboard_tasks",
        metadata,
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("category", sa.String(60), nullable=False),
        sa.Column("title", sa.String(120)),
        sa.Column("created_at", sa.DateTime(timezone=True)),
    )
    metadata.create_all(engine)
    owners = [uuid4(), uuid4(), uuid4()]
    records = [
        {
            "id": uuid4(),
            "user_id": owner,
            "category": name,
            "title": "Preserve me",
            "created_at": datetime(2026, 11, 20, tzinfo=UTC),
        }
        for owner, name in [
            (owners[0], "Work"),
            (owners[0], "work"),
            (owners[1], "Work"),
        ]
    ]
    with engine.begin() as connection:
        connection.execute(users.insert(), [{"id": owner} for owner in owners])
        connection.execute(tasks.insert(), records)
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
        schema = sa.MetaData()
        schema.reflect(connection)
        category_table = schema.tables["task_categories"]
        task_table = schema.tables["dashboard_tasks"]
        categories = connection.execute(sa.select(category_table)).mappings().all()
        saved = connection.execute(sa.select(task_table)).mappings().all()
        assert len(categories) == 2
        assert all(row["name"].casefold() == "work" for row in categories)
        assert [row["category"] for row in saved] == ["Work", "work", "Work"]
        assert all(
            row["title"] == "Preserve me" and row["category_id"] for row in saved
        )
        assert saved[0]["category_id"] == saved[1]["category_id"]
        assert saved[0]["category_id"] != saved[2]["category_id"]
        foreign_keys = sa.inspect(connection).get_foreign_keys("dashboard_tasks")
        assert any(
            fk["name"] == "fk_task_owned_category"
            and fk["options"]["ondelete"] == "RESTRICT"
            for fk in foreign_keys
        )
        with Operations.context(MigrationContext.configure(connection)):
            migration.downgrade()
        assert "task_categories" not in sa.inspect(connection).get_table_names()
        assert connection.scalar(sa.select(sa.func.count()).select_from(tasks)) == 3
