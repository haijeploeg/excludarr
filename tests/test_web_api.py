import pytest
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
        # Setup also creates the key for list feeds, and later saves keep it.
        feed_key = client.get("/api/feed-key").json()["api_key"]
        assert len(feed_key) == 43 and feed_key not in response.text
        assert client.patch("/api/config", headers=headers, json=body).status_code == 409
        later = {
            "revision": response.json()["revision"],
            "patch": {"scheduler": {"timezone": "UTC"}},
        }
        response = client.patch("/api/config", headers=headers, json=later)
        assert client.get("/api/feed-key").json()["api_key"] == feed_key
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


def test_list_errors_name_the_problem(tmp_path):
    lists = {
        "movies": {"target": "radarr", "sources": ["s"], "when": {"streaming": "my_providers"}}
    }
    proxy = {"sources": {"s": {"type": "stevenlu"}}, "lists": lists}
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    doc = app.state.store.update(
        {"integrations": {"radarr": {"url": "http://radarr", "api_key": "key"}}}, "absent"
    )
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}

        def save(list_proxy):
            body = {"patch": {"list_proxy": list_proxy}, "revision": doc.revision}
            return client.patch("/api/config", headers=headers, json=body).json()["detail"]

        assert save(proxy) == "list_proxy.api_key is required to serve outgoing lists"
        proxy["api_key"] = "private-feed-key"
        assert "profile.providers is empty" in save(proxy)
        lists["movies"]["target"] = "sonarr"
        assert save(proxy) == "source media type does not match list target"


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


def test_storage_counts_each_library_disk_once(tmp_path, respx_mock):
    path = tmp_path / "excludarr.yml"
    path.write_text(
        "integrations:\n"
        "  radarr: {url: 'http://radarr:7878', api_key: k}\n"
        "  sonarr: {url: 'http://sonarr:8989', api_key: k}\n"
    )
    shared = {"path": "/media", "totalSpace": 1000, "freeSpace": 400}
    system = {"path": "/", "totalSpace": 50, "freeSpace": 5}
    for base, root in [
        ("http://radarr:7878", "/media/movies"),
        ("http://sonarr:8989", "/media/tv"),
    ]:
        # Free space moves between the two calls; it is still the same disk.
        seen = shared if "radarr" in base else {**shared, "freeSpace": 399}
        respx_mock.get(f"{base}/api/v3/diskspace").respond(200, json=[system, seen])
        respx_mock.get(f"{base}/api/v3/rootfolder").respond(200, json=[{"path": root}])
    app = create_app(path, start_runtime=False)
    with TestClient(app) as client:
        bootstrap(client, app)
        assert client.get("/api/storage").json() == {"total_bytes": 1000, "free_bytes": 400}
        respx_mock.get("http://radarr:7878/api/v3/diskspace").respond(500)
        assert client.get("/api/storage").json() == {"total_bytes": 0, "free_bytes": 0}


def test_schedule_next_lists_upcoming_runs_and_nulls_invalid_input(tmp_path):
    from datetime import UTC, datetime

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "scheduler": {"timezone": "Europe/Amsterdam"},
        },
        "absent",
    )
    with TestClient(app) as client:
        assert client.post("/api/schedule/next", json={"schedules": []}).status_code == 401
        headers = {"X-CSRF-Token": bootstrap(client, app)}

        def post(**body):
            return client.post("/api/schedule/next", headers=headers, json=body)

        result = post(schedules=["0 3 * * *", "nonsense", "0 0 30 2 *"]).json()["next"]
        runs = [datetime.fromisoformat(r) for r in result["0 3 * * *"]]
        assert len(runs) == 3 and runs == sorted(runs) and runs[0] > datetime.now(UTC)
        # 03:00 in the saved Amsterdam zone is 01:00 or 02:00 UTC, never 03:00.
        assert {r.hour for r in runs} <= {1, 2} and all(r.tzinfo for r in runs)
        assert result["nonsense"] is None and result["0 0 30 2 *"] is None
        utc = post(schedules=["0 3 * * *"], timezone="UTC").json()["next"]["0 3 * * *"]
        assert {datetime.fromisoformat(r).hour for r in utc} == {3}
        for zone in ("Mars/Olympus", "../etc/passwd", "Europe"):
            assert post(schedules=["0 3 * * *"], timezone=zone).json() == {
                "next": {"0 3 * * *": None}
            }
        assert post(schedules=["0 3 * * *"] * 201).status_code == 422


