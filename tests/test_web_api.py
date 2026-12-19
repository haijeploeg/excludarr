from fastapi.testclient import TestClient

from excludarr.web.app import create_app
from tests.test_web_auth import bootstrap


def test_real_config_setup_conflict_and_secret_redaction(tmp_path):
    path = tmp_path / "excludarr.yml"
    app = create_app(path, start_runtime=False)
    with TestClient(app) as client:
        csrf = bootstrap(client, app)
        headers = {"X-CSRF-Token": csrf}
        body = {
            "revision": "absent",
            "patch": {
                "integrations": {"radarr": {"url": "http://radarr:7878", "api_key": "private-key"}}
            },
        }
        response = client.patch("/api/config", headers=headers, json=body)
        assert response.status_code == 200
        assert "private-key" not in response.text
        assert "private-key" not in client.get("/api/config").text
        assert client.patch("/api/config", headers=headers, json=body).status_code == 409
        before = path.read_bytes()
        response = client.patch(
            "/api/config",
            headers=headers,
            json={
                "revision": response.json()["revision"],
                "patch": {"integrations": {"radarr": None}},
            },
        )
        assert response.status_code == 422
        assert path.read_bytes() == before


def test_web_command_allows_missing_config(tmp_path, monkeypatch):
    from typer.testing import CliRunner

    from excludarr.cli import app

    captured = {}
    monkeypatch.setattr(
        "uvicorn.run", lambda application, **kw: captured.update(app=application, **kw)
    )
    result = CliRunner().invoke(app, ["--config", str(tmp_path / "new.yml"), "web"])
    assert result.exit_code == 0, result.output
    assert captured["host"] == "127.0.0.1"
    assert captured["port"] == 8484
    assert captured["access_log"] is False
    assert "setup token" not in result.output.lower()


def test_web_command_reads_allowed_hosts_from_environment(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient as Client
    from typer.testing import CliRunner

    from excludarr.cli import app

    captured = {}
    monkeypatch.setattr("uvicorn.run", lambda application, **kw: captured.update(app=application))
    monkeypatch.setenv("EXCLUDARR_ALLOWED_HOSTS", "nas.local 192.168.1.10")
    result = CliRunner().invoke(app, ["--config", str(tmp_path / "new.yml"), "web"])
    assert result.exit_code == 0, result.output
    for host, status in [("nas.local", 200), ("192.168.1.10", 200), ("evil.example", 400)]:
        response = Client(captured["app"], base_url=f"http://{host}").get("/api/auth/status")
        assert response.status_code == status


def test_connection_check_is_read_only_and_redacted(tmp_path, respx_mock):
    import httpx

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        route = respx_mock.get("http://radarr:7878/api/v3/system/status").mock(
            return_value=httpx.Response(200, json={"version": "6"})
        )
        response = client.post(
            "/api/integrations/radarr/test",
            headers=headers,
            json={"url": "http://radarr:7878", "api_key": "private-key"},
        )
        assert response.status_code == 200
        assert response.json()["connected"]
        assert route.calls[0].request.headers["X-Api-Key"] == "private-key"
        assert not (tmp_path / "excludarr.yml").exists()
        route.mock(return_value=httpx.Response(401, text="private-key"))
        response = client.post(
            "/api/integrations/radarr/test",
            headers=headers,
            json={"url": "http://radarr:7878", "api_key": "private-key"},
        )
        assert response.status_code == 422
        assert "private-key" not in response.text


def test_activation_requires_current_successful_preview(tmp_path, monkeypatch):
    from excludarr import reporting

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        patch = {
            "integrations": {"radarr": {"url": "http://radarr:7878", "api_key": "private-key"}},
            "rules": [
                {
                    "name": "Test rule",
                    "target": "radarr",
                    "action": "unmonitor",
                    "when": {"has_file": True},
                }
            ],
        }
        doc = client.patch(
            "/api/config", headers=headers, json={"revision": "absent", "patch": patch}
        ).json()
        body = {"name": "Test rule", "revision": doc["revision"], "confirmed": True}
        assert client.post("/api/rules/activate", headers=headers, json=body).status_code == 409
        monkeypatch.setattr(
            "excludarr.web.service.preview",
            lambda *a, **kw: reporting.run_document([], dry_run=True, diagnostics=True),
        )
        assert (
            client.post("/api/preview", headers=headers, json={"rule": "Test rule"}).status_code
            == 200
        )
        result = client.post("/api/rules/activate", headers=headers, json=body)
        assert result.status_code == 200
        assert result.json()["data"]["rules"][0]["preview"] is False
        assert client.post("/api/rules/activate", headers=headers, json=body).status_code == 409


def test_rescue_and_records_use_real_repository(tmp_path, monkeypatch):
    from datetime import UTC, datetime, timedelta

    from excludarr import notifications
    from excludarr.locking import execution_lock
    from excludarr.storage.repo import Repo

    sent = []

    def send_outside_lock(url, title, body):
        with execution_lock(f"sqlite:///{tmp_path}/excludarr.db"):  # WorkBusy if still held
            sent.append((url, title, body))

    monkeypatch.setattr(notifications, "_send", send_outside_lock)

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    channel = {"apprise_url": "json://localhost/d", "events": ["left_queue"]}
    app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "notifications": {"d": channel},
        },
        "absent",
    )
    repo = Repo(f"sqlite:///{tmp_path}/excludarr.db")
    now = datetime.now(UTC)
    repo.queue_add("gone-rule", "radarr:movie:1", "Example", 100, now + timedelta(days=1))
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        assert len(client.get("/api/records/Grace%20queue").json()["items"]) == 1
        response = client.post(
            "/api/rescue",
            headers=headers,
            json={"rule": "gone-rule", "item_key": "radarr:movie:1", "forever": True},
        )
        assert response.status_code == 200
        assert not repo.queue_all()
        assert repo.exceptions_for("gone-rule") == {"radarr:movie:1"}
        assert [t for _, t, _ in sent] == ["Excludarr: 1 title left the queue"]
        assert (
            client.post(
                "/api/rescue",
                headers=headers,
                json={"rule": "gone-rule", "item_key": "radarr:movie:1", "forever": True},
            ).status_code
            == 409
        )


