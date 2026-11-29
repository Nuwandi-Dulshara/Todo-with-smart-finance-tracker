from pydantic import Field, field_validator

from app.schemas.dashboard import DashboardModel, Timestamped


class CategoryWrite(DashboardModel):
    name: str = Field(min_length=1, max_length=60)
    description: str | None = Field(default=None, max_length=2000)


class CategoryResponse(CategoryWrite, Timestamped):
    description: str = ""

    @field_validator("description", mode="before")
    @classmethod
    def normalize_description(cls, value):
        return "" if value is None else value


class CategoryOption(DashboardModel):
    id: str
    name: str


class CategoryCollection(DashboardModel):
    items: list[CategoryResponse]
    total: int
    page: int
    page_size: int
