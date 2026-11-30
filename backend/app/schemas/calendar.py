from datetime import date as dt_date
from typing import Any, Literal

from pydantic import Field, field_validator, model_validator

from app.schemas import RecordId
from app.schemas.dashboard import DashboardModel

PriorityLiteral = Literal["Low", "Medium", "High", "Urgent"]
ProjectStatusLiteral = Literal["Active", "On Hold", "Completed", "Cancelled"]
EventTypeLiteral = Literal[
    "Tasks",
    "Subtasks",
    "Personal Events",
    "Project Deadlines",
    "Reminders",
    "Bills and Payments",
    "Recurring Transactions",
    "Upcoming Income",
    "Upcoming Expenses",
]
EventStatusLiteral = Literal["Scheduled", "In Progress", "Completed", "Cancelled"]
EventRecurrenceLiteral = Literal[
    "None", "Daily", "Weekly", "Monthly", "Yearly", "Custom"
]
RepeatUnitLiteral = Literal["days", "weeks", "months", "years"]

ReminderTypeLiteral = Literal[
    "Personal Reminder",
    "Task Reminder",
    "Project Reminder",
    "Bill Reminder",
    "Transaction Reminder",
    "Budget Reminder",
    "Custom Reminder",
]
ReminderFrequencyLiteral = Literal[
    "Once", "Daily", "Weekly", "Monthly", "Yearly", "Custom"
]
ReminderStatusLiteral = Literal["Active", "Paused", "Snoozed", "Completed", "Missed"]
NotificationMethodLiteral = Literal["In-App", "Banner & Feed", "Silent Log"]
LinkedRecordTypeLiteral = Literal[
    "task", "project", "bill", "transaction", "budget", "event"
]
SnoozePresetLiteral = Literal[
    "5_minutes", "15_minutes", "30_minutes", "1_hour", "tomorrow", "custom"
]


def _validate_hhmm(value: str) -> str:
    if not value:
        return ""
    if len(value) != 5 or value[2] != ":":
        raise ValueError("Time must be in 24-hour HH:MM format.")
    hh, mm = value.split(":")
    if not (
        hh.isdigit() and mm.isdigit() and 0 <= int(hh) <= 23 and 0 <= int(mm) <= 59
    ):
        raise ValueError("Time must be a valid 24-hour HH:MM value.")
    return value


class WorkspaceProjectCreate(DashboardModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=3000)
    color: str = Field(default="#ec4899", max_length=20)
    target_date: dt_date | None = None
    priority: PriorityLiteral = "Medium"
    status: ProjectStatusLiteral = "Active"


class WorkspaceProjectUpdate(DashboardModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=3000)
    color: str | None = Field(default=None, max_length=20)
    target_date: dt_date | None = None
    clear_target_date: bool = False
    priority: PriorityLiteral | None = None
    status: ProjectStatusLiteral | None = None


class WorkspaceProjectResponse(DashboardModel):
    id: int
    name: str
    description: str
    color: str
    target_date: str | None
    priority: str
    status: str
    completed_at: str | None
    created_at: str
    updated_at: str


class CalendarEventCreate(DashboardModel):
    title: str = Field(min_length=1, max_length=140)
    event_type: EventTypeLiteral = "Personal Events"
    description: str = Field(default="", max_length=5000)
    start_date: dt_date
    start_time: str = Field(default="", max_length=5)
    end_date: dt_date
    end_time: str = Field(default="", max_length=5)
    all_day: bool = False
    color: str = Field(default="#8b5cf6", max_length=20)
    priority: PriorityLiteral = "Medium"
    status: EventStatusLiteral = "Scheduled"
    location: str = Field(default="", max_length=255)
    category_name: str = Field(default="", max_length=60)
    linked_task_id: RecordId | None = None
    linked_project_id: RecordId | None = None
    linked_transaction_id: RecordId | None = None
    recurrence_type: EventRecurrenceLiteral = "None"
    repeat_interval: int = Field(default=1, ge=1, le=365)
    repeat_unit: RepeatUnitLiteral = "days"
    recurrence_end_date: dt_date | None = None
    reminder_minutes_before: int | None = Field(default=None, ge=0, le=43200)
    notes: str = Field(default="", max_length=5000)

    @field_validator("start_time", "end_time")
    @classmethod
    def check_time(cls, v: str) -> str:
        return _validate_hhmm(v)

    @model_validator(mode="after")
    def check_dates_and_times(self):
        if self.end_date < self.start_date:
            raise ValueError("End date cannot be earlier than start date.")
        if (
            not self.all_day
            and self.start_date == self.end_date
            and self.start_time
            and self.end_time
            and self.end_time < self.start_time
        ):
            raise ValueError(
                "End time cannot be earlier than start time on the same day."
            )
        if (
            self.recurrence_type != "None"
            and self.recurrence_end_date
            and self.recurrence_end_date < self.start_date
        ):
            raise ValueError("Recurrence end date cannot be earlier than start date.")
        return self


