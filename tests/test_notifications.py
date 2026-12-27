import logging
from datetime import UTC, datetime, timedelta

import pytest

from excludarr import notifications
from excludarr.actions import ActionResult
from excludarr.clients.http import IntegrationError
from excludarr.config import Config, ConfigError, NotificationChannel
from excludarr.engine import Match, RuleReport
from excludarr.items import MediaItem

NOW = datetime(2026, 1, 1, tzinfo=UTC)


def config(minimal_cfg, channels=None, rules=("r",)):
    return Config.model_validate(
        {
            **minimal_cfg,
            "rules": [
                {
                    "name": n,
                    "target": "radarr",
                    "action": "delete",
                    "preview": False,
                    "when": {"monitored": True},
                }
                for n in rules
            ],
            "notifications": channels
            or {"d": {"apprise_url": "json://localhost/d", "events": list(notifications.EVENTS)}},
        }
    )


def item(i, title=None):
    t = title or f"Movie {i}"
    return MediaItem(
        key=f"radarr:movie:{i}", kind="movie", title=t, base_title=t, arr_id=i, size_bytes=10**9
    )


def report(cfg, rule="r", **kw):
    r = next(x for x in cfg.rules if x.name == rule)
    return RuleReport(rule=r, matches=[], condition_counts={}, **kw)


def queued(cfg, n, rule="r", start=1):
    due = NOW + timedelta(days=7)
    r = next(x for x in cfg.rules if x.name == rule)
    return [(Match(r, item(i), []), due) for i in range(start, start + n)]


def test_run_messages_per_event(minimal_cfg):
    cfg = config(minimal_cfg)
    r = cfg.rules[0]
    executed = [
        (Match(r, item(10, "Done"), []), ActionResult(True, 10**9, "done")),
        (Match(r, item(11, "Broken"), []), ActionResult(False, 0, "radarr said no")),
        (
            Match(r, item(12, "Half"), []),
            ActionResult(True, 10**9, "done", ["plex: refresh failed"]),
        ),
    ]
    rep = report(cfg, queued=queued(cfg, 2), executed=executed, dropped=["Old"])
    msgs = notifications.run_messages([rep])
    assert msgs["leaving_soon"][0] == "Excludarr: 2 titles leaving soon"
    assert "2026-01-08" in msgs["leaving_soon"][1] and "Movie 1" in msgs["leaving_soon"][1]
    # A failed cleanup step does not make the action itself a failure.
    assert msgs["action_done"][0] == "Excludarr: 2 actions done"
    assert "Done" in msgs["action_done"][1] and "Half" in msgs["action_done"][1]
    assert "1.86 GB freed" in msgs["action_done"][1]
    assert msgs["action_failed"][0] == "Excludarr: 1 actions failed, 1 cleanup warnings"
    failed, cleanup = msgs["action_failed"][1].split("\n\n")
    assert "radarr said no" in failed and "Half" not in failed
    assert "action done, cleanup failed" in cleanup and "Half: plex: refresh failed" in cleanup
    assert msgs["left_queue"][0] == "Excludarr: 1 titles left the queue"
    assert "Old" in msgs["left_queue"][1] and "no longer matches" in msgs["left_queue"][1]


def test_preview_rule_and_empty_report_produce_nothing(minimal_cfg):
    cfg = config(minimal_cfg)
    preview = report(cfg, queued=queued(cfg, 2))
    preview.rule = preview.rule.model_copy(update={"preview": True})
    assert notifications.run_messages([preview, report(cfg)]) == {}


def test_warnings_are_not_reported_as_failed_actions(minimal_cfg):
    cfg = config(minimal_cfg)
    msgs = notifications.run_messages([report(cfg, warnings=["Leaving Soon update failed"])])
    assert msgs["action_failed"][0] == "Excludarr: 1 cleanup warnings"
    assert "Leaving Soon update failed" in msgs["action_failed"][1]
    assert "(Leaving Soon collection not updated)" in msgs["action_failed"][1]
    assert "action done" not in msgs["action_failed"][1]


