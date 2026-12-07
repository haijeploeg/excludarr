import logging
from datetime import UTC, datetime

import pytest

from excludarr.clients.http import IntegrationError
from excludarr.conditions import UnknownReason, describe, evaluate, parse_condition
from excludarr.config import Config, ConfigError
from excludarr.facts import Clients, Context
from excludarr.items import MediaItem
from excludarr.lists.items import ListItem
from excludarr.storage.repo import Repo

NOW = datetime(2026, 12, 7, tzinfo=UTC)
TMDB_SOURCE = {"type": "tmdb", "mode": "list", "list_id": 7, "token": "tmdb-secret"}


def item(kind="movie", **ids):
    return MediaItem(key=f"k:{kind}:{ids}", kind=kind, title="T", base_title="T", arr_id=1, **ids)


@pytest.fixture
def lists(tmp_path, monkeypatch, minimal_cfg):
    """make(sources, entries) -> Context; entries maps source name to ListItems or an error."""
    calls = []

    def make(entries, sources=None, repo=None):
        def fake_fetch(source, *, tmdb_token):
            name = next(n for n, s in config.list_proxy.sources.items() if s == source)
            calls.append(name)
            value = entries[name]
            if isinstance(value, Exception):
                raise value
            return value

        monkeypatch.setattr("excludarr.clients.list_sources.fetch_source", fake_fetch)
        config = Config.model_validate(
            {
                **minimal_cfg,
                "list_proxy": {
                    "sources": sources
                    or {name: TMDB_SOURCE | {"list_id": i + 1} for i, name in enumerate(entries)}
                },
            }
        )
        return Context(config, Clients(), repo or Repo(f"sqlite:///{tmp_path}/db"), NOW)

    make.calls = calls
    return make


def check(cond, it, ctx):
    reasons = set()
    return evaluate(parse_condition(cond), it, ctx, unknown_reasons=reasons), reasons


def test_in_list_parses_and_labels():
    assert describe(parse_condition({"in_list": "marvel"})) == "is on list marvel"
    assert describe(parse_condition({"in_list": ["marvel", "watchlist"]})) == (
        "is on list marvel or watchlist"
    )
    assert describe(parse_condition({"not": {"in_list": "marvel"}})) == "is not on list marvel"
    for bad in ([], "", [1], {"a": 1}):
        with pytest.raises(ValueError):
            parse_condition({"in_list": bad})


def test_in_list_matches_by_kind_and_inherits_series_ids(lists):
    mixed = [
        ListItem("Movie", "movie", tmdb_id=1),
        ListItem("Show", "series", tmdb_id=5, tvdb_id=9),
    ]
    ctx = lists({"mixed": mixed})
    assert check({"in_list": "mixed"}, item("movie", tmdb_id=1), ctx)[0] is True
    assert check({"in_list": "mixed"}, item("movie", tmdb_id=2), ctx)[0] is False
    assert check({"in_list": "mixed"}, item("season", tvdb_id=9, season=1), ctx)[0] is True
    assert check({"in_list": "mixed"}, item("series", tmdb_id=5), ctx)[0] is True
    # a movie id never matches a show entry
    assert check({"in_list": "mixed"}, item("series", tmdb_id=1), ctx)[0] is False


def test_in_list_any_of_several_sources(lists):
    ctx = lists(
        {"a": [ListItem("A", "movie", tmdb_id=1)], "b": [ListItem("B", "movie", tmdb_id=2)]}
    )
    evidence = []
    cond = parse_condition({"in_list": ["a", "b"]})
    assert evaluate(cond, item("movie", tmdb_id=2), ctx, evidence=evidence) is True
    assert evidence[0].observed == {"list": "b"}


def test_in_list_no_shared_id_type_is_unknown(lists):
    ctx = lists({"tmdb": [ListItem("Show", "series", tmdb_id=5)], "empty": []})
    assert check({"in_list": "tmdb"}, item("series", tvdb_id=9), ctx) == (
        None,
        {UnknownReason.LIST_NO_COMMON_ID},
    )
    assert check({"in_list": "tmdb"}, item("series"), ctx)[0] is None
    # an empty list has nothing on it: not unknown
    assert check({"in_list": "empty"}, item("series", tvdb_id=9), ctx)[0] is False


