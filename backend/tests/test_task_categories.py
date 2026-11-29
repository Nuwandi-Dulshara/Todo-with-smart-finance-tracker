from datetime import UTC, datetime

import pytest
from test_dashboard import TASK, register

from app.db.database import get_db
from app.main import app

BASE = "/api/v1/task-categories"


def test_null_description_is_returned_as_editable_empty_string(client):
    from app.models import TaskCategory

    user = register(client)
    with next(app.dependency_overrides[get_db]()) as db:
        category = TaskCategory(
            user_id=user["id"], name="Legacy", name_key="legacy", description=None
        )
        db.add(category)
        db.commit()
        category_id = str(category.id)
    assert client.get(BASE + "/" + category_id).json()["description"] == ""
    assert client.get(BASE).json()["items"][0]["description"] == ""
    edited = client.put(
        BASE + "/" + category_id, json={"name": "Legacy", "description": ""}
    )
    assert edited.status_code == 200
    assert edited.json()["description"] == ""


def test_category_page_rejects_offsets_beyond_safe_limit(client):
    register(client)
    assert client.get(BASE, params={"page": 1000001}).status_code == 422
    assert client.get(BASE, params={"page": 1000000}).status_code == 200


def create(client, name="Work", description=None):
    response = client.post(BASE, json={"name": name, "description": description})
    assert response.status_code == 201, response.text
    return response.json()


def test_category_crud_and_duplicate_validation(client):
    assert client.get(BASE).status_code == 401
    register(client)
    assert client.get(BASE).json()["items"] == []
    category = create(client, "  Work  ", "Important")
    assert isinstance(category["id"], int)
    assert category["name"] == "Work"
    assert category["createdAt"].endswith("+00:00")
    assert client.get(BASE + "/" + str(category["id"])).json() == category
    assert client.post(BASE, json={"name": "wOrK"}).status_code == 409
    other = create(client, "Other")
    assert (
        client.put(BASE + "/" + str(other["id"]), json={"name": "work"}).status_code
        == 409
    )
    changed = client.put(
        BASE + "/" + str(category["id"]),
        json={"name": "Career", "description": "Updated"},
    )
    assert changed.status_code == 200
    assert changed.json()["description"] == "Updated"
    assert client.delete(BASE + "/" + str(category["id"])).json()["message"]
    assert client.get(BASE + "/" + str(category["id"])).status_code == 404


@pytest.mark.parametrize(
    "payload",
    [
        {"name": ""},
        {"name": " "},
        {"name": "x" * 61},
        {"name": "Ok", "description": "x" * 2001},
        {"name": "Ok", "userId": "wrong"},
    ],
)
def test_category_validation(client, payload):
    register(client)
    assert client.post(BASE, json=payload).status_code == 422


def test_category_isolation(client):
    register(client)
    category = create(client)
    client.cookies.clear()
    register(client, "other@example.com")
    assert client.get(BASE).json()["total"] == 0
    assert client.get(BASE + "/options").json() == []
    for method in ("get", "put", "delete"):
        args = {"json": {"name": "Stolen"}} if method == "put" else {}
        assert (
            client.request(method, BASE + "/" + str(category["id"]), **args).status_code
            == 404
        )
    assert create(client)["id"] != category["id"]


def test_category_filters_pagination_and_options(client):
    register(client)
    categories = [create(client, name) for name in ["Zulu", "Alpha", "Beta"]]
    from app.models import TaskCategory

    with next(app.dependency_overrides[get_db]()) as db:
        for index, item in enumerate(categories):
            db.get(TaskCategory, item["id"]).created_at = datetime(
                2026, 11, 20 + index, 23, 59, 59, tzinfo=UTC
            )
        db.commit()
    result = client.get(BASE, params={"page": 2, "page_size": 1}).json()
    assert result["total"] == 3 and result["pageSize"] == 1 and result["page"] == 2
    assert result["items"][0]["name"] == "Beta"
    assert [item["name"] for item in client.get(BASE + "/options").json()] == [
        "Alpha",
        "Beta",
        "Zulu",
    ]
    assert client.get(BASE, params={"search": "ALP"}).json()["total"] == 1
    assert (
        client.get(
            BASE, params={"created_from": "2026-11-21", "created_to": "2026-11-21"}
        ).json()["items"][0]["name"]
        == "Alpha"
    )
    assert (
        client.get(
            BASE, params={"created_from": "2026-11-22", "created_to": "2026-11-21"}
        ).status_code
        == 422
    )
    assert client.get(BASE, params={"page": 0}).status_code == 422


@pytest.mark.parametrize("bucket", ["active", "archived", "deleted"])
def test_task_association_rename_and_delete_guard(client, bucket):
    register(client)
    category = create(client)
    task = client.post("/api/v1/tasks", json=TASK).json()
    client.patch("/api/v1/tasks/" + str(task["id"]), json={"bucket": bucket})
    assert client.delete(BASE + "/" + str(category["id"])).status_code == 409
    assert (
        client.put(
            BASE + "/" + str(category["id"]), json={"name": "Renamed"}
        ).status_code
        == 200
    )
    assert client.get("/api/v1/tasks").json()["tasks"][0]["category"] == "Renamed"
    assert (
        client.post("/api/v1/tasks/" + str(task["id"]) + "/duplicate").json()[
            "category"
        ]
        == "Renamed"
    )


def test_all_task_write_paths_link_categories(client):
    register(client)
    task = client.post("/api/v1/dashboard/tasks", json=TASK).json()
    assert client.get(BASE + "/options").json()[0]["name"] == "Work"
    client.patch("/api/v1/tasks/" + str(task["id"]), json={"category": "New"})
    new = next(
        item for item in client.get(BASE + "/options").json() if item["name"] == "New"
    )
    assert client.delete(BASE + "/" + str(new["id"])).status_code == 409
    client.post(
        "/api/v1/tasks/bulk",
        json={"ids": [task["id"]], "changes": {"category": "Bulk"}},
    )
    assert client.delete(BASE + "/" + str(new["id"])).status_code == 200
    bulk = next(
        item for item in client.get(BASE + "/options").json() if item["name"] == "Bulk"
    )
    assert client.delete(BASE + "/" + str(bulk["id"])).status_code == 409