class CalendarEventUpdate(DashboardModel):
    title: str | None = Field(default=None, min_length=1, max_length=140)
    event_type: EventTypeLiteral | None = None
    description: str | None = Field(default=None, max_length=5000)
    start_date: dt_date | None = None
    start_time: str | None = Field(default=None, max_length=5)
    end_date: dt_date | None = None
    end_time: str | None = Field(default=None, max_length=5)
    all_day: bool | None = None
    color: str | None = Field(default=None, max_length=20)
    priority: PriorityLiteral | None = None
    status: EventStatusLiteral | None = None
    location: str | None = Field(default=None, max_length=255)
    category_name: str | None = Field(default=None, max_length=60)
    linked_task_id: RecordId | None = None
    clear_linked_task: bool = False
    linked_project_id: RecordId | None = None
    clear_linked_project: bool = False
    linked_transaction_id: RecordId | None = None
    clear_linked_transaction: bool = False
    recurrence_type: EventRecurrenceLiteral | None = None
    repeat_interval: int | None = Field(default=None, ge=1, le=365)
    repeat_unit: RepeatUnitLiteral | None = None
    recurrence_end_date: dt_date | None = None
    clear_recurrence_end_date: bool = False
    reminder_minutes_before: int | None = Field(default=None, ge=0, le=43200)
    clear_reminder: bool = False
    notes: str | None = Field(default=None, max_length=5000)

    @field_validator("start_time", "end_time")
    @classmethod
    def check_opt_time(cls, v: str | None) -> str | None:
        return _validate_hhmm(v) if v is not None else None


class CalendarEventResponse(DashboardModel):
    id: int
    title: str
    event_type: str
    description: str
    start_date: str
    start_time: str
    end_date: str
    end_time: str
    all_day: bool
    color: str
    priority: str
    status: str
    location: str
    category_name: str
    linked_task_id: int | None
    linked_task_title: str = ""
    linked_project_id: int | None
    linked_project_name: str = ""
    linked_transaction_id: int | None
    linked_transaction_title: str = ""
    recurrence_type: str
    repeat_interval: int
    repeat_unit: str
    recurrence_end_date: str | None
    reminder_minutes_before: int | None
    reminder_summary: str = "None"
    notes: str
    completed_at: str | None
    created_at: str
    updated_at: str


class UnifiedCalendarItem(DashboardModel):
    uid: str
    id: int
    source_type: str  # event | task | subtask | project | reminder | bill | recurring_tx | transaction
    title: str
    event_type: str
    description: str = ""
    category: str = ""
    project_id: int | None = None
    project_name: str = ""
    start_date: str
    end_date: str
    start_time: str = ""
    end_time: str = ""
    all_day: bool = True
    color: str
    priority: str = "Medium"
    status: str
    is_completed: bool = False
    is_overdue: bool = False
    section: str = "Today"  # Overdue | Today | Tomorrow | Next 7 Days | Next 30 Days | Later | Completed
    amount: float | None = None
    currency_symbol: str = "$"
    can_drag: bool = True
    can_reschedule: bool = True
    can_complete: bool = True
    can_edit: bool = True
    can_delete: bool = True
    view_route: str
    edit_route: str | None = None


class TodayUpcomingSummary(DashboardModel):
    today_tasks: int
    today_events: int
    upcoming_events: int
    overdue_tasks: int
    upcoming_payments: int
    upcoming_payments_amount: float
    currency_symbol: str
    pending_reminders: int


class CalendarFeedResponse(DashboardModel):
    today: str
    start_date: str
    end_date: str
    items: list[UnifiedCalendarItem] = Field(default_factory=list)
    completed_items: list[UnifiedCalendarItem] = Field(default_factory=list)
    summary: TodayUpcomingSummary


class CalendarItemActionRequest(DashboardModel):
    source_type: Literal[
        "event",
        "task",
        "subtask",
        "project",
        "reminder",
        "bill",
        "recurring_tx",
        "transaction",
    ]
    record_id: RecordId
    action: Literal["reschedule", "complete", "delete"]
    target_date: dt_date | None = None
    target_time: str | None = Field(default=None, max_length=5)

    @field_validator("target_time")
    @classmethod
    def validate_target_time(cls, v: str | None) -> str | None:
        return _validate_hhmm(v) if v else v

    @model_validator(mode="after")
    def validate_reschedule_date(self):
        if self.action == "reschedule" and self.target_date is None:
            raise ValueError("Target date is required when rescheduling.")
        return self