def test_stats_aggregate_successful_history(tmp_path, monkeypatch):
    from datetime import UTC, datetime

    from excludarr.storage import repo as storage
    from excludarr.storage.repo import Repo

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "scheduler": {"timezone": "Pacific/Auckland"},
        },
        "absent",
    )
    repo = Repo(f"sqlite:///{tmp_path}/excludarr.db")

    def streaming(*names):
        offers = [
            {"provider_id": i, "type": "FLATRATE", "provider": n} for i, n in enumerate(names)
        ]
        return [{"condition": "streaming", "result": True, "observed": {"matched_offers": offers}}]

    def add(at, rule, key, action, freed, ok=True, evidence=None):
        monkeypatch.setattr(storage, "_now", lambda: at)
        repo.history_add(rule, key, key, action, freed, ok, "", evidence=evidence)

    add(
        datetime(2026, 3, 10, tzinfo=UTC),
        "Streamed",
        "m:1",
        "delete",
        100,
        evidence=streaming("Netflix"),
    )
    # Two offers of one provider count once; a second provider counts as well.
    add(
        datetime(2026, 3, 11, tzinfo=UTC),
        "Streamed",
        "m:2",
        "delete",
        50,
        evidence=streaming("Netflix", "Netflix", "Disney Plus"),
    )
    # 23:00 UTC on the last of February is already March in Auckland.
    add(datetime(2026, 2, 28, 23, tzinfo=UTC), "Old", "m:3", "unmonitor", 0)
    add(datetime(2026, 1, 5, tzinfo=UTC), "Old", "m:4", "delete_files", 30)
    add(datetime(2024, 1, 5, tzinfo=UTC), "Old", "m:5", "delete_files", 7)  # before the 12 months
    add(datetime(2026, 3, 12, tzinfo=UTC), "Streamed", "m:6", "delete", 999, ok=False)
    monkeypatch.setattr(storage, "_now", lambda: datetime(2026, 3, 15, 12, tzinfo=UTC))

    with TestClient(app) as client:
        bootstrap(client, app)
        stats = client.get("/api/stats").json()

    assert stats["total"] == {"freed_bytes": 187, "actions": 5}
    months = {m["month"]: (m["freed_bytes"], m["actions"]) for m in stats["months"]}
    assert list(months) == [f"2025-{m:02d}" for m in range(4, 13)] + [
        "2026-01",
        "2026-02",
        "2026-03",
    ]
    assert months["2026-03"] == (150, 3)
    assert months["2026-02"] == (0, 0)
    assert months["2026-01"] == (30, 1)
    assert months["2025-07"] == (0, 0)
    assert stats["actions"] == [
        {"action": "delete", "count": 2, "freed_bytes": 150},
        {"action": "delete_files", "count": 2, "freed_bytes": 37},
        {"action": "unmonitor", "count": 1, "freed_bytes": 0},
    ]
    assert stats["providers"] == [
        {"provider": "Netflix", "titles": 2, "freed_bytes": 150},
        {"provider": "Disney Plus", "titles": 1, "freed_bytes": 50},
    ]
    assert stats["unattributed"] == {"titles": 3, "freed_bytes": 37}
    assert stats["rules"] == [
        {"rule": "Streamed", "count": 2, "freed_bytes": 150},
        {"rule": "Old", "count": 3, "freed_bytes": 37},
    ]