def test_in_list_fetch_failure_is_unknown_once(lists, caplog):
    ctx = lists({"broken": IntegrationError("tmdb", "boom"), "ok": []})
    with caplog.at_level(logging.WARNING):
        for i in range(3):
            assert check({"in_list": ["broken", "ok"]}, item(tmdb_id=i), ctx) == (
                None,
                {UnknownReason.LIST_UNAVAILABLE},
            )
    assert lists.calls.count("broken") == 1
    assert len([r for r in caplog.records if "broken" in r.getMessage()]) == 1


def test_in_list_cache_reused_and_invalidated(lists, tmp_path):
    repo = Repo(f"sqlite:///{tmp_path}/db")
    entries = {"s": [ListItem("A", "movie", tmdb_id=1)]}
    ctx = lists(entries, repo=repo)
    check({"in_list": "s"}, item(tmdb_id=1), ctx)
    check({"in_list": "s"}, item(tmdb_id=2), ctx)
    assert lists.calls == ["s"]
    check({"in_list": "s"}, item(tmdb_id=1), lists(entries, repo=repo))
    assert lists.calls == ["s"]
    edited = {"s": TMDB_SOURCE | {"list_id": 99}}
    assert check({"in_list": "s"}, item(tmdb_id=1), lists(entries, edited, repo))[0] is True
    assert lists.calls == ["s", "s"]
    stored = [e.value for e in map(repo.cache_entry, repo_keys(repo)) if e]
    assert stored and "tmdb-secret" not in str(stored)


def repo_keys(repo):
    from sqlalchemy import select
    from sqlalchemy.orm import Session

    from excludarr.storage.models import Cache

    with Session(repo._engine) as s:
        return [k for k in s.scalars(select(Cache.key)) if k.startswith("list-source:")]


def test_in_list_config_validation(minimal_cfg):
    def cfg(target="radarr", sources=None, when=None, **extra):
        return Config.model_validate(
            {
                **minimal_cfg,
                "list_proxy": {"sources": sources or {"marvel": TMDB_SOURCE}},
                "rules": [
                    {
                        "name": "r",
                        "target": target,
                        "action": "delete",
                        "when": when or {"monitored": True},
                        "unless": [{"in_list": "marvel"}],
                    }
                ],
                **extra,
            }
        )

    cfg()
    with pytest.raises((ValueError, ConfigError), match="unknown list source: nope"):
        cfg(when={"in_list": "nope"})
    collection = {"marvel": {"type": "tmdb", "mode": "collection", "list_id": 1, "token": "t"}}
    with pytest.raises((ValueError, ConfigError), match="media type"):
        cfg(target="sonarr", sources=collection)
    with pytest.raises((ValueError, ConfigError), match="unknown list source"):
        Config.model_validate(
            {
                **minimal_cfg,
                "rules": [
                    {
                        "name": "r",
                        "target": "radarr",
                        "action": "delete",
                        "when": {"in_list": "marvel"},
                    }
                ],
            }
        )
    with pytest.raises((ValueError, ConfigError)):
        Config.model_validate(
            {
                **minimal_cfg,
                "list_proxy": {
                    "api_key": "k",
                    "sources": {"marvel": TMDB_SOURCE},
                    "lists": {
                        "m": {
                            "target": "radarr",
                            "sources": ["marvel"],
                            "when": {"in_list": "marvel"},
                        }
                    },
                },
            }
        )


def test_in_list_entry_without_shared_id_type_is_unknown(lists):
    # One entry lacks a TVDB id: a TVDB-only series might be that entry, so it is not "absent".
    shows = [ListItem("A", "series", tmdb_id=500), ListItem("B", "series", tvdb_id=9)]
    ctx = lists({"w": shows})
    assert check({"in_list": "w"}, item("series", tvdb_id=123), ctx)[0] is None
    assert check({"in_list": "w"}, item("series", tvdb_id=9), ctx)[0] is True
    assert check({"in_list": "w"}, item("series", tvdb_id=123, tmdb_id=7), ctx)[0] is False


def test_in_list_token_change_invalidates_cache(lists, tmp_path):
    repo = Repo(f"sqlite:///{tmp_path}/db")
    entries = {"s": [ListItem("A", "movie", tmdb_id=1)]}
    check({"in_list": "s"}, item(tmdb_id=1), lists(entries, repo=repo))
    other_account = {"s": TMDB_SOURCE | {"list_id": 1, "token": "another-secret"}}
    check({"in_list": "s"}, item(tmdb_id=1), lists(entries, other_account, repo))
    assert lists.calls == ["s", "s"]
    assert not any("another-secret" in k for k in repo_keys(repo))