class ScheduleReminderCreate(DashboardModel):
    name: str = Field(min_length=1, max_length=140)
    reminder_type: ReminderTypeLiteral = "Personal Reminder"
    description: str = Field(default="", max_length=5000)
    scheduled_date: dt_date
    scheduled_time: str = Field(default="09:00", max_length=5)
    priority: PriorityLiteral = "Medium"
    linked_record_type: LinkedRecordTypeLiteral | None = None
    linked_record_id: RecordId | None = None
    frequency: ReminderFrequencyLiteral = "Once"
    repeat_interval: int = Field(default=1, ge=1, le=365)
    repeat_unit: RepeatUnitLiteral = "days"
    end_date: dt_date | None = None
    notification_method: NotificationMethodLiteral = "In-App"
    status: Literal["Active", "Paused", "Completed"] = "Active"
    timezone: str = Field(default="UTC", max_length=64)

    @field_validator("scheduled_time")
    @classmethod
    def check_sched_time(cls, v: str) -> str:
        return _validate_hhmm(v or "09:00")

    @model_validator(mode="after")
    def check_end(self):
        if self.end_date and self.end_date < self.scheduled_date:
            raise ValueError("End date cannot be earlier than reminder date.")
        return self


class ScheduleReminderUpdate(DashboardModel):
    name: str | None = Field(default=None, min_length=1, max_length=140)
    reminder_type: ReminderTypeLiteral | None = None
    description: str | None = Field(default=None, max_length=5000)
    scheduled_date: dt_date | None = None
    scheduled_time: str | None = Field(default=None, max_length=5)
    priority: PriorityLiteral | None = None
    linked_record_type: LinkedRecordTypeLiteral | None = None
    linked_record_id: RecordId | None = None
    clear_linked_record: bool = False
    frequency: ReminderFrequencyLiteral | None = None
    repeat_interval: int | None = Field(default=None, ge=1, le=365)
    repeat_unit: RepeatUnitLiteral | None = None
    end_date: dt_date | None = None
    clear_end_date: bool = False
    notification_method: NotificationMethodLiteral | None = None
    status: ReminderStatusLiteral | None = None
    timezone: str | None = Field(default=None, max_length=64)

    @field_validator("scheduled_time")
    @classmethod
    def check_opt_sched_time(cls, v: str | None) -> str | None:
        return _validate_hhmm(v) if v is not None else None


class ReminderSnoozeRequest(DashboardModel):
    preset: SnoozePresetLiteral
    custom_date: dt_date | None = None
    custom_time: str | None = Field(default=None, max_length=5)

    @field_validator("custom_time")
    @classmethod
    def check_custom_time(cls, v: str | None) -> str | None:
        return _validate_hhmm(v) if v else v

    @model_validator(mode="after")
    def validate_custom_snooze(self):
        if self.preset == "custom" and not self.custom_date:
            raise ValueError("Custom date is required for custom snooze.")
        return self


class ScheduleReminderResponse(DashboardModel):
    id: int
    name: str
    reminder_type: str
    description: str
    scheduled_date: str
    scheduled_time: str
    next_trigger_at: str | None
    snoozed_until: str | None
    priority: str
    linked_record_type: str | None
    linked_record_id: int | None
    linked_record_label: str = ""
    linked_record_route: str | None = None
    frequency: str
    repeat_interval: int
    repeat_unit: str
    end_date: str | None
    notification_method: str
    status: str
    timezone: str
    last_notified_at: str | None
    completed_at: str | None
    created_at: str
    updated_at: str


class RemindersOverviewResponse(DashboardModel):
    total_reminders: int
    active_reminders: int
    today_reminders: int
    upcoming_reminders: int
    completed_reminders: int
    missed_reminders: int
    items: list[ScheduleReminderResponse] = Field(default_factory=list)


class CalendarNotificationResponse(DashboardModel):
    id: int
    notification_type: str
    title: str
    message: str
    priority: str
    reminder_id: int | None
    target_route: str | None
    is_read: bool
    triggered_at: str


class NotificationListResponse(DashboardModel):
    unread_count: int
    items: list[CalendarNotificationResponse] = Field(default_factory=list)


class CalendarBootstrapResponse(DashboardModel):
    projects: list[WorkspaceProjectResponse] = Field(default_factory=list)
    categories: list[dict[str, Any]] = Field(default_factory=list)
    tasks: list[dict[str, Any]] = Field(default_factory=list)
    bills: list[dict[str, Any]] = Field(default_factory=list)
    transactions: list[dict[str, Any]] = Field(default_factory=list)
    budgets: list[dict[str, Any]] = Field(default_factory=list)
