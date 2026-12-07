# `in_list` Condition and TMDB Collections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rules can test whether a title is on a configured list source (`in_list`). TMDB collections are a new source mode. Sources work without an outgoing feed.

**Architecture:** Sources stay in `list_proxy.sources`. A new leaf in `conditions.py` reads per-source id sets from a lazy, cached `Context` lookup in `facts.py`, which uses the existing `fetch_source`. `Config._check` validates the source references. The web UI gets a rule phrase with a source picker and a TMDB "collection" mode.

**Tech Stack:** Python 3.12+, pydantic, httpx/respx, SQLAlchemy cache table; React/TypeScript (Vite), node:test + JSDOM.

**Spec:** `docs/superpowers/specs/2026-12-07-in-list-condition-design.md`

## Global Constraints

- **Leaf name:** `in_list`. The parameter is a source name or a non-empty list of names, and the title matches when it is on any of them.
- **Label:** `is on list marvel`, or `is on list marvel or watchlist`. `ui/app/src/conditions.tsx` `phrase` must use the same words.
- **Unknown names:** an unknown source name fails config validation with a message containing `unknown list source: <name>`.
- **Kinds:**
  - A sonarr rule may not reference a movie-only source: `stevenlu`, TMDB `collection`, or any source with `media_type: movie`.
  - A radarr rule may not reference a source with `media_type: series`.
  - Trakt lists and watchlists without `media_type`, plus Plex Watchlist, fit both kinds.