def test_storage_apis_keep_active_database_until_restart(tmp_path):
    from datetime import UTC, datetime, timedelta

    from excludarr.storage.repo import Repo

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    store = app.state.store
    doc = store.update(
        {"integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}}}, "absent"
    )
    app.state.runtime.latest()
    repo = Repo(f"sqlite:///{tmp_path}/excludarr.db")
    repo.queue_add("r", "radarr:movie:1", "Queued", 100, datetime.now(UTC) + timedelta(days=1))
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        response = client.patch(
            "/api/config",
            headers=headers,
            json={
                "revision": doc.revision,
                "patch": {"database": f"sqlite:///{tmp_path}/other.db"},
            },
        )
        assert response.status_code == 409
        store.update({"database": f"sqlite:///{tmp_path}/other.db"}, doc.revision)
        assert app.state.runtime.latest() is not None
        assert app.state.runtime.status()["restart_required"]
        assert len(client.get("/api/records/Grace%20queue").json()["items"]) == 1


def test_invalid_config_returns_safe_field_locations(tmp_path):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        response = client.patch(
            "/api/config",
            headers=headers,
            json={
                "revision": "absent",
                "patch": {
                    "integrations": {"radarr": {"url": "invalid-url", "api_key": "private-key"}}
                },
            },
        )
        assert response.status_code == 422
        assert response.json()["code"] == "config_invalid"
        assert "integrations.radarr.url" in response.json()["fields"]
        assert "private-key" not in response.text


def test_seerr_probe_checks_authenticated_api_not_public_status(tmp_path, respx_mock):
    import httpx

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    respx_mock.get("http://seerr:5055/api/v1/status").mock(
        return_value=httpx.Response(200, json={"version": "1"})
    )
    respx_mock.get("http://seerr:5055/api/v1/request").mock(
        return_value=httpx.Response(401, json={"error": "bad key"})
    )
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        response = client.post(
            "/api/integrations/seerr/test",
            headers=headers,
            json={"url": "http://seerr:5055", "api_key": "wrong-key"},
        )
        assert response.status_code == 422


def test_list_contents_show_included_and_excluded_titles(tmp_path, respx_mock):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "list_proxy": {
                "api_key": "feed-secret",
                "sources": {"s": {"type": "stevenlu"}},
                "lists": {
                    "movies": {
                        "target": "radarr",
                        "sources": ["s"],
                        "when": {"year": {"max": 1999}},
                        "on_unknown": "exclude",
                    }
                },
            },
        },
        "absent",
    )
    respx_mock.get("https://s3.amazonaws.com/popular-movies/movies.json").respond(
        200, json=[{"title": "Unknown year", "imdb_id": "tt1"}]
    )
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        assert client.get("/api/lists/movies").json()["items"] == []
        assert client.post(
            "/api/lists/refresh", headers=headers, json={"name": "movies"}
        ).is_success
        body = client.get("/api/lists/movies").json()
        assert body["refreshed_at"] and body["error"] is None
        assert body["summary"] == {"included": 0, "excluded": 1}
        [item] = body["items"]
        assert (item["title"], item["decision"], item["unknown"]) == (
            "Unknown year",
            "excluded",
            True,
        )
        assert "feed-secret" not in str(body)
        assert client.get("/api/lists/nope").status_code == 404
        # Radarr fetches feeds by Docker service name: only the key guards feeds.
        docker = {"Host": "excludarr:8484"}
        assert client.get("/lists/movies?apikey=feed-secret", headers=docker).status_code == 200
        assert client.get("/lists/movies?apikey=wrong", headers=docker).status_code == 401
        assert client.get("/api/auth/status", headers=docker).status_code == 400


