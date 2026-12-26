from datetime import UTC, datetime

import pytest

from excludarr.config import Config
from excludarr.execution import execute_feed, execute_rules
from excludarr.facts import Clients, Context
from excludarr.locking import WorkBusy, execution_lock
from excludarr.storage.repo import Repo


def test_execution_guard_leaves_data_unchanged(tmp_path, sent):
    events = ["run_failed", "list_failed"]
    config = Config.model_validate(
        {
            "database": f"sqlite:///{tmp_path}/db",
            "integrations": {"radarr": {"url": "http://r", "api_key": "key"}},
            "notifications": {"d": {"apprise_url": "json://localhost/d", "events": events}},
        }
    )
    repo = Repo(config.database)
    ctx = Context(config, Clients(), repo, datetime.now(UTC))
    with execution_lock(config.database):
        with pytest.raises(WorkBusy):
            execute_rules(ctx, dry_run=False)
        with pytest.raises(WorkBusy):
            execute_feed(config, "movies", repo, ctx.now)
        assert execute_rules(ctx, dry_run=True) == []
    assert repo.history() == []
    assert sent == []  # a busy lock is not a failure


def test_clients_close_owned_transports():
    from types import SimpleNamespace

    from excludarr.clients.http import HttpClient

    http = HttpClient("test", "http://unused", {})
    clients = Clients(radarr=SimpleNamespace(http=http))
    clients.close()
    assert http._client.is_closed


def test_a_real_run_logs_start_and_result_per_rule(tmp_path, monkeypatch, caplog):
    from types import SimpleNamespace

    from excludarr.actions import ActionResult
    from excludarr.engine import RuleReport

    rule = SimpleNamespace(name="Movies", preview=False)
    report = RuleReport(rule, [1, 2, 3], {})
    report.executed = [(1, ActionResult(True, 5, "done")), (2, ActionResult(False, 0, "no"))]
    report.queued = [(3, None)]

    def fake_run(ctx, *, dry_run, on_rule_start=None, on_rule_complete=None):
        if on_rule_start:
            on_rule_start(rule)
            on_rule_complete(report)
        return [report]

    monkeypatch.setattr("excludarr.engine.run", fake_run)
    monkeypatch.setattr("excludarr.notifications.notify_run", lambda *a, **k: None)
    repo = Repo(f"sqlite:///{tmp_path}/db")
    ctx = SimpleNamespace(repo=repo, config=None)
    with caplog.at_level("INFO", logger="excludarr"):
        execute_rules(ctx, dry_run=True)
        assert caplog.messages == []
        execute_rules(ctx, dry_run=False)
    assert caplog.messages == [
        "Rule Movies started",
        "Rule Movies finished: 3 matched, 1 done, 1 failed, 1 added to the grace queue",
    ]
