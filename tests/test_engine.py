from datetime import UTC, datetime, timedelta

import pytest

from excludarr import engine
from excludarr.actions import ActionResult
from excludarr.clients.plex import PlexItem
from excludarr.config import Config
from excludarr.facts import Clients, Context
from excludarr.items import MediaItem
from excludarr.storage.repo import Repo

NOW = datetime(2026, 1, 1, tzinfo=UTC)


class FakePlex:
    def __init__(self):
        self.calls = []

    def add_to_collection(self, item, name):
        self.calls.append(("add", item.rating_key, name))

    def remove_from_collection(self, item, name):
        self.calls.append(("remove", item.rating_key, name))

    def season(self, show, number):
        return PlexItem(f"{show.rating_key}s{number}", show.section_key, "season")

    def episode(self, show, season, number):
        return PlexItem(f"{show.rating_key}s{season}e{number}", show.section_key, "episode")


def movie(mid, monitored=True, year=2000):
    return MediaItem(
        key=f"radarr:movie:{mid}", kind="movie", title=f"M{mid}", base_title=f"M{mid}",
        arr_id=mid, tmdb_id=mid, year=year, monitored=monitored, size_bytes=100,
    )  # fmt: skip


def season(sid, n, has_file=True):
    return MediaItem(
        key=f"sonarr:season:{sid}:{n}", kind="season", title=f"S{sid}-{n}", base_title=f"S{sid}",
        arr_id=sid, season=n, tvdb_id=sid, has_file=has_file,
    )  # fmt: skip


def episode(sid, s, e, has_file=True):
    return MediaItem(
        key=f"sonarr:episode:{sid}:{s}:{e}", kind="episode", title=f"S{sid}-{s}x{e}",
        base_title=f"S{sid}", arr_id=sid, season=s, episode=e, tvdb_id=sid, has_file=has_file,
    )  # fmt: skip


def series(sid):
    return MediaItem(
        key=f"sonarr:series:{sid}", kind="series", title=f"S{sid}", base_title=f"S{sid}",
        arr_id=sid, tvdb_id=sid,
    )  # fmt: skip


@pytest.fixture
def env(tmp_path, monkeypatch, minimal_cfg):
    """Returns make(rules, movies=..., seasons=..., series_=...) -> Context; records executions."""
    state = {"executed": [], "fail": set()}

    def fake_execute(rule, item, ctx):
        state["executed"].append((rule.name, item.key))
        if item.key in state["fail"]:
            return ActionResult(False, 0, "boom")
        return ActionResult(True, item.size_bytes, "done")

    monkeypatch.setattr(engine, "execute", fake_execute)
    repo = Repo(f"sqlite:///{tmp_path / 'db.sqlite'}")

    def make(rules, movies=(), seasons=(), series_=(), episodes=(), now=NOW, config=None):
        monkeypatch.setattr(engine, "build_radarr_items", lambda radarr: list(movies))
        monkeypatch.setattr(
            engine,
            "build_sonarr_items",
            lambda sonarr, level: list(
                {"series": series_, "season": seasons, "episode": episodes}[level]
            ),
        )
        cfg = Config.model_validate(
            {
                **minimal_cfg,
                "integrations": {
                    **minimal_cfg["integrations"],
                    "plex": {"url": "http://plex:32400", "token": "t"},
                },
                "rules": rules,
                **(config or {}),
            }
        )
        plex = FakePlex()
        ctx = Context(cfg, Clients(radarr=object(), sonarr=object(), plex=plex), repo, now)
        # Sonarr items resolve to their parent show in Plex.
        ctx.plex_item = lambda item: PlexItem(
            f"show{item.arr_id}" if item.kind != "movie" else item.key, "1", "movie"
        )
        state["plex"] = plex
        return ctx

    state["make"] = make
    state["repo"] = repo
    return state


def rule(name="r", **kw):
    return {
        "name": name,
        "target": "radarr",
        "action": "delete",
        "preview": False,
        "when": {"monitored": True},
        **kw,
    }


def test_preview_progress_covers_loading_and_all_items_including_exceptions(env):
    ctx = env["make"]([rule()], movies=[movie(1), movie(2)])
    ctx.repo.exception_add("r", "radarr:movie:2", "M2")
    events = []
    [report] = engine.run(ctx, dry_run=True, progress=lambda *event: events.append(event))
    assert events[0] == ("Loading Radarr library", 0, None)
    assert [(done, total) for _, done, total in events[1:]] == [(0, 2), (1, 2), (2, 2)]
    assert [match.item.key for match in report.matches] == ["radarr:movie:1"]
    assert env["executed"] == []