def _activity_app(tmp_path):
    from datetime import timedelta

    from excludarr.storage.repo import Repo

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "profile": {"providers": ["Netflix"]},
        },
        "absent",
    )
    repo = Repo(f"sqlite:///{tmp_path}/excludarr.db")
    day = timedelta(days=1)
    netflix = {"id": 8, "clear_name": "Netflix", "short_name": "nfx", "monetization_types": []}
    repo.cache_set("jw:providers:en_US", [netflix], day)
    for tmdb, offers in ((10, [[8, "FLATRATE", None]]), (30, [])):
        repo.cache_set(f"jw:match:v2:en_US:MOVIE:{tmdb}", f"tm{tmdb}", day)
        repo.cache_set(f"jw:offers:v2:tm{tmdb}", [[0, 0, offers]], day)
    proof = [
        {
            "condition": "streaming",
            "result": True,
            "observed": {"matched_offers": [{"provider_id": 8, "provider": "Netflix"}]},
        }
    ]
    repo.history_add(
        "r", "radarr:movie:1", "Still (2000)", "delete_files", 5, True, "", evidence=proof
    )
    repo.history_add("r", "radarr:movie:2", "Gone (2001)", "delete", 5, True, "", evidence=proof)
    repo.history_add("r", "radarr:movie:3", "Left (2002)", "unmonitor", 0, True, "")
    repo.history_add("r", "radarr:movie:4", "Mystery (2003)", "delete_files", 5, True, "")
    return app, repo


def _movie(movie_id, title, year, tmdb):
    return {"id": movie_id, "title": title, "year": year, "tmdbId": tmdb, "monitored": False}


MOVIES = [_movie(1, "Still", 2000, 10), _movie(3, "Left", 2002, 30), _movie(4, "Mystery", 2003, 40)]


def test_activity_status_is_three_valued(tmp_path, respx_mock, monkeypatch):
    from excludarr.clients import http

    monkeypatch.setattr(http, "_sleep", lambda seconds: None)
    app, _ = _activity_app(tmp_path)
    respx_mock.get("http://radarr/api/v3/tag").respond(json=[])
    movies = respx_mock.get("http://radarr/api/v3/movie").respond(json=MOVIES)
    respx_mock.post("https://apis.justwatch.com/graphql").respond(400)
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        records = client.get("/api/records/Activity").json()["items"]
        ids = {r["title"]: r["id"] for r in records}
        response = client.post(
            "/api/activity/status", headers=headers, json={"ids": list(ids.values())}
        )
        assert response.status_code == 200
        status = {s["id"]: s for s in response.json()["items"]}
        assert status[ids["Still (2000)"]] == {
            "id": ids["Still (2000)"],
            "was": ["Netflix"],
            "now": ["Netflix"],
            "restorable": True,
        }
        # Removed from Radarr: current availability is unknown, never "not streaming".
        gone = status[ids["Gone (2001)"]]
        assert (gone["was"], gone["now"], gone["restorable"]) == (["Netflix"], None, False)
        left = status[ids["Left (2002)"]]
        assert (left["was"], left["now"], left["restorable"]) == (None, [], True)
        # A failed JustWatch lookup stays unknown.
        assert status[ids["Mystery (2003)"]]["now"] is None

        # An unreachable Radarr makes everything unknown instead of failing the request.
        movies.respond(500, text="private-key at http://radarr")
        response = client.post(
            "/api/activity/status", headers=headers, json={"ids": [ids["Still (2000)"]]}
        )
        assert response.status_code == 200
        assert "private-key" not in response.text
        assert response.json()["items"][0] | {"was": None} == {
            "id": ids["Still (2000)"],
            "was": None,
            "now": None,
            "restorable": None,
        }
        too_many = {"ids": list(range(101))}
        assert (
            client.post("/api/activity/status", headers=headers, json=too_many).status_code == 422
        )