- **TMDB collection source:**
  - Fields: `type: tmdb`, `mode: collection`, `list_id: <positive int>`. Allowed fields are `mode`, `list_id` and `token`.
  - Needs a TMDB token (the source's own `token` or `list_proxy.tmdb_token`).
  - Fetched with `GET https://api.themoviedb.org/3/collection/{id}`. Each entry in `parts` becomes a movie entry with `tmdb_id`, `title`, and `year` taken from `release_date`.
- **Feed fields:** `ListProxyConfig.api_key` is optional and `lists` defaults to `{}`. `api_key` is required when `lists` is non-empty.
  - Code that treats "list_proxy present" as "feeds exist" switches to "has outgoing lists". The current callers are `jobs.py:19`, `scheduling.py:92`, `cli.py:752,944,963`, `daemon.py:139,143` and `lists/server.py:17`.
- **Cache:**
  - Lists are cached through `Context._cached` with a TTL of 6 hours. The key contains the source name plus a fingerprint of its non-secret config, so editing a source invalidates the entry.
  - The cached value holds only id sets per kind, never items or secrets. `refresh=True` forces a fetch.
- **Failures:** a failed fetch counts once per source per run, through `Context._once`. It is logged once, and every `in_list` that uses the source becomes unknown.
- **`in_list` in feed lists:** stays rejected there. `ProxyList._conditions` must not list it.
- **Plan ruling** (it follows the spec's anti-goal "a failed or partial fetch must never cause an action"): if the item shares no id type with a source, the result for that source is unknown, not False. For example, a Sonarr series without `tmdb_id` checked against a TMDB list has nothing to compare.

## Review Focus

- A source that fails to fetch, used in `unless`, makes the rule not act on any title → Task 2 test `test_in_list_unknown_blocks_unless_rule`.
- A Trakt list that mixes movies and shows, used by a sonarr rule, matches only shows, by kind → Task 2 test `test_in_list_matches_by_kind_and_inherits_series_ids`.
- An item with no id type in common with a source is unknown, never "not on list" → Task 2 test `test_in_list_no_shared_id_type_is_unknown`.
- A sources-only config (no `api_key`, no `lists`) loads, and starts neither a feed server nor list jobs → Task 1 test `test_sources_only_config_has_no_feeds`.
- The cache key changes when a source is edited, and the cached value holds no token → Task 2 test `test_in_list_cache_reused_and_invalidated`.

---

### Task 1: Sources without feeds, TMDB collection mode

**Files:**
- Modify: `src/excludarr/list_config.py`. In `SourceConfig`, add `collection` to the mode Literal and to `_validate_mode`. Make `ListProxyConfig` feed fields optional. In `_references`, treat collections as movie-only.
- Modify: `src/excludarr/clients/list_sources.py`. `fetch_source` gets a collection branch, returned early like the stevenlu branch.
- Modify: the "feeds exist" callers listed in Global Constraints.
- Test: `tests/test_list_config.py`, `tests/test_list_service.py` (or the clients test that covers `fetch_source`), `tests/test_daemon.py`.

**Interfaces:**
- Produces: `SourceConfig(mode="collection")` and `fetch_source(source, tmdb_token=...) -> list[ListItem]` for collections. Sources-only `ListProxyConfig` (`api_key=None`, `lists={}`).

- [ ] **Step 1: Write failing tests**

```python
def test_tmdb_collection_source_validates():
    SourceConfig.model_validate({"type": "tmdb", "mode": "collection", "list_id": 86311})
    for bad in ({"type": "tmdb", "mode": "collection"},
                {"type": "tmdb", "mode": "collection", "list_id": 1, "media_type": "movie"},
                {"type": "trakt", "mode": "collection", "list_id": 1, "client_id": "c"}):
        with pytest.raises(ValueError):
            SourceConfig.model_validate(bad)

def test_api_key_only_required_with_lists():
    ListProxyConfig.model_validate({"sources": {"s": {"type": "stevenlu"}}})
    with pytest.raises(ValueError):
        ListProxyConfig.model_validate({"sources": {"s": {"type": "stevenlu"}},
            "lists": {"m": {"target": "radarr", "sources": ["s"], "when": {"year": {"max": 1999}}}}})

def test_collection_fetch(respx_mock):
    respx_mock.get("https://api.themoviedb.org/3/collection/86311").respond(json={"parts": [
        {"id": 1726, "title": "Iron Man", "release_date": "2008-04-30"},
        {"id": 2, "title": "Undated", "release_date": ""}]})
    items = fetch_source(SourceConfig.model_validate(
        {"type": "tmdb", "mode": "collection", "list_id": 86311}), tmdb_token="t")
    assert [(i.kind, i.tmdb_id, i.year) for i in items] == [("movie", 1726, 2008), ("movie", 2, None)]
    assert respx_mock.calls[0].request.headers["Authorization"] == "Bearer t"

def test_sources_only_config_has_no_feeds(...):
    # Config with list_proxy {"sources": {...}} and no lists: due list jobs are empty, the
    # daemon/serve path does not start the feed HTTP server, and `excludarr lists ...`
    # commands report there are no outgoing lists instead of crashing on api_key=None.
```

- [ ] **Step 2: Run, expect FAIL.** Run `.venv/bin/pytest -q tests/test_list_config.py tests/test_list_service.py tests/test_daemon.py -k "collection or api_key_only or sources_only"`.
- [ ] **Step 3: Implement.** A sonarr feed list that references a collection source is rejected in `_references`, like stevenlu.
- [ ] **Step 4: Run, expect PASS.** Then run the full suite and ruff.
- [ ] **Step 5: Commit** with message `feat(lists): add TMDB collection sources and allow sources without feeds`.

---

### Task 2: `in_list` condition

**Files:**
- Modify: `src/excludarr/conditions.py`. Add a param parser, the evaluator, a `LEAVES["in_list"]` entry, and a new `UnknownReason.LIST_UNAVAILABLE = "List data unavailable"`.
- Modify: `src/excludarr/facts.py`. Add `Context.list_ids`.
- Modify: `src/excludarr/config.py`. `Config._check` validates the references and kinds.
- Test: `tests/test_conditions.py`, `tests/test_config.py`, `tests/test_engine.py`.

**Interfaces:**
- Consumes: `fetch_source` (Task 1) and `config.list_proxy.sources`.
- Produces:
  - `_sources(v) -> tuple[str, ...]`: a string or non-empty list of strings, order kept, duplicates removed; otherwise `ValueError`.
  - `Context.list_ids(name: str) -> dict[str, dict[str, set]] | None`: `{"movie"|"series": {"tmdb_id"|"imdb_id"|"tvdb_id": set}}`, or None when the fetch failed. The cached form uses lists, so it serializes.
- Evaluation for each source, then combined:
  - Entries come from the item's kind (`movie` for radarr items, `series` for series, season and episode).
  - **True:** any shared id type has an equal value.
  - **Unknown:** the item has no ids, or shares no id type with the source's entries of that kind.
  - **False:** otherwise.
  - **Combined:** any True gives `Observation(True, {"list": name})` for the first match. Otherwise, any failed fetch gives `UnknownReason.LIST_UNAVAILABLE`, and any unknown gives `UnknownReason.OTHER`. Otherwise `Observation(False, {"lists": [...]})`.

- [ ] **Step 1: Write failing tests**

```python
def test_in_list_parses_and_labels():
    assert describe(parse_condition({"in_list": ["marvel", "watchlist"]})) == "is on list marvel or watchlist"
    with pytest.raises(ValueError): parse_condition({"in_list": []})

def test_in_list_matches_by_kind_and_inherits_series_ids(ctx_with_sources):
    # source "mixed" has a movie (tmdb 1) and a show (tvdb 9, tmdb 1); a Sonarr season of tvdb 9
    # is True, a Sonarr series with only tmdb 1 is True via the show entry, a Radarr movie tmdb 1
    # is True via the movie entry, a Radarr movie tmdb 2 is False

def test_in_list_no_shared_id_type_is_unknown(ctx_with_sources):
    # source with only tmdb ids; a series item with tvdb_id only → unknown

def test_in_list_unknown_blocks_unless_rule(...):
    # fetch_source raises IntegrationError; rule `when: {monitored: true}, unless: {in_list: s}`
    # executes nothing; a single warning is logged for source "s"

def test_in_list_cache_reused_and_invalidated(tmp_path, monkeypatch):
    # fetch counted: two items in one run → 1 fetch; a new Context on the same repo → 0 fetches;
    # changing the source's list_id → 1 fetch; the stored cache value does not contain the token

def test_in_list_config_validation(minimal_cfg):
    # unknown name → error containing "unknown list source: nope"; a sonarr rule with a collection
    # source → error; a feed list with in_list in `when` → error; a radarr rule with a
    # sources-only list_proxy → valid
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** The `/api/conditions` catalog picks up the new leaf automatically through `LEAVES`. Check it reports `in_list` with no required integrations.
- [ ] **Step 4: Run, expect PASS.** Then run the full suite and ruff.
- [ ] **Step 5: Commit** with message `feat(conditions): add in_list condition for list sources`.

---

### Task 3: Web UI

**Files:**
- Modify: `ui/app/src/conditions.tsx`. Add the leaf definition, its `phrase` case, and an editor control that picks one or more names from `doc.data.list_proxy?.sources`. With no sources, show the hint "Add a source on the Lists page first."
- Modify: `ui/app/src/Lists.tsx`. TMDB modes gain `collection` (label "collection") with a "Collection ID" number field stored as `list_id`. Sources must save without any outgoing list and without an API key.
- Test: `ui/app/tests/app.test.mjs`.

- [ ] **Step 1: Write the failing frontend test** `"rule editor offers is on list with configured sources"`.
  - Render the rule editor with `list_proxy.sources` = `{marvel: {type: "tmdb", mode: "collection", list_id: 86311}}`.
  - Add the "is on list" condition and pick `marvel`, then save.
  - Assert the PATCH body has `unless` or `when` containing `{in_list: "marvel"}`, and that the rule summary reads "is on list marvel".
- [ ] **Step 2: Run, expect FAIL** with `cd ui/app && npm test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.** Run `npm test`, then the backend suite.
- [ ] **Step 5: Commit** with message `feat(web): pick list sources in rules and add TMDB collections`.

---

### Task 4: Docs and example

**Files:**
- Modify: `README.md`:
  - a recipe "Keep whole collections or lists together", using `unless: {in_list: ...}` with a TMDB collection;
  - `collection` in the sources reference;
  - `in_list` in the conditions reference;
  - the feed `api_key` documented as only needed for outgoing lists.
- Modify: `docs/web-ui.md`, one sentence on "is on list".
- Modify: `.examples/excludarr-example.yml`, add one commented or real `in_list` usage that still validates (`tests/test_example_config.py`).

- [ ] **Step 1:** Edit the docs and the example.
- [ ] **Step 2:** Run `.venv/bin/pytest -q tests/test_example_config.py`, then the full suite. Expect PASS.
- [ ] **Step 3: Commit** with message `docs: document in_list and TMDB collection sources`.