def test_preview_rule_changes_nothing(env):
    ctx = env["make"]([rule(preview=True, grace_period="14d")], movies=[movie(1)])
    [report] = engine.run(ctx, dry_run=False)
    assert [m.item.key for m in report.matches] == ["radarr:movie:1"]
    assert env["executed"] == [] and env["repo"].queue_all() == []
    assert report.queued == [] and env["plex"].calls == []
    # dry_run on a live rule is just as inert
    ctx = env["make"]([rule()], movies=[movie(1)])
    engine.run(ctx, dry_run=True)
    assert env["executed"] == [] and env["repo"].history() == []


@pytest.mark.parametrize("protected", [False, True])
def test_preview_plans_queue_dates_without_mutating_state(env, protected):
    ctx = env["make"](
        [rule(grace_period="14d", preview=protected)], movies=[movie(1), movie(2), movie(3)]
    )
    ctx.repo.queue_add("r", "radarr:movie:2", "M2", 100, NOW - timedelta(hours=1))
    ctx.repo.queue_add("r", "radarr:movie:3", "M3", 100, NOW + timedelta(days=2))
    before = {key: row.due_at for key, row in ctx.repo.queue_for("r").items()}
    [report] = engine.run(ctx, dry_run=True)
    assert [(m.next_step, m.due_at) for m in report.matches] == [
        ("queue", NOW + timedelta(days=14)),
        ("execute", NOW - timedelta(hours=1)),
        ("wait", NOW + timedelta(days=2)),
    ]
    assert {key: row.due_at for key, row in ctx.repo.queue_for("r").items()} == before
    assert ctx.repo.history() == [] and env["executed"] == []


def test_preview_marks_later_removal_match_skipped_and_counts_space_once(env):
    from excludarr.preview import estimated_savings

    item = movie(1)
    item.has_file = True
    ctx = env["make"](
        [
            rule("first", action="delete_files"),
            rule("second", delete_files=True),
        ],
        movies=[item],
    )
    reports = engine.run(ctx, dry_run=True)
    assert [report.matches[0].next_step for report in reports] == ["execute", "skip"]
    assert estimated_savings(reports) == (1, 100, 0, 0)
    assert env["executed"] == []


def test_preview_command_simulates_protected_rules_without_actions_or_prompts(env):
    from excludarr.preview import estimated_savings

    item = movie(1)
    item.has_file = True
    ctx = env["make"](
        [
            rule("first", preview=True, action="delete_files"),
            rule("second", action="delete_files"),
        ],
        movies=[item],
    )

    def unexpected_prompt(matches):
        raise AssertionError("Preview must not prompt")

    reports = engine.run(ctx, dry_run=True, confirm=unexpected_prompt, select=unexpected_prompt)
    assert [report.matches[0].next_step for report in reports] == ["execute", "skip"]
    assert estimated_savings(reports) == (1, 100, 0, 0)
    assert ctx.repo.queue_all() == [] and ctx.repo.history() == [] and env["executed"] == []
    assert ctx.config.rules[0].preview is True

    # The protection remains effective when using run.
    reports = engine.run(ctx, dry_run=False)
    assert reports[0].matches[0].next_step == "preview"
    assert reports[0].executed == []
    assert len(reports[1].executed) == 1


def test_grace_enqueues_then_executes_when_due(env):
    rules = [rule(grace_period="14d", leaving_soon_collection=True)]
    ctx = env["make"](rules, movies=[movie(1)])
    [report] = engine.run(ctx, dry_run=False)
    assert [(m.item.key, due) for m, due in report.queued] == [
        ("radarr:movie:1", NOW + timedelta(days=14))
    ]
    assert env["executed"] == []
    assert env["plex"].calls == [("add", "radarr:movie:1", "Leaving Soon")]

    ctx = env["make"](rules, movies=[movie(1)], now=NOW + timedelta(days=13))
    [report] = engine.run(ctx, dry_run=False)
    assert [m.item.key for m, _ in report.pending] == ["radarr:movie:1"]
    assert env["executed"] == [] and report.queued == []

    ctx = env["make"](rules, movies=[movie(1)], now=NOW + timedelta(days=14))
    [report] = engine.run(ctx, dry_run=False)
    assert env["executed"] == [("r", "radarr:movie:1")]
    assert [r.ok for _, r in report.executed] == [True]
    assert env["repo"].queue_all() == []
    assert env["plex"].calls == [("remove", "radarr:movie:1", "Leaving Soon")]
    [h] = env["repo"].history()
    assert (h.rule, h.item_key, h.action, h.ok, h.size_freed) == (
        "r",
        "radarr:movie:1",
        "delete",
        True,
        100,
    )


def test_queued_item_no_longer_matching_is_dropped(env):
    rules = [rule(grace_period="7d", leaving_soon_collection=True)]
    engine.run(env["make"](rules, movies=[movie(1)]), dry_run=False)
    ctx = env["make"](rules, movies=[movie(1, monitored=False)], now=NOW + timedelta(days=8))
    [report] = engine.run(ctx, dry_run=False)
    assert report.dropped == ["M1"]
    assert env["executed"] == [] and env["repo"].queue_all() == []
    assert env["plex"].calls == [("remove", "radarr:movie:1", "Leaving Soon")]


