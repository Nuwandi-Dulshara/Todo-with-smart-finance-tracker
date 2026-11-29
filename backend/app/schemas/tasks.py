from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import (
    Field,
    StrictBool,
    field_serializer,
    field_validator,
    model_validator,
)

from app.schemas import UserResponse
from app.schemas.dashboard import DashboardModel, Money

Title = Annotated[str, Field(min_length=1, max_length=120)]
ShortText = Annotated[str, Field(min_length=1, max_length=255)]


class Subtask(DashboardModel):
    id: ShortText
    title: ShortText
    done: StrictBool = False


class TaskCreate(DashboardModel):
    title: Title
    category: Annotated[str, Field(min_length=1, max_length=60)] = "Work"
    priority: Literal["High", "Medium", "Low"] = "Medium"
    status: Literal["To Do", "In Progress", "Done"] = "To Do"
    due_date: date | None = None
    description: str = Field(default="", max_length=10000)
    due_time: str = Field(default="", pattern=r"^(|([01][0-9]|2[0-3]):[0-5][0-9])$")
    tags: list[ShortText] = Field(default_factory=list, max_length=50)
    estimated_minutes: int = Field(default=0, ge=0, le=1000000)
    planned_budget: Money = Decimal(0)
    subtasks: list[Subtask] = Field(default_factory=list, max_length=200)
    notes: str = Field(default="", max_length=20000)
    attachments: list[ShortText] = Field(default_factory=list, max_length=100)
    links: list[Annotated[str, Field(max_length=2048)]] = Field(
        default_factory=list, max_length=100
    )
    reminder: Literal[
        "None", "At due time", "15 minutes before", "1 hour before", "1 day before"
    ] = "None"
    recurrence: Literal["None", "Daily", "Weekly", "Monthly", "Yearly"] = "None"
    dependencies: list[UUID] = Field(default_factory=list, max_length=100)
    milestones: list[ShortText] = Field(default_factory=list, max_length=100)

    @field_validator("due_date", mode="before")
    @classmethod
    def empty_date(cls, value):
        return None if value == "" else value

    @field_validator("links")
    @classmethod
    def safe_links(cls, values):
        for value in values:
            parsed = urlsplit(value)
            if parsed.scheme not in {"http", "https"} or not parsed.hostname:
                raise ValueError("Links must be valid http or https URLs.")
        return values

    @field_validator("subtasks")
    @classmethod
    def unique_subtasks(cls, values):
        if len({item.id for item in values}) != len(values):
            raise ValueError("Subtask IDs must be unique.")
        return values


class TaskPatch(TaskCreate):
    title: Title | None = None
    bucket: Literal["active", "archived", "deleted"] = "active"

    @model_validator(mode="after")
    def require_title_when_supplied(self):
        if "title" in self.model_fields_set and self.title is None:
            raise ValueError("Title cannot be null.")
        return self


class BulkUpdate(DashboardModel):
    ids: list[UUID] = Field(min_length=1, max_length=200)
    changes: TaskPatch


class TimerUpdate(DashboardModel):
    running: StrictBool


class TaskResponse(TaskCreate):
    id: UUID
    due_date: date | None
    bucket: Literal["active", "archived", "deleted"]
    tracked_seconds: int
    linked_expenses: Money
    created_at: str
    updated_at: str
    activity: list[str]

    @field_serializer("due_date")
    def serialize_date(self, value):
        return value.isoformat() if value else ""

    @field_serializer("planned_budget", "linked_expenses")
    def serialize_money(self, value):
        return float(value)


class TaskCollection(DashboardModel):
    user: UserResponse
    tasks: list[TaskResponse]
    timer_id: UUID | None