def test_activity_restore_confirms_locks_and_monitors(tmp_path, respx_mock, monkeypatch):
    import json

    from excludarr.clients import http
    from excludarr.locking import execution_lock

    monkeypatch.setattr(http, "_sleep", lambda seconds: None)
    app, repo = _activity_app(tmp_path)
    respx_mock.get("http://radarr/api/v3/tag").respond(json=[])
    respx_mock.get("http://radarr/api/v3/movie").respond(json=MOVIES)
    respx_mock.get("http://radarr/api/v3/movie/1").respond(json=MOVIES[0])
    update = respx_mock.put("http://radarr/api/v3/movie/1").respond(json={})
    search = respx_mock.post("http://radarr/api/v3/command").respond(json={})
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        ids = {r["title"]: r["id"] for r in client.get("/api/records/Activity").json()["items"]}

        def restore(title, **extra):
            body = {"id": ids[title], **extra}
            return client.post("/api/activity/restore", headers=headers, json=body)

        assert restore("Still (2000)").status_code == 422
        assert restore("Still (2000)", confirmed="yes").status_code == 422
        with execution_lock(f"sqlite:///{tmp_path}/excludarr.db"):
            assert restore("Still (2000)", confirmed=True).status_code == 422
        assert not update.called

        gone = restore("Gone (2001)", confirmed=True)
        assert gone.status_code == 422
        assert gone.json()["detail"] == "No longer in Radarr; add it there"
        missing = client.post(
            "/api/activity/restore", headers=headers, json={"id": 999, "confirmed": True}
        )
        assert missing.status_code == 409
        assert not update.called

        assert restore("Still (2000)", confirmed=True).status_code == 200
        assert json.loads(update.calls.last.request.content)["monitored"] is True
        assert json.loads(search.calls.last.request.content) == {
            "name": "MoviesSearch",
            "movieIds": [1],
        }
        latest = repo.history(1)[0]
        assert (latest.rule, latest.action, latest.ok) == ("Bring back", "monitor", True)

        # A failing Radarr is recorded and reported without leaking the key or URL.
        update.respond(500, text="private-key at http://radarr")
        failed = restore("Still (2000)", confirmed=True)
        assert failed.status_code == 422
        assert "private-key" not in failed.text and "http://radarr" not in failed.text
        latest = repo.history(1)[0]
        assert latest.ok is False
        assert "private-key" not in latest.detail and "http://radarr" not in latest.detail