def test_only_queued_acts_on_selected_rows_before_they_are_due(env):
    rules = [rule(grace_period="14d", leaving_soon_collection=True), rule("other")]
    repo = env["repo"]
    for n in (1, 2, 3, 4, 5):
        repo.queue_add("r", f"radarr:movie:{n}", f"M{n}", 100, NOW + timedelta(days=9))
    repo.exception_add("r", "radarr:movie:5", "M5")
    # 1 is selected, 2 is not, 3 no longer matches, 4 is not selected and no longer matches,
    # 5 is protected, 6 matches but was never queued.
    movies = [movie(1), movie(2), movie(3, monitored=False), movie(4, monitored=False)]
    ctx = env["make"](rules, movies=[*movies, movie(5), movie(6)])
    selected = frozenset(("r", f"radarr:movie:{n}") for n in (1, 3, 5, 6))
    [report] = engine.run(ctx, dry_run=False, rule_names=frozenset({"r"}), only_queued=selected)
    assert env["executed"] == [("r", "radarr:movie:1")]
    assert report.dropped == ["M3", "M5"] and report.queued == []
    assert sorted(repo.queue_for("r")) == ["radarr:movie:2", "radarr:movie:4"]


def test_only_queued_keeps_unknown_and_failed_rows(env):
    rules = [rule(grace_period="14d", when={"year": {"min": 1990}})]
    for n in (1, 2):
        env["repo"].queue_add("r", f"radarr:movie:{n}", f"M{n}", 100, NOW + timedelta(days=9))
    env["fail"].add("radarr:movie:2")
    ctx = env["make"](rules, movies=[movie(1, year=None), movie(2)])
    selected = frozenset({("r", "radarr:movie:1"), ("r", "radarr:movie:2")})
    [report] = engine.run(ctx, dry_run=False, only_queued=selected)
    assert env["executed"] == [("r", "radarr:movie:2")]
    assert [m.item.key for m, _ in report.pending] == ["radarr:movie:1"]
    assert len(env["repo"].queue_all()) == 2


def test_only_queued_ignores_unselected_matches_when_the_grace_period_is_gone(env):
    for n in (1, 2):
        env["repo"].queue_add("r", f"radarr:movie:{n}", f"M{n}", 100, NOW + timedelta(days=9))
    ctx = env["make"]([rule()], movies=[movie(1), movie(2), movie(3)])
    engine.run(ctx, dry_run=False, only_queued=frozenset({("r", "radarr:movie:1")}))
    assert env["executed"] == [("r", "radarr:movie:1")]
    assert [q.item_key for q in env["repo"].queue_all()] == ["radarr:movie:2"]


def test_every_action_is_logged_with_its_outcome(env, monkeypatch, caplog):
    results = {
        1: ActionResult(True, 100, "done"),
        2: ActionResult(True, 100, "done", ["seerr: HTTP 403 for key k"]),
        3: ActionResult(False, 0, "radarr: HTTP 500"),
    }
    monkeypatch.setattr(engine, "execute", lambda rule, item, ctx: results[item.arr_id])
    monkeypatch.setattr(
        engine, "safe_error", lambda config, e: str(e).replace("key k", "[redacted]")
    )
    ctx = env["make"]([rule()], movies=[movie(1), movie(2), movie(3)])
    with caplog.at_level("INFO", logger="excludarr"):
        engine.run(ctx, dry_run=False)
    assert [(r.levelname, r.message) for r in caplog.records] == [
        ("INFO", "r: delete done for M1 (done)"),
        (
            "WARNING",
            "r: delete done for M2 (done), but cleanup failed: seerr: HTTP 403 for [redacted]",
        ),
        ("ERROR", "r: delete failed for M3: radarr: HTTP 500"),
    ]


def test_exception_skips_item(env):
    env["repo"].exception_add("r", "radarr:movie:1", "M1")
    ctx = env["make"]([rule()], movies=[movie(1), movie(2)])
    [report] = engine.run(ctx, dry_run=False)
    assert [m.item.key for m in report.matches] == ["radarr:movie:2"]
    assert env["executed"] == [("r", "radarr:movie:2")]
    assert report.protected == []


