from datetime import UTC, date, datetime, time
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import Field, model_validator

from app.schemas import RecordId
from app.schemas.dashboard import DashboardModel


class TimerStartRequest(DashboardModel):
    task_id: RecordId
    description: str = Field(default="", max_length=500)


class TimerStopRequest(DashboardModel):
    description: str | None = Field(default=None, max_length=1000)
    timezone: str = Field(default="UTC", max_length=64)


class ManualTimeEntryWrite(DashboardModel):
    task_id: RecordId
    entry_date: date
    start_time: str = Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    end_time: str = Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    description: str = Field(default="", max_length=1000)
    timezone: str = Field(default="UTC", max_length=64)

    def resolved_bounds_utc(self) -> tuple[datetime, datetime, int]:
        try:
            tz = ZoneInfo(self.timezone or "UTC")
        except (ZoneInfoNotFoundError, KeyError, ValueError):
            tz = ZoneInfo("UTC")
        sh, sm = (int(p) for p in self.start_time.split(":"))
        eh, em = (int(p) for p in self.end_time.split(":"))
        start_dt = datetime.combine(self.entry_date, time(sh, sm), tz).astimezone(UTC)
        end_dt = datetime.combine(self.entry_date, time(eh, em), tz).astimezone(UTC)
        duration = int((end_dt - start_dt).total_seconds())
        return start_dt, end_dt, duration

    @model_validator(mode="after")
    def validate_positive_duration(self):
        _, _, duration = self.resolved_bounds_utc()
        if duration <= 0:
            raise ValueError(
                "End time must be later than start time on the selected date."
            )
        return self


class ManualTimeEntryUpdate(DashboardModel):
    entry_date: date
    start_time: str = Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    end_time: str = Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
    description: str = Field(default="", max_length=1000)
    timezone: str = Field(default="UTC", max_length=64)

    def resolved_bounds_utc(self) -> tuple[datetime, datetime, int]:
        try:
            tz = ZoneInfo(self.timezone or "UTC")
        except (ZoneInfoNotFoundError, KeyError, ValueError):
            tz = ZoneInfo("UTC")
        sh, sm = (int(p) for p in self.start_time.split(":"))
        eh, em = (int(p) for p in self.end_time.split(":"))
        start_dt = datetime.combine(self.entry_date, time(sh, sm), tz).astimezone(UTC)
        end_dt = datetime.combine(self.entry_date, time(eh, em), tz).astimezone(UTC)
        duration = int((end_dt - start_dt).total_seconds())
        return start_dt, end_dt, duration

    @model_validator(mode="after")
    def validate_positive_duration(self):
        _, _, duration = self.resolved_bounds_utc()
        if duration <= 0:
            raise ValueError(
                "End time must be later than start time on the selected date."
            )
        return self


class ActiveTimerResponse(DashboardModel):
    id: int
    task_id: int
    task_name: str
    category: str
    status: Literal["running", "paused"]
    started_at: str
    resumed_at: str | None
    accumulated_seconds: int
    elapsed_seconds: int
    description: str


class TimeEntryResponse(DashboardModel):
    id: int
    task_id: int
    task_name: str
    category: str
    entry_date: str
    start_time: str
    end_time: str
    duration_seconds: int
    entry_type: Literal["Automatic", "Manual"]
    description: str
    created_at: str
    updated_at: str


class TimeSummaryResponse(DashboardModel):
    today_seconds: int
    week_seconds: int
    month_seconds: int
    total_seconds: int


class TimeTrackingOverview(DashboardModel):
    active_timer: ActiveTimerResponse | None
    summary: TimeSummaryResponse
    items: list[TimeEntryResponse]
    total: int
    page: int
    page_size: int


class DailyReportPoint(DashboardModel):
    date: str
    seconds: int


class WeeklyReportPoint(DashboardModel):
    week_start: str
    seconds: int


class MonthlyReportPoint(DashboardModel):
    month: str
    seconds: int


class TaskReportPoint(DashboardModel):
    task_id: int
    task_name: str
    category: str
    actual_seconds: int
    estimated_seconds: int


class CategoryReportPoint(DashboardModel):
    category: str
    seconds: int


class TimeReportsResponse(DashboardModel):
    daily: list[DailyReportPoint]
    weekly: list[WeeklyReportPoint]
    monthly: list[MonthlyReportPoint]
    by_task: list[TaskReportPoint]
    by_category: list[CategoryReportPoint]
