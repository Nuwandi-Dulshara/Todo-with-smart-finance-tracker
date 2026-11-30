from typing import Any

from app.schemas.dashboard import DashboardModel


class HistorySummary(DashboardModel):
    total_activities: int
    activities_today: int
    tasks_created: int
    tasks_completed: int
    tasks_updated: int


class ActivityRecord(DashboardModel):
    id: int
    task_id: int | None
    task_display_id: int
    task_name: str
    category_name: str
    activity_type: str
    action: str
    summary: str
    previous_value: str
    new_value: str
    performed_by: str
    changes: dict[str, Any]
    created_at: str


class HistoryCollection(DashboardModel):
    summary: HistorySummary
    items: list[ActivityRecord]
    activity_types: list[str]
    total: int
    page: int
    page_size: int