def test_activity_adds_a_removed_title_again(tmp_path, respx_mock, monkeypatch):
    import json

    from excludarr.clients import http

    monkeypatch.setattr(http, "_sleep", lambda seconds: None)
    app, repo = _activity_app(tmp_path)
    movie = {
        "title": "Removed",
        "year": 2005,
        "tmdbId": 10,
        "rootFolderPath": "/movies",
        "path": "/movies/custom",
        "qualityProfileId": 4,
        "tags": [1, 9],
    }
    series = {
        "title": "Show",
        "year": 2010,
        "tvdbId": 77,
        "rootFolderPath": "/tv",
        "qualityProfileId": 4,
        "seasons": [
            {"seasonNumber": 1, "monitored": True},
            {"seasonNumber": 2, "monitored": False},
        ],
    }
    repo.history_add("r", "radarr:movie:5", "Removed (2005)", "delete", 5, True, "", restore=movie)
    repo.history_add("r", "sonarr:series:6", "Show (2010)", "delete", 5, True, "", restore=series)
    radarr = "http://radarr/api/v3"
    respx_mock.get(f"{radarr}/tag").respond(json=[{"id": 1, "label": "keep"}])
    library = respx_mock.get(f"{radarr}/movie").respond(json=[])
    folders = respx_mock.get(f"{radarr}/rootfolder").respond(json=[{"path": "/other"}])
    profiles = respx_mock.get(f"{radarr}/qualityprofile").respond(json=[{"id": 1}])
    add = respx_mock.post(f"{radarr}/movie").respond(json={"id": 50})
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}
        ids = {r["title"]: r["id"] for r in client.get("/api/records/Activity").json()["items"]}

        def status(title):
            body = {"ids": [ids[title]]}
            answer = client.post("/api/activity/status", headers=headers, json=body).json()
            return answer["items"][0]["now"], answer["items"][0]["restorable"]

        def restore(title, **extra):
            body = {"id": ids[title], "confirmed": True, **extra}
            return client.post("/api/activity/restore", headers=headers, json=body)

        # The stored ids still find current availability; without Sonarr a series is unknown.
        assert status("Removed (2005)") == (["Netflix"], True)
        assert status("Show (2010)")[1] is None

        assert restore("Removed (2005)", confirmed=False).status_code == 422
        assert "Root folder /movies" in restore("Removed (2005)").json()["detail"]
        folders.respond(json=[{"path": "/movies/"}])
        assert "quality profile" in restore("Removed (2005)").json()["detail"]
        profiles.respond(json=[{"id": 4}])
        assert not add.called

        assert restore("Removed (2005)").status_code == 200
        assert json.loads(add.calls.last.request.content) == movie | {
            "tags": [1],  # tag 9 no longer exists
            "monitored": True,
            "addOptions": {"searchForMovie": True},
        }
        latest = repo.history(1)[0]
        assert (latest.rule, latest.item_key, latest.ok) == ("Bring back", "radarr:movie:50", True)

        # Back under a new id: not offered and never added twice.
        library.respond(json=[_movie(50, "Removed", 2005, 10)])
        assert status("Removed (2005)")[1] is False
        assert "Already in Radarr" in restore("Removed (2005)").json()["detail"]
        assert add.call_count == 1

        library.respond(json=[])
        add.respond(400, text="private-key at http://radarr")
        failed = restore("Removed (2005)")
        assert failed.status_code == 422
        latest = repo.history(1)[0]
        assert latest.ok is False
        for text in (failed.text, latest.detail):
            assert "private-key" not in text and "http://radarr" not in text


@pytest.mark.parametrize("monitored, option", [(True, "skip"), (False, "all")])
def test_readding_a_series_keeps_its_monitored_seasons(tmp_path, monitored, option):
    from types import SimpleNamespace

    from excludarr.storage.repo import Repo
    from excludarr.web import service

    sent = []
    sonarr = SimpleNamespace(
        series=list,
        root_folders=lambda: ["/tv"],
        quality_profile_ids=lambda: {4},
        tags=dict,
        add_series=lambda body: sent.append(body) or {"id": 60},
    )
    repo = Repo(f"sqlite:///{tmp_path}/x.db")
    seasons = [{"seasonNumber": 1, "monitored": monitored}]
    fields = {"title": "Show", "tvdbId": 77, "rootFolderPath": "/tv", "qualityProfileId": 4}
    entry = SimpleNamespace(
        restore=fields | {"seasons": seasons}, item_key="sonarr:series:6", title="Show (2010)"
    )
    service._readd(None, repo, SimpleNamespace(sonarr=sonarr), entry, "Sonarr")
    assert sent[0]["seasons"] == seasons
    assert sent[0]["addOptions"] == {"monitor": option, "searchForMissingEpisodes": True}
    assert repo.history(1)[0].item_key == "sonarr:series:60"


