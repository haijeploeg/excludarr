from fastapi.testclient import TestClient

from excludarr.web.app import create_app

PASSWORD = "a sufficiently long test password"


def bootstrap(client, app):
    code = app.state.auth.setup_code
    response = client.post("/api/auth/setup", json={"password": PASSWORD, "code": code})
    assert response.status_code == 200
    return response.json()["csrf"]


def test_setup_once_auth_cookie_and_csrf(tmp_path):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    with TestClient(app) as client:
        assert client.get("/api/config").status_code == 401
        assert client.get("/api/auth/status").json()["setup_required"]
        assert client.post("/api/auth/setup", json={"password": "short"}).status_code == 422
        guess = {"password": PASSWORD, "code": "guess"}
        assert client.post("/api/auth/setup", json=guess).status_code == 403
        assert client.get("/api/auth/status").json()["setup_required"]
        csrf = bootstrap(client, app)
        assert client.get("/api/config").json()["revision"] == "absent"
        again = {"password": PASSWORD, "code": app.state.auth.setup_code}
        assert client.post("/api/auth/setup", json=again).status_code == 409
        assert (
            client.patch("/api/config", json={"patch": {}, "revision": "absent"}).status_code == 403
        )
        assert client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf}).status_code == 200
        assert client.get("/api/config").status_code == 401
        assert client.post("/api/auth/login", json={"password": "wrong"}).status_code == 401
        response = client.post("/api/auth/login", json={"password": PASSWORD})
        assert response.status_code == 200
        assert "httponly" in response.headers["set-cookie"].lower()
        assert "samesite=strict" in response.headers["set-cookie"].lower()
    auth_file = tmp_path / "web-auth.json"
    assert PASSWORD not in auth_file.read_text()
    assert auth_file.stat().st_mode & 0o777 == 0o600


def test_origin_host_and_validation_do_not_leak(tmp_path):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    with TestClient(app) as client:
        assert client.get("/api/auth/status", headers={"Host": "evil.example"}).status_code == 400
        assert (
            client.post(
                "/api/auth/login",
                headers={"Origin": "https://evil.example"},
                json={"password": PASSWORD},
            ).status_code
            == 403
        )
        response = client.post("/api/auth/setup", json={"password": {"secret": "private-key"}})
        assert response.status_code == 422
        assert "private-key" not in response.text
        assert client.get("/api/config?apikey=feed-key").status_code == 401


def test_expiry_restart_and_rate_limit(tmp_path):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    with TestClient(app) as client:
        bootstrap(client, app)
        app.state.auth.sessions.clear()
        assert client.get("/api/config").status_code == 401
        for _ in range(10):
            assert client.post("/api/auth/login", json={"password": "wrong"}).status_code == 401
        assert client.post("/api/auth/login", json={"password": PASSWORD}).status_code == 429
    other = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    assert other.state.auth.path.exists()
    assert not other.state.auth.sessions


def test_password_change_revokes_other_sessions(tmp_path):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    auth_file = tmp_path / "web-auth.json"
    new = "another sufficiently long password"
    with TestClient(app) as client, TestClient(app) as other:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        assert other.post("/api/auth/login", json={"password": PASSWORD}).status_code == 200
        before = auth_file.read_bytes()
        wrong = {"current": "not the password", "new": new}
        assert client.post("/api/auth/password", headers=headers, json=wrong).status_code == 401
        short = {"current": PASSWORD, "new": "short"}
        assert client.post("/api/auth/password", headers=headers, json=short).status_code == 422
        assert auth_file.read_bytes() == before
        body = {"current": PASSWORD, "new": new}
        assert client.post("/api/auth/password", headers=headers, json=body).status_code == 200
        assert oct(auth_file.stat().st_mode & 0o777) == "0o600"
        assert client.get("/api/config").status_code != 401
        assert other.get("/api/config").status_code == 401
        assert other.post("/api/auth/login", json={"password": PASSWORD}).status_code == 401
        assert other.post("/api/auth/login", json={"password": new}).status_code == 200
