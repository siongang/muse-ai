def test_chat_routes_are_unavailable(app_client):
    client, _ = app_client
    routes = {
        "/api/chat/sessions": "POST",
        "/api/chat/message": "POST",
        "/api/chat/message-with-upload": "POST",
        "/api/chat/sessions/00000000-0000-0000-0000-000000000000/history": "GET",
    }
    for path, method in routes.items():
        assert client.request(method, path).status_code == 404
    assert not any(path.startswith("/api/chat/") for path in client.get("/openapi.json").json()["paths"])


def test_project_mixer_sessions_still_accept_saves(app_client):
    client, _ = app_client
    project = client.post("/api/projects", json={"name": "Practice"})
    assert project.status_code == 201
    path = f"/api/projects/{project.json()['id']}/sessions"
    saved = client.post(path, json={"name": "Backing mix", "tracks": [], "masterGain": 0.75})
    assert saved.status_code == 201
    reopened = client.get(f"{path}/{saved.json()['id']}")
    assert reopened.status_code == 200
    assert reopened.json()["name"] == "Backing mix"