def test_run_now_needs_an_active_previewed_rule_and_respects_the_grace_period(
    tmp_path, respx_mock, monkeypatch
):
    from excludarr.locking import execution_lock
    from excludarr.storage.repo import Repo

    movie = {
        "id": 1,
        "title": "Example",
        "year": 2020,
        "tmdbId": 11,
        "monitored": True,
        "hasFile": True,
        "sizeOnDisk": 100,
        "tags": [],
        "images": [],
    }
    respx_mock.get("http://radarr/api/v3/movie").respond(json=[movie])
    respx_mock.get("http://radarr/api/v3/tag").respond(json=[])
    respx_mock.get("http://radarr/api/v3/qualityprofile").respond(json=[])
    rule = {
        "name": "Waits",
        "target": "radarr",
        "action": "unmonitor",
        "grace_period": "14d",
        "when": {"has_file": True},
        "preview": False,
    }
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    doc = app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "rules": [
                rule,
                rule | {"name": "Preview", "preview": True},
                rule | {"name": "Paused", "enabled": False},
            ],
        },
        "absent",
    )
    repo = Repo(f"sqlite:///{tmp_path}/excludarr.db")
    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}

        def run(name="Waits", **extra):
            body = {"name": name, "revision": doc.revision, "confirmed": True} | extra
            return client.post("/api/rules/run", headers=headers, json=body)

        assert run().status_code == 409  # no preview yet
        preview = client.post("/api/preview", headers=headers, json={})
        assert preview.status_code == 200, preview.text
        assert run(confirmed=False).status_code == 422
        assert run(revision="old").status_code == 409
        assert run("Preview").status_code == 422
        assert run("Paused").status_code == 422
        assert run("Missing").status_code == 409
        with execution_lock(f"sqlite:///{tmp_path}/excludarr.db"):
            busy = run()
        assert busy.status_code == 409
        assert "Another run is active" in busy.json()["detail"]
        assert not repo.queue_all()

        response = run()
        assert response.status_code == 200, response.text
        assert response.json() == {"executed": 0, "queued": 1, "failed": 0, "warnings": 0}
        assert [(q.rule, q.item_key) for q in repo.queue_all()] == [("Waits", "radarr:movie:1")]
        assert run().status_code == 409  # one preview allows one run

        client.post("/api/preview", headers=headers, json={"rule": "Waits"})

        def fail(*args, **kwargs):
            raise RuntimeError("private-key")

        monkeypatch.setattr("excludarr.web.service.run_rule", fail)
        response = run()
        assert response.status_code == 422
        assert "Activity" in response.json()["detail"]
        assert "private-key" not in response.text


def test_queue_run_acts_on_selected_titles_only(tmp_path, respx_mock, monkeypatch):
    from datetime import UTC, datetime, timedelta

    from excludarr.actions import ActionResult
    from excludarr.locking import execution_lock
    from excludarr.storage.repo import Repo

    movies = [
        {"id": n, "title": f"M{n}", "year": 2020, "tmdbId": n, "monitored": n != 3,
         "hasFile": True, "sizeOnDisk": 100, "tags": [], "images": []}
        for n in (1, 2, 3)
    ]  # fmt: skip
    respx_mock.get("http://radarr/api/v3/movie").respond(json=movies)
    respx_mock.get("http://radarr/api/v3/tag").respond(json=[])
    respx_mock.get("http://radarr/api/v3/qualityprofile").respond(json=[])
    acted = []

    def fake_execute(rule, item, ctx):
        acted.append((rule.name, item.key))
        return ActionResult(True, 100, "done")

    monkeypatch.setattr("excludarr.engine.execute", fake_execute)
    rule = {
        "name": "Waits",
        "target": "radarr",
        "action": "delete_files",
        "grace_period": "14d",
        "when": {"monitored": True},
        "preview": False,
    }
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    doc = app.state.store.update(
        {
            "integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}},
            "rules": [rule, rule | {"name": "Paused", "enabled": False}],
        },
        "absent",
    )
    repo = Repo(f"sqlite:///{tmp_path}/excludarr.db")
    due = datetime.now(UTC) + timedelta(days=9)
    for n in (1, 2, 3):
        repo.queue_add("Waits", f"radarr:movie:{n}", f"M{n}", 100, due)
    repo.queue_add("Paused", "radarr:movie:1", "M1", 100, due)

    def pick(*ids, rule="Waits"):
        return [{"rule": rule, "item_key": f"radarr:movie:{n}"} for n in ids]

    with TestClient(app) as client:
        headers = {"X-CSRF-Token": bootstrap(client, app)}

        def run(items, **extra):
            body = {"items": items, "revision": doc.revision, "confirmed": True} | extra
            return client.post("/api/queue/run", headers=headers, json=body)

        for bad in ([], None, "x", [1], [{"rule": "Waits"}], [{"rule": [], "item_key": "x"}]):
            assert run(bad).status_code == 422
        assert run(pick(1), confirmed=False).status_code == 422
        assert run(pick(1), revision="old").status_code == 409
        assert run(pick(1, 9)).status_code == 409  # one is no longer queued
        assert run(pick(1, rule="Paused")).status_code == 422
        with execution_lock(f"sqlite:///{tmp_path}/excludarr.db"):
            assert run(pick(1)).status_code == 409
        assert acted == []

        response = run(pick(1, 3))
        assert response.status_code == 200, response.text
        assert response.json() == {
            "executed": 1, "failed": 0, "dropped": 1, "unknown": 0, "warnings": 0,
        }  # fmt: skip
        assert acted == [("Waits", "radarr:movie:1")]
        assert list(repo.queue_for("Waits")) == ["radarr:movie:2"]