def test_preview_reports_protected_matches_apart_from_matches(env):
    from excludarr import reporting

    env["repo"].exception_add("r", "radarr:movie:1", "M1")
    env["repo"].exception_add("*", "radarr:movie:2", "M2")
    env["repo"].exception_add("other", "radarr:movie:3", "M3")
    # Excepted but not matching, and excepted with an unknown result: neither is protected.
    env["repo"].exception_add("*", "radarr:movie:4", "M4")
    env["repo"].exception_add("*", "radarr:movie:5", "M5")
    rules = [rule(grace_period="7d", unless=[{"year": {"min": 2010}}])]
    movies = [movie(1), movie(2), movie(3), movie(4, monitored=False), movie(5, year=None)]
    [report] = engine.run(env["make"](rules, movies=movies), dry_run=True, include_protected=True)
    assert [m.item.key for m in report.matches] == ["radarr:movie:3"]
    assert [(m.item.key, m.next_step) for m in report.protected] == [
        ("radarr:movie:1", "protected"),
        ("radarr:movie:2", "protected"),
    ]
    assert report.unknown == set()
    assert report.condition_counts == {"is monitored": (1, 0)}
    doc = reporting.run_document([report], dry_run=True)
    assert doc["summary"]["unique_titles"] == doc["summary"]["matches"] == 1
    assert [m["key"] for m in doc["rules"][0]["matches"]] == ["radarr:movie:3"]
    # Without the opt-in a preview does not evaluate excepted items at all.
    [plain] = engine.run(env["make"](rules, movies=movies), dry_run=True)
    assert plain.protected == []
    assert reporting.run_document([plain], dry_run=True) == doc
    assert env["repo"].queue_all() == []


def test_real_run_never_reports_or_acts_on_protected(env):
    env["repo"].exception_add("*", "radarr:movie:1", "M1")
    env["repo"].exception_add("*", "radarr:movie:3", "M3")
    rules = [rule(), rule("graced", grace_period="7d")]
    ctx = env["make"](rules, movies=[movie(1), movie(2), movie(3)])
    reports = engine.run(ctx, dry_run=False, include_protected=True)
    assert all(report.protected == [] for report in reports)
    assert env["executed"] == [("r", "radarr:movie:2")]
    assert env["repo"].queue_all() == []


def test_series_exception_protects_its_seasons_and_episodes(env):
    env["repo"].exception_add("*", "sonarr:series:5", "S5")
    env["repo"].exception_add("*", "sonarr:season:6:1", "S6-1")
    seasons = env["make"]([rule(target="sonarr")], seasons=[season(5, 1), season(6, 1)])
    [report] = engine.run(seasons, dry_run=True, include_protected=True)
    assert report.matches == []
    assert [m.item.key for m in report.protected] == ["sonarr:season:5:1", "sonarr:season:6:1"]
    episodes = env["make"](
        [rule(target="sonarr", level="episode")],
        episodes=[episode(5, 1, 1), episode(6, 1, 1), episode(6, 2, 1)],
    )
    [report] = engine.run(episodes, dry_run=True, include_protected=True)
    assert [m.item.key for m in report.matches] == ["sonarr:episode:6:2:1"]
    assert [m.item.key for m in report.protected] == [
        "sonarr:episode:5:1:1",
        "sonarr:episode:6:1:1",
    ]


def test_web_preview_marks_protected_matches_with_their_exception(env, monkeypatch):
    from types import SimpleNamespace

    from excludarr.web import service

    env["repo"].exception_add("*", "sonarr:series:5", "S5")
    env["repo"].exception_add("r", "sonarr:season:5:1", "S5-1")
    env["repo"].exception_add("other", "sonarr:season:5:1", "S5-1")
    ctx = env["make"]([rule(target="sonarr")], seasons=[season(5, 1), season(6, 1)])
    monkeypatch.setattr(
        service.Clients, "from_config", lambda config: SimpleNamespace(close=lambda: None)
    )
    monkeypatch.setattr(service, "Context", lambda *a: ctx)
    doc = service.preview(ctx.config, env["repo"])
    assert doc["summary"]["unique_titles"] == doc["summary"]["matches"] == 1
    [entry] = doc["rules"]
    assert entry["match_count"] == 1
    acting, protected = entry["matches"]
    assert (acting["key"], acting["next_step"]) == ("sonarr:season:6:1", "execute")
    assert "exceptions" not in acting
    assert (protected["key"], protected["next_step"]) == ("sonarr:season:5:1", "protected")
    assert protected["matched"] is True and protected["outcome"] is None
    assert protected["exceptions"] == [
        {"rule": "*", "item_key": "sonarr:series:5"},
        {"rule": "r", "item_key": "sonarr:season:5:1"},
    ]
    assert env["executed"] == [] and env["repo"].queue_all() == []


def test_failed_execution_stays_queued(env):
    env["fail"].add("radarr:movie:1")
    rules = [rule(grace_period="1d", leaving_soon_collection=True)]
    engine.run(env["make"](rules, movies=[movie(1)]), dry_run=False)
    ctx = env["make"](rules, movies=[movie(1)], now=NOW + timedelta(days=2))
    [report] = engine.run(ctx, dry_run=False)
    assert [r.ok for _, r in report.executed] == [False]
    assert [q.item_key for q in env["repo"].queue_all()] == ["radarr:movie:1"]
    assert ("remove", "radarr:movie:1", "Leaving Soon") not in env["plex"].calls
    assert env["repo"].history()[0].ok is False


