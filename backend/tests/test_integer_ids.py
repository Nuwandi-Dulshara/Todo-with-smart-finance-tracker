from test_dashboard import TRANSACTION, register

TASKS = "/api/v1/tasks"
CATEGORIES = "/api/v1/task-categories"


def test_records_use_sequential_integer_ids(client):
    user = register(client)
    assert isinstance(user["id"], int)
    assert client.get("/api/v1/auth/me").json()["id"] == user["id"]
    first = client.post(CATEGORIES, json={"name": "First"}).json()
    second = client.post(CATEGORIES, json={"name": "Second"}).json()
    assert (first["id"], second["id"]) == (1, 2)
    task = client.post(TASKS, json={"title": "One", "category": "First"}).json()
    other = client.post(TASKS, json={"title": "Two", "category": "First"}).json()
    assert (task["id"], other["id"]) == (1, 2)
    transaction = client.post(
        "/api/v1/dashboard/transactions", json={**TRANSACTION, "taskId": task["id"]}
    ).json()
    assert transaction["id"] == 1 and transaction["taskId"] == 1


def test_subtasks_notes_and_history_get_integer_ids(client):
    register(client)
    first = client.post(TASKS, json={"title": "Base"}).json()
    task = client.post(
        TASKS,
        json={
            "title": "With checklist and notes",
            "dependencies": [first["id"]],
            "subtasks": [
                {"title": "A", "completed": True},
                {"title": "B", "completed": False},
            ],
            "notes": [{"content": "First note"}, {"content": "Second note"}],
        },
    ).json()
    assert [item["id"] for item in task["subtasks"]] == [1, 2]
    assert [item["id"] for item in task["notes"]] == [1, 2]
    assert all(isinstance(entry["id"], int) for entry in task["history"])
    assert task["dependencies"] == [first["id"]]
    duplicate = client.post(f"{TASKS}/{task['id']}/duplicate").json()
    assert [item["id"] for item in duplicate["subtasks"]] == [3, 4]
    assert all(not item["completed"] for item in duplicate["subtasks"])
    assert [item["id"] for item in duplicate["notes"]] == [3, 4]
    duplicate_ids = {"subtasks": [{"id": 1, "title": "A"}, {"id": 1, "title": "B"}]}
    assert client.patch(f"{TASKS}/{task['id']}", json=duplicate_ids).status_code == 422


def test_invalid_integer_ids_are_rejected_and_other_users_records_hidden(client):
    register(client)
    category = client.post(CATEGORIES, json={"name": "Mine"}).json()
    task = client.post(
        TASKS,
        json={"title": "Mine", "subtasks": [{"title": "Step"}]},
    ).json()
    for bad in ("0", "-1", "abc", "2147483648", "09ae283c-800b-442a-ac21-258d5652a72e"):
        assert client.get(f"{CATEGORIES}/{bad}").status_code == 422
        assert client.get(f"{TASKS}/{bad}").status_code == 422
        assert client.patch(f"{TASKS}/{bad}", json={"title": "X"}).status_code == 422
        assert client.delete(f"{TASKS}/{bad}").status_code == 422
    assert (
        client.post(
            f"{TASKS}/bulk", json={"ids": ["not-a-number"], "changes": {}}
        ).status_code
        == 422
    )
    client.cookies.clear()
    register(client, "intruder@example.com")
    assert client.get(f"{CATEGORIES}/{category['id']}").status_code == 404
    assert client.get(f"{TASKS}/{task['id']}").status_code == 404
    assert client.patch(f"{TASKS}/{task['id']}", json={"title": "X"}).status_code == 404
    assert (
        client.patch(
            f"{TASKS}/{task['id']}/subtasks/{task['subtasks'][0]['id']}",
            json={"completed": True},
        ).status_code
        == 404
    )
    assert client.delete(f"{TASKS}/{task['id']}").status_code == 404
    assert client.post(f"{TASKS}/{task['id']}/archive").status_code == 404
    assert (
        client.post(
            TASKS, json={"title": "X", "dependencies": [task["id"]]}
        ).status_code
        == 404
    )
    linked = client.post(
        "/api/v1/dashboard/transactions", json={**TRANSACTION, "taskId": task["id"]}
    )
    assert linked.status_code == 404
