"""Replace UUID record keys with auto-incrementing integers, preserving all data.

Every record keeps its owner and relationships. New integer IDs are assigned in
creation order (oldest record = 1). References stored inside task JSON details
(dependencies, duplicate source, subtask IDs) are remapped as well. Idempotency
request keys stay UUIDs because they are client tokens, not record IDs.
"""

import uuid

import sqlalchemy as sa
from alembic import op

revision = "0006_integer_ids"
down_revision = "0005_task_categories"
branch_labels = None
depends_on = None

TABLE_ORDER = (
    "users",
    "task_categories",
    "dashboard_tasks",
    "dashboard_transactions",
    "monthly_budgets",
    "dashboard_widgets",
)
# Tables whose primary key is a generated record ID.
KEYED = ("users", "task_categories", "dashboard_tasks", "dashboard_transactions")


def define(metadata, integer):
    """Full schema for either key type, matching app.models."""

    def key():
        if integer:
            return sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True)
        return sa.Column("id", sa.Uuid(), primary_key=True)

    ref = sa.Integer if integer else sa.Uuid

    def owner(primary_key=False):
        return sa.Column(
            "user_id",
            ref(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            primary_key=primary_key,
        )

    sa.Table(
        "users",
        metadata,
        key(),
        sa.Column("full_name", sa.String(100), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )
    sa.Table(
        "task_categories",
        metadata,
        key(),
        owner(),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("name_key", sa.String(180), nullable=False),
        sa.Column("description", sa.String(2000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_task_categories_id_user"),
        sa.UniqueConstraint(
            "user_id", "name_key", name="uq_task_categories_owner_name"
        ),
        sa.Index("ix_task_categories_user_id", "user_id"),
    )
    sa.Table(
        "dashboard_tasks",
        metadata,
        key(),
        owner(),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("category", sa.String(60), nullable=False),
        sa.Column("priority", sa.String(6), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("completed", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("request_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(11), nullable=False),
        sa.Column("bucket", sa.String(8), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("tracked_seconds", sa.Integer(), nullable=False),
        sa.Column("timer_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("category_id", ref(), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_dashboard_tasks_id_user"),
        sa.UniqueConstraint("user_id", "request_id", name="uq_dashboard_tasks_request"),
        sa.ForeignKeyConstraint(
            ["category_id", "user_id"],
            ["task_categories.id", "task_categories.user_id"],
            name="fk_task_owned_category",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "priority IN ('High', 'Medium', 'Low')", name="ck_task_priority"
        ),
        sa.Index("ix_dashboard_tasks_user_id", "user_id"),
        sa.Index("ix_dashboard_tasks_category_id", "category_id"),
    )
    sa.Table(
        "dashboard_transactions",
        metadata,
        key(),
        owner(),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("type", sa.String(7), nullable=False),
        sa.Column("category", sa.String(60), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("task_id", ref(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("request_id", sa.Uuid(), nullable=False),
        sa.UniqueConstraint(
            "user_id", "request_id", name="uq_dashboard_transactions_request"
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_transaction_owned_task",
        ),
        sa.CheckConstraint("amount > 0", name="ck_transaction_amount"),
        sa.CheckConstraint("type IN ('income', 'expense')", name="ck_transaction_type"),
        sa.Index("ix_dashboard_transactions_user_id", "user_id"),
    )
    sa.Table(
        "monthly_budgets",
        metadata,
        owner(primary_key=True),
        sa.Column("month", sa.String(7), primary_key=True),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.CheckConstraint("amount >= 0", name="ck_budget_amount"),
    )
    sa.Table(
        "dashboard_widgets",
        metadata,
        owner(primary_key=True),
        sa.Column("key", sa.String(20), primary_key=True),
        sa.Column("visible", sa.Boolean(), nullable=False),
    )
    return metadata


def as_uuid(value):
    try:
        return value if isinstance(value, uuid.UUID) else uuid.UUID(str(value))
    except ValueError:
        return None


def as_int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def rebuild(to_integer):
    connection = op.get_bind()
    old = define(sa.MetaData(), integer=not to_integer)
    new = define(sa.MetaData(), integer=to_integer)
    normalize = as_uuid if to_integer else as_int
    rows = {
        name: [
            dict(row)
            for row in connection.execute(sa.select(old.tables[name])).mappings()
        ]
        for name in TABLE_ORDER
    }

    # Old key -> new key, per table. Integers follow creation order.
    maps = {}
    for name in KEYED:
        ordered = sorted(
            rows[name], key=lambda row: (row["created_at"], str(row["id"]))
        )
        maps[name] = {
            normalize(row["id"]): (number if to_integer else uuid.uuid4())
            for number, row in enumerate(ordered, start=1)
        }

    def remap(table, value):
        return None if value is None else maps[table].get(normalize(value))

    for row in rows["users"]:
        row["id"] = remap("users", row["id"])
    for name in KEYED[1:] + ("monthly_budgets", "dashboard_widgets"):
        for row in rows[name]:
            row["user_id"] = remap("users", row["user_id"])
    for name in KEYED[1:]:
        for row in rows[name]:
            row["id"] = remap(name, row["id"])
    for row in rows["dashboard_tasks"]:
        row["category_id"] = remap("task_categories", row["category_id"])
        details = dict(row["details"] or {})
        if "dependencies" in details:
            mapped = (remap("dashboard_tasks", dep) for dep in details["dependencies"])
            details["dependencies"] = [
                dep if to_integer else str(dep) for dep in mapped if dep is not None
            ]
        if "duplicate_source" in details:
            source = remap("dashboard_tasks", details["duplicate_source"])
            if source is None:
                del details["duplicate_source"]
            else:
                details["duplicate_source"] = str(source)
        if "subtasks" in details:
            details["subtasks"] = [
                {**item, "id": number if to_integer else str(number)}
                for number, item in enumerate(details["subtasks"], start=1)
            ]
        row["details"] = details
    for row in rows["dashboard_transactions"]:
        row["task_id"] = remap("dashboard_tasks", row["task_id"])

    old.drop_all(connection)
    new.create_all(connection)
    for name in TABLE_ORDER:
        if rows[name]:
            connection.execute(new.tables[name].insert(), rows[name])

    if to_integer and connection.dialect.name == "postgresql":
        # Continue numbering after the migrated records.
        for name in KEYED:
            connection.execute(
                sa.text(
                    f"SELECT setval(pg_get_serial_sequence('{name}', 'id'), "
                    f"COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM {name}"
                )
            )


def upgrade():
    rebuild(to_integer=True)


def downgrade():
    rebuild(to_integer=False)