def test_orphaned_queue_rows_dropped(env):
    due = NOW + timedelta(days=3)
    repo = env["repo"]
    repo.queue_add("gone", "sonarr:season:5:1", "S5-1", 0, due)
    repo.queue_add("gone", "sonarr:season:5:2", "S5-2", 0, due)
    repo.queue_add("kept", "sonarr:season:5:3", "S5-3", 0, due)
    kept = rule("kept", target="sonarr", preview=True, when={"monitored": False})
    ctx = env["make"]([kept], seasons=[season(5, 1), season(5, 2), season(5, 3)])
    engine.run(ctx, dry_run=False)
    assert [q.rule for q in repo.queue_all()] == ["kept"]
    # Each season leaves on its own; season 3 is still queued and stays.
    assert env["plex"].calls == [
        ("remove", "show5s1", "Leaving Soon"),
        ("remove", "show5s2", "Leaving Soon"),
    ]

    env["plex"].calls.clear()
    repo.queue_add("gone", "sonarr:season:5:3", "S5-3", 0, due)
    engine.run(ctx, dry_run=False)
    # The "kept" row still covers season 3, so it stays in the collection.
    assert [q.rule for q in repo.queue_all()] == ["kept"]
    assert env["plex"].calls == []


def test_collection_holds_seasons_not_the_show(env):
    rules = [rule(target="sonarr", grace_period="7d", leaving_soon_collection=True)]
    seasons = [season(5, 1), season(5, 2)]
    engine.run(env["make"](rules, seasons=seasons), dry_run=False)
    assert env["plex"].calls == [
        ("add", "show5s1", "Leaving Soon"),
        ("add", "show5s2", "Leaving Soon"),
    ]

    env["plex"].calls.clear()
    seasons[1].monitored = False
    [report] = engine.run(env["make"](rules, seasons=seasons), dry_run=False)
    assert report.dropped == ["S5-2"]
    assert env["plex"].calls == [("remove", "show5s2", "Leaving Soon")]


def test_collection_holds_episodes_not_the_show(env):
    rules = [
        rule(target="sonarr", level="episode", grace_period="7d", leaving_soon_collection=True)
    ]
    engine.run(env["make"](rules, episodes=[episode(5, 1, 2)]), dry_run=False)
    assert env["plex"].calls == [("add", "show5s1e2", "Leaving Soon")]


def test_later_rule_skips_removed_items(env):
    rules = [
        rule("series", target="sonarr", level="series"),
        rule("seasons", target="sonarr"),
        rule("movies-a"),
        rule("movies-b"),
    ]
    ctx = env["make"](
        rules, movies=[movie(1)], seasons=[season(5, 1), season(6, 1)], series_=[series(5)]
    )
    reports = engine.run(ctx, dry_run=False)
    assert [m.item.key for m in reports[1].matches] == ["sonarr:season:6:1"]
    assert reports[3].matches == []
    assert env["executed"] == [
        ("series", "sonarr:series:5"),
        ("seasons", "sonarr:season:6:1"),
        ("movies-a", "radarr:movie:1"),
    ]


def test_condition_counts_include_unknown(env):
    r = rule(when={"any": [{"monitored": True}, {"year": {"min": 2010}}]}, preview=True)
    ctx = env["make"](
        [r], movies=[movie(1), movie(2, monitored=False, year=None), movie(3, year=2020)]
    )
    [report] = engine.run(ctx, dry_run=False)
    year = "was released in 2010 or later"
    assert report.condition_counts == {"is monitored": (2, 0), year: (1, 1)}
    by_key = {m.item.key: m.reasons for m in report.matches}
    assert by_key == {
        "radarr:movie:1": ["is monitored"],
        "radarr:movie:3": ["is monitored", year],
    }


def test_unknown_unless_never_acts(env):
    r = rule(unless=[{"year": {"min": 2010}}], preview=True)
    ctx = env["make"]([r], movies=[movie(1, year=None), movie(2, year=2000)])
    [report] = engine.run(ctx, dry_run=False)
    assert [m.item.key for m in report.matches] == ["radarr:movie:2"]


def test_confirm_false_executes_nothing(env):
    ctx = env["make"]([rule()], movies=[movie(1)])
    seen = []
    [report] = engine.run(ctx, dry_run=False, confirm=lambda m: seen.append(m) or False)
    assert [m.item.key for m in seen[0]] == ["radarr:movie:1"]
    assert env["executed"] == [] and report.executed == []
    # Due grace items are not executed either and stay queued.
    rules = [rule(grace_period="1d")]
    engine.run(env["make"](rules, movies=[movie(1)]), dry_run=False)
    ctx = env["make"](rules, movies=[movie(1)], now=NOW + timedelta(days=2))
    engine.run(ctx, dry_run=False, confirm=lambda m: False)
    assert env["executed"] == [] and len(env["repo"].queue_all()) == 1