def test_list_key_reveal_requires_session_and_reports_source(tmp_path):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    doc = app.state.store.update(
        {"integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}}}, "absent"
    )
    with TestClient(app) as client:
        assert client.get("/api/feed-key").status_code == 401
        bootstrap(client, app)
        assert client.get("/api/feed-key").status_code == 404
        app.state.store.update(
            {"list_proxy": {"api_key": "feed-secret", "sources": {}, "lists": {}}}, doc.revision
        )
        assert client.get("/api/feed-key").json() == {"api_key": "feed-secret", "source": "file"}
        assert "feed-secret" not in client.get("/api/config").text
        assert "private-key" not in client.get("/api/feed-key").text


def test_add_exception_for_existing_rule_only(tmp_path):
    from excludarr.storage.repo import Repo

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "rules": [
                {
                    "name": "streamed",
                    "target": "radarr",
                    "when": {"monitored": True},
                    "action": "unmonitor",
                }
            ],
        },
        "absent",
    )
    repo = Repo(f"sqlite:///{tmp_path}/excludarr.db")
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        body = {"rule": "streamed", "item_key": "radarr:movie:1", "title": "Example"}
        assert client.post("/api/exceptions/add", headers=headers, json=body).status_code == 200
        assert repo.exceptions_for("streamed") == {"radarr:movie:1"}
        unknown = {**body, "rule": "gone"}
        assert client.post("/api/exceptions/add", headers=headers, json=unknown).status_code == 422
        bad = {**body, "item_key": 5}
        assert client.post("/api/exceptions/add", headers=headers, json=bad).status_code == 422
        assert repo.exceptions_for("gone") == set()
        everywhere = {**body, "rule": "*", "item_key": "radarr:movie:2"}
        assert client.post("/api/exceptions/add", headers=headers, json=everywhere).is_success
        assert repo.exceptions_for("any-future-rule") == {"radarr:movie:2"}


def test_list_refresh_failure_notifies(tmp_path, respx_mock, sent):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "list_proxy": {
                "api_key": "feed-secret",
                "sources": {"s": {"type": "stevenlu"}},
                "lists": {
                    "movies": {
                        "target": "radarr",
                        "sources": ["s"],
                        "when": {"year": {"max": 1999}},
                    }
                },
            },
            "notifications": {
                "d": {"apprise_url": "json://localhost/d", "events": ["list_failed"]}
            },
        },
        "absent",
    )
    respx_mock.get("https://s3.amazonaws.com/popular-movies/movies.json").respond(500)
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        response = client.post("/api/lists/refresh", headers=headers, json={"name": "movies"})
        assert response.status_code == 422
    assert [t for _, t, _ in sent] == ["Excludarr: list refresh failed"]
    assert "movies" in sent[0][2] and "feed-secret" not in sent[0][2]


def test_notification_test_endpoint_uses_stored_url(tmp_path, sent):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "notifications": {"d": {"apprise_url": "json://stored-host/x"}},
        },
        "absent",
    )
    with TestClient(app) as client:
        assert client.post("/api/notifications/test", json={"id": "d"}).status_code == 401
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        response = client.post(
            "/api/notifications/test", headers=headers, json={"id": "d", "events": []}
        )
        assert response.status_code == 200 and response.json() == {"delivered": True}
        assert sent[0][0] == "json://stored-host/x" and "stored-host" not in response.text
        response = client.post(
            "/api/notifications/test",
            headers=headers,
            json={"id": "new", "apprise_url": "nope://secret-draft"},
        )
        assert response.status_code == 422 and "secret-draft" not in response.text
        assert response.json()["detail"] == "Notification failed; check the Apprise URL"


def test_sources_only_list_proxy_has_no_feed_key(tmp_path):
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "list_proxy": {"sources": {"s": {"type": "stevenlu"}}},
        },
        "absent",
    )
    with TestClient(app) as client:
        bootstrap(client, app)
        assert client.get("/api/feed-key").status_code == 404
        assert client.get("/lists/movies?apikey=None").status_code == 401


def test_connection_check_never_sends_stored_secret_elsewhere(tmp_path, respx_mock, monkeypatch):
    monkeypatch.setenv("OTHER_SECRET", "env-secret")
    config = tmp_path / "excludarr.yml"
    config.write_text(
        "integrations:\n  radarr:\n    url: http://radarr:7878\n    api_key: stored-key\n"
    )
    app = create_app(config, start_runtime=False)
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        for url in ("http://attacker:7878", "http://radarr:7878/${OTHER_SECRET}"):
            response = client.post(
                "/api/integrations/radarr/test", headers=headers, json={"url": url}
            )
            assert response.status_code == 422
        assert not respx_mock.calls
