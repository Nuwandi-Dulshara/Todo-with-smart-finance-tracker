from datetime import date
from decimal import Decimal
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from pydantic import (
    Field,
    StrictBool,
    field_serializer,
    field_validator,
    model_validator,
)

from app.schemas import RecordId, UserResponse
from app.schemas.dashboard import DashboardModel, Money

Title = Annotated[str, Field(min_length=1, max_length=120)]
ShortText = Annotated[str, Field(min_length=1, max_length=255)]
NoteContent = Annotated[str, Field(min_length=1, max_length=5000)]
CategoryName = Annotated[str, Field(min_length=1, max_length=60)]
Priority = Literal["Low", "Medium", "High", "Urgent"]
TaskStatus = Literal["To Do", "In Progress", "On Hold", "Completed", "Cancelled"]
KanbanStatus = Literal["To Do", "In Progress", "On Hold", "Completed"]
TaskBucket = Literal["active", "archived", "deleted"]
TaskSortField = Literal[
    "id",
    "title",
    "category",
    "priority",
    "status",
    "start_date",
    "due_date",
    "completed_at",
    "deleted_at",
    "kanban_order",
    "created_at",
    "updated_at",
]


def _validate_links(values: list[str]) -> list[str]:
    for value in values:
        parsed = urlsplit(value)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            raise ValueError("Links must be valid http or https URLs.")
    return values


def _normalize_notes(value: Any) -> Any:
    if value is None or value == "":
        return []
    if isinstance(value, str):
        return [{"content": value}]
    if isinstance(value, list):
        return [{"content": item} if isinstance(item, str) else item for item in value]
    return value


class SubtaskInput(DashboardModel):
    id: RecordId | None = None
    title: ShortText
    completed: StrictBool = False

    @model_validator(mode="before")
    @classmethod
    def accept_legacy_done_flag(cls, data: Any) -> Any:
        if isinstance(data, dict) and "done" in data:
            merged = dict(data)
            done = merged.pop("done")
            merged.setdefault("completed", done)
            return merged
        return data


class SubtaskResponse(DashboardModel):
    id: int
    title: str
    completed: bool


class SubtaskPatch(DashboardModel):
    title: ShortText | None = None
    completed: StrictBool | None = None

    @model_validator(mode="after")
    def require_at_least_one_change(self):
        if not self.model_fields_set:
            raise ValueError("Provide subtask fields to update.")
        if "title" in self.model_fields_set and self.title is None:
            raise ValueError("Subtask title cannot be null.")
        if "completed" in self.model_fields_set and self.completed is None:
            raise ValueError("Subtask completion state cannot be null.")
        return self


class NoteInput(DashboardModel):
    id: RecordId | None = None
    content: NoteContent


class NoteResponse(DashboardModel):
    id: int
    content: str
    created_at: str
    updated_at: str


class TaskHistoryResponse(DashboardModel):
    id: int
    task_id: int | None = None
    task_display_id: int = 0
    task_name: str = ""
    category_name: str = ""
    activity_type: str = "Task Updated"
    action: str
    summary: str
    previous_value: str = ""
    new_value: str = ""
    performed_by: str = "User"
    changes: dict[str, Any]
    created_at: str