def test_select_limits_matches(env):
    ctx = env["make"]([rule()], movies=[movie(1), movie(2)])
    engine.run(ctx, dry_run=False, select=lambda rep: rep.matches[1:])
    assert env["executed"] == [("r", "radarr:movie:2")]


def test_grace_switched_to_zero_drops_rows(env):
    engine.run(env["make"]([rule(grace_period="7d", leaving_soon_collection=True)],
                           movies=[movie(1)]), dry_run=False)  # fmt: skip
    ctx = env["make"]([rule()], movies=[movie(1, monitored=False)])
    [report] = engine.run(ctx, dry_run=False)
    assert report.dropped == ["M1"] and env["repo"].queue_all() == []
    assert env["plex"].calls == [("remove", "radarr:movie:1", "Leaving Soon")]


def test_collection_flag_off_still_uncollects(env):
    rules = [rule(grace_period="1d", leaving_soon_collection=True)]
    engine.run(env["make"](rules, movies=[movie(1), movie(2)]), dry_run=False)
    off = [rule(grace_period="1d")]
    ctx = env["make"](
        off, movies=[movie(1), movie(2, monitored=False)], now=NOW + timedelta(days=2)
    )
    [report] = engine.run(ctx, dry_run=False)
    assert report.dropped == ["M2"] and env["executed"] == [("r", "radarr:movie:1")]
    assert sorted(c for c in env["plex"].calls if c[0] == "remove") == [
        ("remove", "radarr:movie:1", "Leaving Soon"),
        ("remove", "radarr:movie:2", "Leaving Soon"),
    ]


@pytest.mark.parametrize(
    "extra",
    [{"when": {"year": {"min": 1990}}}, {"unless": [{"year": {"min": 2010}}]}],
    ids=["when-unknown", "unless-unknown"],
)
def test_queued_unknown_stays_pending(env, extra):
    rules = [rule(grace_period="1d", leaving_soon_collection=True)]
    engine.run(env["make"](rules, movies=[movie(1)]), dry_run=False)
    later = [rule(grace_period="1d", leaving_soon_collection=True, **extra)]
    ctx = env["make"](later, movies=[movie(1, year=None)], now=NOW + timedelta(days=2))
    [report] = engine.run(ctx, dry_run=False)
    assert [m.item.key for m, _ in report.pending] == ["radarr:movie:1"]
    assert report.dropped == [] and report.matches == [] and env["executed"] == []
    assert [q.item_key for q in env["repo"].queue_all()] == ["radarr:movie:1"]
    assert env["plex"].calls == []  # not uncollected


def test_episode_rule_skips_removed_season(env):
    rules = [rule("seasons", target="sonarr"), rule("eps", target="sonarr", level="episode")]
    ctx = env["make"](rules, seasons=[season(5, 1)], episodes=[episode(5, 1, 1), episode(5, 2, 1)])
    reports = engine.run(ctx, dry_run=False)
    assert [m.item.key for m in reports[1].matches] == ["sonarr:episode:5:2:1"]


def test_only_a_removed_title_stores_what_adding_it_again_needs(env):
    removed, kept, unit = movie(1), movie(2, monitored=False), season(5, 1)
    removed.raw = {"tmdbId": 1, "path": "/movies/custom", "tags": [], "images": ["x"]}
    kept.raw = unit.raw = {"tmdbId": 2, "path": "/movies/other"}
    rules = [
        rule("remove"),
        rule("files", action="unmonitor", when={"monitored": False}),
        rule("season", target="sonarr"),
    ]
    ctx = env["make"](rules, movies=[removed, kept], seasons=[unit])
    engine.run(ctx, dry_run=False)
    assert {h.item_key: h.restore for h in env["repo"].history()} == {
        "radarr:movie:1": {"tmdbId": 1, "path": "/movies/custom", "tags": []},
        "radarr:movie:2": None,
        "sonarr:season:5:1": None,
    }


@pytest.mark.parametrize("action", ["delete", "delete_files"])
def test_delete_skips_empty_units(env, action):
    rules = [
        rule("seasons", target="sonarr", action=action),
        rule("eps", target="sonarr", level="episode", action=action),
        rule("unmon", target="sonarr", action="unmonitor"),
    ]
    ctx = env["make"](
        rules,
        seasons=[season(5, 1), season(6, 1, has_file=False)],
        episodes=[episode(7, 1, 1, has_file=False), episode(7, 1, 2)],
    )
    reports = engine.run(ctx, dry_run=True)
    assert [m.item.key for m in reports[0].matches] == ["sonarr:season:5:1"]
    assert [m.item.key for m in reports[1].matches] == ["sonarr:episode:7:1:2"]
    # Other actions still match empty units.
    assert len(reports[2].matches) == 2


ANY_STATE = {"any": [{"monitored": True}, {"monitored": False}]}