def test_cap_is_per_rule_and_total_in_title(minimal_cfg):
    cfg = config(minimal_cfg, rules=("a", "b"))
    reports = [
        report(cfg, "a", queued=queued(cfg, 12, "a")),
        report(cfg, "b", queued=queued(cfg, 3, "b", start=100)),
    ]
    title, body = notifications.run_messages(reports)["leaving_soon"]
    assert title == "Excludarr: 15 titles leaving soon"
    assert "Movie 10" in body and "Movie 11" not in body and "…and 2 more" in body
    assert all(f"Movie {i}" in body for i in (100, 101, 102))


def test_disabled_and_unsubscribed_channels_get_nothing(minimal_cfg, sent):
    cfg = config(
        minimal_cfg,
        {
            "on": {"apprise_url": "json://localhost/on", "events": ["leaving_soon"]},
            "off": {
                "apprise_url": "json://localhost/off",
                "events": ["leaving_soon"],
                "enabled": False,
            },
            "mute": {"apprise_url": "json://localhost/mute"},
        },
    )
    notifications.deliver(cfg, "leaving_soon", ("t", "b"))
    notifications.deliver(cfg, "run_failed", ("t", "b"))
    assert [url for url, _, _ in sent] == ["json://localhost/on"]


def test_delivery_failure_is_logged_redacted(minimal_cfg, monkeypatch, caplog):
    cfg = config(
        minimal_cfg,
        {
            "bad": {"apprise_url": "json://secret-host/tok", "events": ["run_failed"]},
            "good": {"apprise_url": "json://localhost/good", "events": ["run_failed"]},
        },
    )
    delivered = []

    def send(url, title, body):
        if "secret-host" in url:
            raise RuntimeError(f"POST {url} failed")
        delivered.append(url)

    monkeypatch.setattr(notifications, "_send", send)
    with caplog.at_level(logging.WARNING):
        notifications.deliver(cfg, "run_failed", ("t", "b"))
    assert delivered == ["json://localhost/good"]
    assert "bad" in caplog.text and "secret-host" not in caplog.text


def test_notify_run_adds_run_failed_after_completed_rules(minimal_cfg, sent):
    cfg = config(minimal_cfg)
    error = IntegrationError("radarr", "down", None)
    notifications.notify_run(cfg, [report(cfg, queued=queued(cfg, 1))], error=error)
    assert [t for _, t, _ in sent] == [
        "Excludarr: 1 titles leaving soon",
        "Excludarr: run failed",
    ]
    assert "down" in sent[1][2]


def test_other_messages(minimal_cfg):
    assert notifications.run_failed_message("boom")[0] == "Excludarr: run failed"
    title, body = notifications.list_failed_message("movies", "source down")
    assert title == "Excludarr: list refresh failed" and "movies" in body
    title, body = notifications.rescued_message("r", "Alien")
    assert title == "Excludarr: 1 title left the queue" and "Alien (rescued)" in body


def test_send_test_raises_config_error(monkeypatch):
    def fail(url, title, body):
        raise RuntimeError("nope")

    monkeypatch.setattr(notifications, "_send", fail)
    channel = NotificationChannel(apprise_url="json://localhost/x")
    with pytest.raises(ConfigError, match="Notification failed; check the Apprise URL"):
        notifications.send_test(channel)


def test_invalid_apprise_url_never_logs_the_token(minimal_cfg, caplog):
    with caplog.at_level(logging.DEBUG), pytest.raises((ValueError, ConfigError)):
        config(minimal_cfg, {"d": {"apprise_url": "discrod://1234567/SECRETTOKENxyz"}})
    assert "SECRETTOKENxyz" not in caplog.text


def test_delivered_bodies_are_redacted(minimal_cfg, sent):
    cfg = config(minimal_cfg)
    notifications.deliver(cfg, "action_failed", ("t", "Movie 1: 401 from http://radarr:7878"))
    assert "radarr:7878" not in sent[0][2]
