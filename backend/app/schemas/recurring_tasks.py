from datetime import date
from typing import Annotated, Any, Literal

from pydantic import Field, field_serializer, field_validator, model_validator

from app.schemas import RecordId
from app.schemas.dashboard import DashboardModel
from app.schemas.tasks import NoteInput, Priority, SubtaskInput, TaskResponse

RecurrenceType = Literal["Daily", "Weekly", "Monthly", "Yearly", "Custom"]
RepeatUnit = Literal["days", "weeks", "months", "years"]
EndType = Literal["never", "on_date", "after_count"]
RecurringStatus = Literal["Active", "Paused", "Completed", "Stopped"]


class RecurrencePreviewRequest(DashboardModel):
    start_date: date
    recurrence_type: RecurrenceType
    repeat_interval: int = Field(default=1, ge=1, le=365)
    repeat_unit: RepeatUnit = "days"
    days_of_week: list[Annotated[int, Field(ge=0, le=6)]] = Field(
        default_factory=list, max_length=7
    )
    day_of_month: int | None = Field(default=None, ge=1, le=31)
    end_type: EndType = "never"
    end_date: date | None = None
    max_occurrences: int | None = Field(default=None, ge=1, le=10000)

    @field_validator("end_date", mode="before")
    @classmethod
    def empty_end_date(cls, value: Any) -> Any:
        return None if value == "" else value

    @model_validator(mode="after")
    def validate_recurrence_rules(self):
        if self.end_type == "on_date":
            if self.end_date is None:
                raise ValueError("End date is required when ending on a specific date.")
            if self.end_date < self.start_date:
                raise ValueError("End date cannot be earlier than start date.")
        elif self.end_type == "after_count" and self.max_occurrences is None:
            raise ValueError("Specify the maximum number of occurrences.")
        return self


class RecurringTaskWrite(RecurrencePreviewRequest):
    title: Annotated[str, Field(min_length=1, max_length=120)]
    description: str = Field(default="", max_length=10000)
    category_id: RecordId | None = None
    category: Annotated[str, Field(min_length=1, max_length=60)] | None = None
    priority: Priority = "Medium"
    due_time: str = Field(default="", pattern=r"^(|([01][0-9]|2[0-3]):[0-5][0-9])$")
    subtasks: list[SubtaskInput] = Field(default_factory=list, max_length=200)
    notes: list[NoteInput] = Field(default_factory=list, max_length=200)
    timezone: str = Field(default="UTC", max_length=64)

    @model_validator(mode="after")
    def ensure_category_present(self):
        if self.category_id is None and self.category is None:
            self.category = "Work"
        return self


class RecurringTaskUpdateRequest(RecurringTaskWrite):
    apply_scope: Literal["selected_only", "this_and_future"] = "this_and_future"
    selected_task_id: RecordId | None = None


class RecurringTaskResponse(DashboardModel):
    id: int
    title: str
    description: str
    category_id: int
    category: str
    priority: Priority
    start_date: date
    due_time: str
    recurrence_type: RecurrenceType
    repeat_interval: int
    repeat_unit: RepeatUnit
    days_of_week: list[int]
    day_of_month: int | None
    end_type: EndType
    end_date: date | None
    max_occurrences: int | None
    occurrences_generated: int
    next_occurrence_date: date | None
    last_generated_date: date | None
    status: RecurringStatus
    subtasks: list[dict[str, Any]]
    notes: list[dict[str, Any]]
    timezone: str
    preview_dates: list[str] = Field(default_factory=list)
    generated_tasks: list[TaskResponse] = Field(default_factory=list)
    created_at: str
    updated_at: str

    @field_serializer(
        "start_date", "end_date", "next_occurrence_date", "last_generated_date"
    )
    def serialize_dates(self, value: date | None) -> str:
        return value.isoformat() if value else ""


class RecurringTaskCollection(DashboardModel):
    items: list[RecurringTaskResponse]
    total: int
    page: int
    page_size: int