def test_delete_files_skips_unmonitored_items_without_files(env):
    with_files, wanted, done = movie(1), movie(2), movie(3, monitored=False)
    with_files.has_file = True
    full, empty = series(5), series(6)
    full.has_file, empty.monitored = True, False
    rules = [
        rule("movies", action="delete_files", when=ANY_STATE),
        rule("series", target="sonarr", level="series", action="delete_files",
             when=ANY_STATE),
        rule("delete", action="delete", when=ANY_STATE),
    ]  # fmt: skip
    ctx = env["make"](rules, movies=[with_files, wanted, done], series_=[full, empty])
    reports = engine.run(ctx, dry_run=True)
    # A monitored item without files still matches: the action unmonitors it.
    assert [m.item.key for m in reports[0].matches] == ["radarr:movie:1", "radarr:movie:2"]
    assert [m.item.key for m in reports[1].matches] == ["sonarr:series:5"]
    # `delete` still removes an entry without files.
    assert len(reports[2].matches) == 3


def test_preflight_unknown_provider_in_second_rule_acts_on_nothing(env, monkeypatch):
    from excludarr.clients.justwatch import Provider
    from excludarr.config import ConfigError

    rules = [
        rule("first"),
        rule("second", when={"streaming": {"providers": ["Nope"]}}),
    ]
    ctx = env["make"](rules, movies=[movie(1)])
    calls = []

    def providers():
        calls.append(1)
        return [Provider(8, "Netflix", "nfx", [])]

    ctx._providers = providers
    ctx.clients.justwatch = type("JW", (), {"locale": "en_US"})()
    with pytest.raises(ConfigError, match="unknown provider 'Nope'"):
        engine.run(ctx, dry_run=False)
    assert env["executed"] == []
    # provider_ids is memoized per run
    assert ctx.provider_ids(["Netflix"]) == ctx.provider_ids(["Netflix"]) == {8}
    assert len(calls) == 1  # both name lookups use the same provider catalogue


def test_preflight_builds_all_item_sets_before_acting(env, monkeypatch):
    rules = [rule("first"), rule("second", target="sonarr")]
    ctx = env["make"](rules, movies=[movie(1)])

    def boom(sonarr, level):
        raise RuntimeError("sonarr down")

    monkeypatch.setattr(engine, "build_sonarr_items", boom)
    with pytest.raises(RuntimeError):
        engine.run(ctx, dry_run=False)
    assert env["executed"] == []


def test_due_subset_keeps_order_shared_removals_and_other_queue(env):
    ctx = env["make"]([rule("A"), rule("B"), rule("manual")], movies=[movie(1)])
    ctx.repo.queue_add("manual", "radarr:movie:1", "M1", 100, NOW)
    completed = []
    reports = engine.run(
        ctx,
        dry_run=False,
        rule_names=frozenset({"B", "A"}),
        on_rule_complete=lambda r: completed.append(r.rule.name),
    )
    assert [r.rule.name for r in reports] == ["A", "B"]
    assert completed == ["A", "B"]
    assert env["executed"] == [("A", "radarr:movie:1")]
    assert len(ctx.repo.queue_for("manual")) == 1


def test_stop_between_rules_and_before_first(env):
    ctx = env["make"]([rule("A", preview=True), rule("B")], movies=[movie(1)])
    completed = []
    reports = engine.run(
        ctx,
        dry_run=False,
        should_stop=lambda: bool(completed),
        on_rule_complete=lambda r: completed.append(r.rule.name),
    )
    assert [r.rule.name for r in reports] == ["A"]
    assert env["executed"] == []
    assert engine.run(ctx, dry_run=False, should_stop=lambda: True) == []


def test_rule_lifecycle_retains_completed_before_exception(env):
    ctx = env["make"]([rule("A", preview=True), rule("B"), rule("C")], movies=[movie(1)])
    starts, completed = [], []

    def start(rule):
        starts.append(rule.name)
        if rule.name == "B":
            raise RuntimeError("failure in B")

    with pytest.raises(RuntimeError, match="failure in B"):
        engine.run(
            ctx,
            dry_run=False,
            on_rule_start=start,
            on_rule_complete=lambda r: completed.append(r.rule.name),
        )
    assert starts == ["A", "B"]
    assert completed == ["A"]


class ScanPlex:
    def __init__(self):
        self.calls = 0

    def items_by_guid(self):
        self.calls += 1
        return {("movie", "tmdb://1"): PlexItem("k1", "1", "movie")}


