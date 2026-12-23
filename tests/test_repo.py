from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from excludarr.storage.models import KnownRatingKey
from excludarr.storage.repo import Repo


@pytest.fixture
def repo(tmp_path):
    return Repo(f"sqlite:///{tmp_path}/t.db")


def test_queue_roundtrip(repo):
    due = datetime(2030, 1, 1, tzinfo=UTC)
    repo.queue_add("r1", "tmdb:1", "Movie", 100, due)
    repo.queue_add("r2", "tmdb:2", "Other", 5, due)
    e = repo.queue_for("r1")["tmdb:1"]
    assert (e.title, e.size_bytes, e.due_at) == ("Movie", 100, due)
    assert e.enqueued_at.tzinfo is not None
    assert len(repo.queue_all()) == 2
    repo.queue_remove("r1", "tmdb:1")
    assert repo.queue_for("r1") == {}
    assert len(repo.queue_all()) == 1


def test_exceptions(repo):
    repo.exception_add("r1", "tmdb:1", "Movie")
    repo.exception_add("r1", "tmdb:1", "Movie")  # idempotent
    repo.exception_add("r2", "tmdb:2", "Other")
    assert repo.exceptions_for("r1") == {"tmdb:1"}
    assert len(repo.exceptions_all()) == 2
    repo.exception_remove("r1", "tmdb:1")
    assert repo.exceptions_for("r1") == set()


def test_history_newest_first(repo):
    for i in range(3):
        repo.history_add("r", f"k{i}", "T", "delete", i, True, "")
    assert [h.item_key for h in repo.history()] == ["k2", "k1", "k0"]
    assert len(repo.history(limit=2)) == 2
    assert repo.history()[0].ok is True
    assert repo.history()[0].at.tzinfo is not None


def test_cache_roundtrip(repo):
    repo.cache_set("k", {"a": [1, 2]}, ttl=timedelta(hours=1))
    assert repo.cache_get("k") == {"a": [1, 2]}
    assert repo.cache_get("missing") is None


def test_cache_expiry(repo):
    repo.cache_set("k", {"a": 1}, ttl=timedelta(seconds=-1))
    assert repo.cache_get("k") is None


def test_migrations_idempotent(tmp_path):
    url = f"sqlite:///{tmp_path}/t.db"
    Repo(url).exception_add("r", "k", "T")
    assert Repo(url).exceptions_for("r") == {"k"}


def test_reporting_migration_preserves_legacy_rows(tmp_path):
    import sqlite3

    from alembic import command
    from alembic.config import Config

    from excludarr.storage.repo import MIGRATIONS

    path = tmp_path / "old.db"
    url = f"sqlite:///{path}"
    cfg = Config()
    cfg.set_main_option("script_location", MIGRATIONS)
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "0001")
    with sqlite3.connect(path) as db:
        db.execute("INSERT INTO queue VALUES ('r', 'k', 'Film', 100, '2026-01-01', '2026-01-02')")
        db.execute(
            "INSERT INTO history VALUES (1, '2026-01-01', 'r', 'k', 'Film', 'delete', 100, 1, 'ok')"
        )
        db.execute("INSERT INTO cache VALUES ('old', '[]', '2090-01-01')")
    repo = Repo(url)
    assert repo.cache_entry("old").fetched_at is None
    assert repo.cache_get("old") == []
    queued = repo.queue_all()[0]
    assert queued.due_at == datetime(2026, 1, 2, tzinfo=UTC) and queued.evidence is None
    old = repo.history()[0]
    assert old.size_freed == 100 and old.size_bytes is None
    assert old.evidence is None and old.side_effect_errors is None
    proof = [{"condition": "monitored", "result": True, "observed": {"monitored": True}}]
    repo.history_add(
        "r",
        "k2",
        "Film 2",
        "delete",
        100,
        True,
        "ok",
        size_bytes=200,
        evidence=proof,
        side_effect_errors=["seerr: timeout"],
    )
    new = repo.history()[0]
    assert new.size_bytes == 200 and new.evidence == proof
    assert new.side_effect_errors == ["seerr: timeout"]


def test_rating_keys_record_is_idempotent(repo):
    pairs = {("movie", "tmdb://1"): "100", ("show", "tvdb://2"): "200"}
    repo.rating_keys_record(pairs)
    with Session(repo._engine) as s:
        first = {r.rating_key: r.first_seen_at for r in s.scalars(select(KnownRatingKey))}
    repo.rating_keys_record(pairs)
    with Session(repo._engine) as s:
        rows = list(s.scalars(select(KnownRatingKey)))
    assert len(rows) == 2
    assert {r.rating_key: r.first_seen_at for r in rows} == first


