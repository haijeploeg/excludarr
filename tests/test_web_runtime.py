from threading import Event

from excludarr.config_store import ConfigStore
from excludarr.daemon import run_daemon
from excludarr.storage.repo import Repo
from excludarr.web.runtime import WebRuntime


def store_config(tmp_path):
    store = ConfigStore(tmp_path / "excludarr.yml")
    doc = store.update(
        {"integrations": {"radarr": {"url": "http://radarr", "api_key": "private-key"}}}, "absent"
    )
    return store, doc


def test_runtime_keeps_last_valid_and_requires_restart_for_database(tmp_path):
    store, doc = store_config(tmp_path)
    runtime = WebRuntime(store)
    initial = runtime.latest()
    assert runtime.status()["active_revision"] == doc.revision
    changed = store.update({"profile": {"locale": "nl_NL"}}, doc.revision)
    assert runtime.status()["pending"]
    assert runtime.latest().profile.locale == "nl_NL"
    store.update({"database": f"sqlite:///{tmp_path}/other.db"}, changed.revision)
    assert runtime.latest().profile.locale == "nl_NL"
    assert runtime.status()["restart_required"]
    store.path.write_text("invalid: [")
    assert runtime.latest().profile.locale == "nl_NL"
    assert "private-key" not in str(runtime.status())
    assert initial.profile.locale == "en_US"


def test_web_daemon_allows_idle_and_adopts_config(tmp_path):
    store, doc = store_config(tmp_path)
    config, _ = store.load_runtime()
    next_doc = store.update({"scheduler": {"timezone": "Europe/Amsterdam"}}, doc.revision)
    replacement, _ = store.load_runtime()
    repo = Repo(f"sqlite:///{tmp_path}/test.db")
    stop = Event()

    def latest():
        stop.set()
        return replacement

    run_daemon(
        config, repo, host="127.0.0.1", port=0, stop=stop, get_config=latest, serve_http=False
    )
    assert repo.scheduler_status()["daemon"]["timezone"] == "Europe/Amsterdam"
    assert next_doc.revision != doc.revision


def test_reconfigure_preserves_unchanged_pending_jobs(tmp_path):
    from datetime import UTC, datetime, timedelta

    from excludarr.jobs import JobSpec, Planner

    now = datetime(2026, 11, 14, tzinfo=UTC)
    spec = JobSpec(("rule", "one"), "* * * * *", 0)
    planner = Planner([spec], "UTC", now, {})
    planner.poll(now + timedelta(minutes=1))
    due = planner.snapshot()[0]["pending_due"]
    planner.reconfigure(
        [JobSpec(spec.key, spec.schedule, 2)], "UTC", now + timedelta(minutes=5), {}
    )
    assert planner.take_batch(now + timedelta(minutes=5))[0].due == due
    planner.reconfigure([], "UTC", now + timedelta(minutes=5), {})
    assert not planner.snapshot()


def test_configuration_is_not_adopted_during_running_batch(tmp_path, monkeypatch):
    from datetime import UTC, datetime, timedelta
    from threading import Thread

    from excludarr.daemon import BatchResult

    store, doc = store_config(tmp_path)
    store.update(
        {
            "rules": [
                {
                    "name": "one",
                    "target": "radarr",
                    "action": "unmonitor",
                    "when": {"has_file": True},
                    "schedule": "* * * * *",
                }
            ]
        },
        doc.revision,
    )
    original, _ = store.load_runtime()
    replacement = original.model_copy(update={"rules": []})
    repo = Repo(f"sqlite:///{tmp_path}/test.db")
    started, release, adopted, stop = Event(), Event(), Event(), Event()
    current = [original]
    now = datetime(2026, 11, 14, tzinfo=UTC)
    ticks = iter([now] + [now + timedelta(minutes=1)] * 1000)

    def latest():
        if current[0] is replacement:
            adopted.set()
        return current[0]

    def work(config, repo, instance, jobs, stop, clock, **callbacks):
        assert config is original
        started.set()
        assert release.wait(5)
        for job in jobs:
            callbacks["on_start"](job.key)
            callbacks["on_complete"](job.key, clock())
        return BatchResult(completed={job.key: "success" for job in jobs})

    monkeypatch.setattr("excludarr.daemon.execute_batch", work)
    errors = []

    def run():
        try:
            run_daemon(
                original,
                repo,
                host="127.0.0.1",
                port=0,
                stop=stop,
                now=lambda: next(ticks),
                get_config=latest,
                serve_http=False,
            )
        except Exception as error:  # noqa: BLE001 - surface any worker error in the test thread
            errors.append(error)

    thread = Thread(target=run)
    thread.start()
    try:
        assert started.wait(3)
        current[0] = replacement
        assert not adopted.wait(1.2)
        release.set()
        assert adopted.wait(3)
    finally:
        stop.set()
        release.set()
        thread.join(5)
    assert not thread.is_alive()
    assert not errors