def test_run_scans_plex_when_watch_rule_never_evaluates_watch(env, minimal_cfg):
    ctx = env["make"]([rule()], movies=[movie(1)])
    watch_rule = rule(when={"year": {"min": 2090}}, unless=[{"fully_watched": True}])
    integrations = {
        **ctx.config.integrations.model_dump(exclude_none=True),
        "tautulli": {"url": "http://tautulli:8181", "api_key": "k"},
    }
    ctx.config = Config.model_validate(
        {**minimal_cfg, "integrations": integrations, "rules": [watch_rule]}
    )
    ctx.clients.plex, ctx.clients.tautulli = ScanPlex(), object()
    engine.run(ctx, dry_run=True)
    assert ctx.clients.plex.calls == 1
    assert ctx.repo.rating_keys_for("movie", ["tmdb://1"]) == {"k1"}


def test_run_skips_plex_scan_without_watch_leaf(env):
    ctx = env["make"]([rule()], movies=[movie(1)])
    ctx.clients.plex, ctx.clients.tautulli = ScanPlex(), object()
    engine.run(ctx, dry_run=True)
    assert ctx.clients.plex.calls == 0


CHANNEL = {"d": {"apprise_url": "json://localhost/d", "events": ["leaving_soon", "run_failed"]}}


def test_real_run_notifies_and_dry_run_does_not(env, sent):
    from excludarr.execution import execute_rules

    rules = [rule(grace_period="7d")]
    ctx = env["make"](rules, movies=[movie(1)], config={"notifications": CHANNEL})
    execute_rules(ctx, dry_run=True)
    assert sent == []
    execute_rules(ctx, dry_run=False)
    assert [t for _, t, _ in sent] == ["Excludarr: 1 titles leaving soon"]


def test_quiet_run_sends_nothing(env, sent):
    from excludarr.execution import execute_rules

    rules = [rule("p", preview=True, grace_period="7d"), rule("none", when={"monitored": False})]
    ctx = env["make"](rules, movies=[movie(1)], config={"notifications": CHANNEL})
    execute_rules(ctx, dry_run=False)
    assert sent == []


def test_preflight_failure_sends_run_failed_and_reraises(env, sent, monkeypatch):
    from excludarr.clients.http import IntegrationError
    from excludarr.execution import execute_rules

    ctx = env["make"]([rule()], movies=[movie(1)], config={"notifications": CHANNEL})

    def down(radarr):
        raise IntegrationError("radarr", "connection refused", None)

    monkeypatch.setattr(engine, "build_radarr_items", down)
    with pytest.raises(IntegrationError):
        execute_rules(ctx, dry_run=False)
    assert [t for _, t, _ in sent] == ["Excludarr: run failed"]
    assert "refused" in sent[0][2]  # fixture secrets are single letters, so they redact a lot


def test_notification_bug_does_not_break_run(env, monkeypatch):
    from excludarr import notifications
    from excludarr.execution import execute_rules

    def broken(reports):
        raise ZeroDivisionError

    monkeypatch.setattr(notifications, "run_messages", broken)
    ctx = env["make"]([rule()], movies=[movie(1)], config={"notifications": CHANNEL})
    reports = execute_rules(ctx, dry_run=False)
    assert env["executed"] == [("r", "radarr:movie:1")] and len(reports) == 1


def test_in_list_unknown_blocks_unless_rule(env, monkeypatch):
    from excludarr.clients.http import IntegrationError

    def broken(source, *, tmdb_token):
        raise IntegrationError("tmdb", "down")

    monkeypatch.setattr("excludarr.clients.list_sources.fetch_source", broken)
    source = {"type": "tmdb", "mode": "collection", "list_id": 1, "token": "t"}
    ctx = env["make"](
        [rule(unless=[{"in_list": "marvel"}])],
        movies=[movie(1), movie(2)],
        config={"list_proxy": {"sources": {"marvel": source}}},
    )
    [report] = engine.run(ctx, dry_run=False)
    assert env["executed"] == [] and report.matches == []


def test_collection_skips_titles_that_cannot_be_in_plex(env):
    rules = [rule(grace_period="7d", leaving_soon_collection=True)]
    missing, on_disk = movie(1), movie(2)
    on_disk.has_file = True

    def make(movies):
        ctx = env["make"](rules, movies=movies)
        ctx.plex_item = lambda item: None
        return ctx

    [report] = engine.run(make([missing, on_disk]), dry_run=False)
    # Never downloaded, so not in Plex: nothing went wrong. A file Plex does not know is reported.
    assert len(report.queued) == 2
    [warning] = report.warnings
    assert "for M2: " in warning
    # Leaving the queue: a title that is not in Plex is not in the collection either.
    missing.monitored = on_disk.monitored = False
    [report] = engine.run(make([missing, on_disk]), dry_run=False)
    assert report.dropped == ["M1", "M2"] and report.warnings == []


def test_collection_reports_an_unavailable_plex_as_such(env):
    ctx = env["make"]([rule(grace_period="7d", leaving_soon_collection=True)], movies=[movie(1)])
    ctx.plex_item = lambda item: None
    ctx._failed.add("plex")
    [report] = engine.run(ctx, dry_run=False)
    assert "Plex library unavailable" in report.warnings[0]