def test_queue_posters_are_public_urls_and_survive_an_unreachable_arr(tmp_path, respx_mock):
    from datetime import UTC, datetime

    from excludarr.storage.repo import Repo

    def art(url):
        return [{"coverType": "fanart", "remoteUrl": "https://image.tmdb.org/f.jpg"}] + [
            {"coverType": "poster", "remoteUrl": url}
        ]

    respx_mock.get("http://radarr/api/v3/movie").respond(
        json=[
            {"id": 1, "images": art("https://image.tmdb.org/t/p/original/a.jpg")},
            {"id": 2, "images": art("http://radarr/a.jpg?apikey=private-key")},
        ]
    )
    series = respx_mock.get("http://sonarr/api/v3/series").respond(
        json=[{"id": 7, "images": art("https://artworks.thetvdb.com/s.jpg")}]
    )
    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {
            "integrations": {
                "radarr": {"url": "http://radarr", "api_key": "private-key"},
                "sonarr": {"url": "http://sonarr", "api_key": "private-key"},
            }
        },
        "absent",
    )
    repo = Repo(f"sqlite:///{tmp_path}/excludarr.db")
    for key in ("radarr:movie:1", "radarr:movie:2", "radarr:movie:3", "sonarr:season:7:2"):
        repo.queue_add("Waits", key, key, 100, datetime.now(UTC))
    movie = {"radarr:movie:1": "https://image.tmdb.org/t/p/original/a.jpg"}
    with TestClient(app) as client:
        bootstrap(client, app)
        assert client.get("/api/queue/posters").json()["posters"] == movie | {
            "sonarr:season:7:2": "https://artworks.thetvdb.com/s.jpg"
        }
        series.respond(status_code=401)
        assert client.get("/api/queue/posters").json()["posters"] == movie


def test_logs_are_incremental_redacted_and_need_a_session(tmp_path, caplog):
    import logging

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    app.state.store.update(
        {"integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}}}, "absent"
    )
    log = logging.getLogger("excludarr.test")
    with TestClient(app) as client, caplog.at_level("INFO", logger="excludarr"):
        assert client.get("/api/logs").status_code == 401
        bootstrap(client, app)
        log.info("first")
        first = client.get("/api/logs").json()["items"][-1]
        assert (first["level"], first["message"]) == ("INFO", "first")
        log.error("%s", "failed with private-key")
        (second,) = client.get(f"/api/logs?after={first['id']}").json()["items"]
        assert (second["level"], second["message"]) == ("ERROR", "failed with [redacted]")


def test_version_is_only_shown_after_sign_in(tmp_path):
    from excludarr import __version__

    app = create_app(tmp_path / "excludarr.yml", start_runtime=False)
    with TestClient(app) as client:
        assert client.get("/api/auth/status").json()["version"] is None
        bootstrap(client, app)
        assert client.get("/api/auth/status").json()["version"] == __version__
