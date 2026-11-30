"""Create owned categories and link existing tasks without inventing seed data."""

from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "0005_task_categories"
down_revision = "0004_all_tasks"
branch_labels = None
depends_on = None


def upgrade():
    categories = op.create_table(
        "task_categories",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("name_key", sa.String(180), nullable=False),
        sa.Column("description", sa.String(2000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_task_categories_id_user"),
        sa.UniqueConstraint(
            "user_id", "name_key", name="uq_task_categories_owner_name"
        ),
    )
    op.create_index("ix_task_categories_user_id", "task_categories", ["user_id"])
    op.add_column("dashboard_tasks", sa.Column("category_id", sa.Uuid(), nullable=True))
    tasks = sa.table(
        "dashboard_tasks",
        sa.column("id", sa.Uuid()),
        sa.column("user_id", sa.Uuid()),
        sa.column("category", sa.String(60)),
        sa.column("category_id", sa.Uuid()),
        sa.column("created_at", sa.DateTime(timezone=True)),
    )
    connection = op.get_bind()
    # Earliest real task supplies display spelling and the category creation date.
    existing = (
        connection.execute(sa.select(tasks).order_by(tasks.c.created_at, tasks.c.id))
        .mappings()
        .all()
    )
    by_owner_name = {}
    for task in existing:
        name = task["category"].strip()
        key = (task["user_id"], name.casefold())
        category_id = by_owner_name.get(key)
        if category_id is None:
            category_id = uuid4()
            by_owner_name[key] = category_id
            connection.execute(
                categories.insert().values(
                    id=category_id,
                    user_id=task["user_id"],
                    name=name,
                    name_key=key[1],
                    created_at=task["created_at"],
                )
            )
        connection.execute(
            tasks.update()
            .where(tasks.c.id == task["id"])
            .values(category_id=category_id)
        )
    with op.batch_alter_table("dashboard_tasks") as batch:
        batch.alter_column("category_id", existing_type=sa.Uuid(), nullable=False)
        batch.create_foreign_key(
            "fk_task_owned_category",
            "task_categories",
            ["category_id", "user_id"],
            ["id", "user_id"],
            ondelete="RESTRICT",
        )
        batch.create_index("ix_dashboard_tasks_category_id", ["category_id"])


def downgrade():
    with op.batch_alter_table("dashboard_tasks") as batch:
        batch.drop_constraint("fk_task_owned_category", type_="foreignkey")
        batch.drop_index("ix_dashboard_tasks_category_id")
        batch.drop_column("category_id")
    op.drop_table("task_categories")