def test_rating_keys_keep_old_keys_after_readd(repo):
    repo.rating_keys_record({("movie", "tmdb://1"): "100"})
    repo.rating_keys_record({("movie", "tmdb://1"): "200"})
    assert repo.rating_keys_for("movie", ["tmdb://1"]) == {"100", "200"}


def test_rating_keys_rematch_removes_stale_external_id(repo):
    repo.rating_keys_record({("movie", "tmdb://1"): "100", ("movie", "imdb://tt1"): "100"})
    repo.rating_keys_record({("movie", "tmdb://2"): "100"})
    assert repo.rating_keys_for("movie", ["tmdb://1", "imdb://tt1"]) == set()
    assert repo.rating_keys_for("movie", ["tmdb://2"]) == {"100"}


def test_rating_keys_prune_keeps_listed_ids(repo):
    repo.rating_keys_record(
        {
            ("movie", "tmdb://1"): "1",
            ("movie", "tmdb://2"): "2",
            ("movie", "tmdb://3"): "3",
            ("show", "tvdb://9"): "9",
        }
    )
    assert repo.rating_keys_prune({"movie"}, {("movie", "tmdb://1")}) == 2
    assert repo.rating_keys_for("movie", ["tmdb://1", "tmdb://2", "tmdb://3"]) == {"1"}
    assert repo.rating_keys_for("show", ["tvdb://9"]) == {"9"}


def test_rating_keys_prune_keeps_key_with_one_current_id(repo):
    repo.rating_keys_record(
        {
            ("movie", "tmdb://1"): "1",
            ("movie", "tvdb://11"): "1",  # Plex lists it, Radarr does not
            ("movie", "tmdb://2"): "2",
            ("movie", "tvdb://22"): "2",
        }
    )
    assert repo.rating_keys_prune({"movie"}, {("movie", "tmdb://1")}) == 1
    assert repo.rating_keys_for("movie", ["tvdb://11"]) == {"1"}
    assert repo.rating_keys_for("movie", ["tmdb://2", "tvdb://22"]) == set()


def test_known_rating_key_migration_upgrades_existing_db(tmp_path):
    import sqlite3

    from alembic import command
    from alembic.config import Config

    from excludarr.storage.repo import MIGRATIONS

    path = tmp_path / "old.db"
    url = f"sqlite:///{path}"
    cfg = Config()
    cfg.set_main_option("script_location", MIGRATIONS)
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "0005")
    with sqlite3.connect(path) as db:
        db.execute("INSERT INTO exception VALUES ('r', 'k', 'Film', '2026-01-01')")
    repo = Repo(url)
    assert repo.exceptions_for("r") == {"k"}
    repo.rating_keys_record({("movie", "tmdb://1"): "100"})
    assert repo.rating_keys_for("movie", ["tmdb://1"]) == {"100"}


def test_global_exception_applies_to_every_rule(repo):
    from excludarr.storage.repo import ALL_RULES

    repo.exception_add(ALL_RULES, "radarr:movie:1", "Movie")
    repo.exception_add("r1", "radarr:movie:2", "Other")
    assert repo.exceptions_for("r1") == {"radarr:movie:1", "radarr:movie:2"}
    assert repo.exceptions_for("rule-added-later") == {"radarr:movie:1"}


def test_history_restore_migration_keeps_existing_rows(tmp_path):
    import sqlite3

    from alembic import command
    from alembic.config import Config

    from excludarr.storage.repo import MIGRATIONS

    path = tmp_path / "old.db"
    url = f"sqlite:///{path}"
    cfg = Config()
    cfg.set_main_option("script_location", MIGRATIONS)
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "0006")
    with sqlite3.connect(path) as db:
        db.execute(
            "INSERT INTO history (at, rule, item_key, title, action, size_freed, ok, detail)"
            " VALUES ('2026-01-01', 'r', 'k', 'Old', 'delete', 5, 1, '')"
        )
    repo = Repo(url)
    repo.history_add("r", "k2", "New", "delete", 5, True, "", restore={"tmdbId": 1})
    assert [(e.title, e.restore) for e in repo.history()] == [
        ("New", {"tmdbId": 1}),
        ("Old", None),
    ]