class TaskCreate(DashboardModel):
    title: Title
    description: str = Field(default="", max_length=10000)
    category_id: RecordId | None = None
    category: CategoryName | None = None
    priority: Priority = "Medium"
    status: TaskStatus = "To Do"
    start_date: date | None = None
    due_date: date | None = None
    due_time: str = Field(default="", pattern=r"^(|([01][0-9]|2[0-3]):[0-5][0-9])$")
    subtasks: list[SubtaskInput] = Field(default_factory=list, max_length=200)
    notes: list[NoteInput] = Field(default_factory=list, max_length=200)
    tags: list[ShortText] = Field(default_factory=list, max_length=50)
    estimated_minutes: int = Field(default=0, ge=0, le=1000000)
    planned_budget: Money = Decimal(0)
    attachments: list[ShortText] = Field(default_factory=list, max_length=100)
    links: list[Annotated[str, Field(max_length=2048)]] = Field(
        default_factory=list, max_length=100
    )
    reminder: Literal[
        "None", "At due time", "15 minutes before", "1 hour before", "1 day before"
    ] = "None"
    recurrence: Literal["None", "Daily", "Weekly", "Monthly", "Yearly"] = "None"
    dependencies: list[RecordId] = Field(default_factory=list, max_length=100)
    milestones: list[ShortText] = Field(default_factory=list, max_length=100)

    @field_validator("start_date", "due_date", mode="before")
    @classmethod
    def empty_date(cls, value: Any) -> Any:
        return None if value == "" else value

    @field_validator("notes", mode="before")
    @classmethod
    def coerce_notes(cls, value: Any) -> Any:
        return _normalize_notes(value)

    @field_validator("links")
    @classmethod
    def safe_links(cls, values: list[str]) -> list[str]:
        return _validate_links(values)

    @field_validator("subtasks")
    @classmethod
    def unique_subtask_ids(cls, values: list[SubtaskInput]) -> list[SubtaskInput]:
        ids = [item.id for item in values if item.id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("Subtask IDs must be unique.")
        return values

    @field_validator("notes")
    @classmethod
    def unique_note_ids(cls, values: list[NoteInput]) -> list[NoteInput]:
        ids = [item.id for item in values if item.id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("Note IDs must be unique.")
        return values

    @model_validator(mode="after")
    def validate_schedule_and_category(self):
        if (
            self.start_date is not None
            and self.due_date is not None
            and self.due_date < self.start_date
        ):
            raise ValueError("Due date cannot be earlier than start date.")
        if self.category_id is None and self.category is None:
            self.category = "Work"
        return self


class TaskUpdate(TaskCreate):
    pass


class TaskPatch(DashboardModel):
    title: Title | None = None
    description: str | None = Field(default=None, max_length=10000)
    category_id: RecordId | None = None
    category: CategoryName | None = None
    priority: Priority | None = None
    status: TaskStatus | None = None
    start_date: date | None = None
    due_date: date | None = None
    due_time: str | None = Field(
        default=None, pattern=r"^(|([01][0-9]|2[0-3]):[0-5][0-9])$"
    )
    bucket: TaskBucket | None = None
    kanban_order: int | None = Field(default=None, ge=0, le=10_000_000)
    subtasks: list[SubtaskInput] | None = Field(default=None, max_length=200)
    notes: list[NoteInput] | None = Field(default=None, max_length=200)
    tags: list[ShortText] | None = Field(default=None, max_length=50)
    estimated_minutes: int | None = Field(default=None, ge=0, le=1000000)
    planned_budget: Money | None = None
    attachments: list[ShortText] | None = Field(default=None, max_length=100)
    links: list[Annotated[str, Field(max_length=2048)]] | None = Field(
        default=None, max_length=100
    )
    reminder: (
        Literal[
            "None",
            "At due time",
            "15 minutes before",
            "1 hour before",
            "1 day before",
        ]
        | None
    ) = None
    recurrence: Literal["None", "Daily", "Weekly", "Monthly", "Yearly"] | None = None
    dependencies: list[RecordId] | None = Field(default=None, max_length=100)
    milestones: list[ShortText] | None = Field(default=None, max_length=100)

    @field_validator("start_date", "due_date", mode="before")
    @classmethod
    def empty_date(cls, value: Any) -> Any:
        return None if value == "" else value

    @field_validator("notes", mode="before")
    @classmethod
    def coerce_notes(cls, value: Any) -> Any:
        return None if value is None else _normalize_notes(value)

    @field_validator("links")
    @classmethod
    def safe_links(cls, values: list[str] | None) -> list[str] | None:
        return None if values is None else _validate_links(values)

    @field_validator("subtasks")
    @classmethod
    def unique_subtask_ids(
        cls, values: list[SubtaskInput] | None
    ) -> list[SubtaskInput] | None:
        if values is not None:
            ids = [item.id for item in values if item.id is not None]
            if len(set(ids)) != len(ids):
                raise ValueError("Subtask IDs must be unique.")
        return values

    @field_validator("notes")
    @classmethod
    def unique_note_ids(cls, values: list[NoteInput] | None) -> list[NoteInput] | None:
        if values is not None:
            ids = [item.id for item in values if item.id is not None]
            if len(set(ids)) != len(ids):
                raise ValueError("Note IDs must be unique.")
        return values

    @model_validator(mode="after")
    def reject_explicit_nulls_and_inverted_dates(self):
        non_nullable = (
            "title",
            "description",
            "priority",
            "status",
            "due_time",
            "bucket",
            "kanban_order",
            "subtasks",
            "notes",
            "tags",
            "estimated_minutes",
            "planned_budget",
            "attachments",
            "links",
            "reminder",
            "recurrence",
            "dependencies",
            "milestones",
        )
        for name in non_nullable:
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null.")
        if (
            self.start_date is not None
            and self.due_date is not None
            and self.due_date < self.start_date
        ):
            raise ValueError("Due date cannot be earlier than start date.")
        return self


class KanbanMoveRequest(DashboardModel):
    task_id: RecordId
    status: KanbanStatus
    ordered_ids: list[RecordId] = Field(default_factory=list, max_length=1000)


class RescheduleRequest(DashboardModel):
    start_date: date | None = None
    due_date: date
    due_time: str = Field(default="", pattern=r"^(|([01][0-9]|2[0-3]):[0-5][0-9])$")

    @field_validator("start_date", "due_date", mode="before")
    @classmethod
    def empty_date(cls, value: Any) -> Any:
        return None if value == "" else value

    @model_validator(mode="after")
    def check_dates(self):
        if self.due_date is None:
            raise ValueError("Due date is required.")
        if self.start_date is not None and self.due_date < self.start_date:
            raise ValueError("Due date cannot be earlier than start date.")
        return self


class AchievedBulkRequest(DashboardModel):
    ids: list[RecordId] = Field(min_length=1, max_length=200)
    action: Literal["archive", "unarchive", "reopen", "delete"]


class DeletedBulkRequest(DashboardModel):
    ids: list[RecordId] = Field(min_length=1, max_length=200)
    action: Literal["restore", "permanent_delete"]


class BulkUpdate(DashboardModel):
    ids: list[RecordId] = Field(min_length=1, max_length=200)
    changes: TaskPatch


class TimerUpdate(DashboardModel):
    running: StrictBool


class TaskResponse(DashboardModel):
    id: int
    title: str
    description: str
    category_id: int
    category: str
    priority: Priority
    status: TaskStatus
    previous_status: str | None = None
    previous_bucket: str | None = None
    start_date: date | None
    due_date: date | None
    due_time: str
    completed: bool
    completed_at: str | None = None
    is_archived: bool = False
    bucket: TaskBucket
    kanban_order: int = 0
    recurring_task_id: int | None = None
    occurrence_date: date | None = None
    subtasks: list[SubtaskResponse]
    notes: list[NoteResponse]
    history: list[TaskHistoryResponse]
    tags: list[str]
    estimated_minutes: int
    planned_budget: Money
    attachments: list[str]
    links: list[str]
    reminder: str
    recurrence: str
    dependencies: list[int]
    milestones: list[str]
    tracked_seconds: int
    linked_expenses: Money
    archived_at: str | None = None
    deleted_at: str | None = None
    created_at: str
    updated_at: str

    @field_serializer("start_date", "due_date", "occurrence_date")
    def serialize_date(self, value: date | None) -> str:
        return value.isoformat() if value else ""

    @field_serializer("planned_budget", "linked_expenses")
    def serialize_money(self, value: Decimal) -> float:
        return float(value)


class TaskCollection(DashboardModel):
    user: UserResponse
    items: list[TaskResponse]
    tasks: list[TaskResponse]
    total: int
    page: int
    page_size: int
    timer_id: int | None = None


class ScheduleSummary(DashboardModel):
    todays_tasks: int
    upcoming_tasks: int
    overdue_tasks: int
    completed_today: int


class ScheduleOverviewResponse(DashboardModel):
    summary: ScheduleSummary
    overdue: list[TaskResponse]
    today: list[TaskResponse]
    tomorrow: list[TaskResponse]
    next_7_days: list[TaskResponse]
    later: list[TaskResponse]


class AchievedSummary(DashboardModel):
    total_achieved: int
    completed_today: int
    completed_this_week: int
    completed_this_month: int


class AchievedCollection(DashboardModel):
    summary: AchievedSummary
    items: list[TaskResponse]
    total: int
    page: int
    page_size: int
