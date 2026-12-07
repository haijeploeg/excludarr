# List membership condition (`in_list`) and TMDB collections

Status: approved
Issue: haijeploeg/excludarr#53

## Intent

Users want whole online lists to act as exceptions (issue #53). The motivating case: a user
keeps a franchise, collection or curated list together on their own server, even when parts
of it can be streamed somewhere. Today they can only add exceptions title by title.

A rule condition `in_list` answers "is this title on list X?". In `unless` it protects a
list; in `when` it targets one (for example "delete what is not on my watchlist" with
`not: {in_list: watchlist}`). TMDB collections are a new source type, so a whole franchise
can be protected without maintaining a list by hand.

## Goals

- New leaf condition `in_list` for movie and series rules, referencing one or more sources
  by name.
- New TMDB source mode `collection` (movies only), usable by `in_list` and by outgoing
  feed lists alike.
- Sources can be configured without serving a feed: `list_proxy.api_key` and
  `list_proxy.lists` are only required when an outgoing list exists.
- Rule editor in the web UI: an "is on list" phrase with a source picker. Lists page:
  TMDB collection as a source mode.

## Non-goals

- IMDb lists or keyword searches, Trakt collections, TMDB keyword searches.
- Moving sources to a top-level `sources:` key (approach 2 below; possible later).
- Metadata enrichment for `in_list` (no TMDB lookups to fill missing ids).

## Anti-goals

- A failed or partial list fetch must never cause an action. Unknown stays unknown.
- No credentials in rules; rules reference sources by name only.
- No API hammering: each source is fetched at most once per run and cached between runs.

## Approaches

1. **Sources stay under `list_proxy`, feed parts optional** (chosen). `in_list` references
   `list_proxy.sources`. Smallest change, reuses the Lists page source editor, no
   migration. Cost: sources live under a key named "proxy".
2. **Top-level `sources:`** shared by feeds and conditions. Cleanest model, but needs a
   config migration and changes in the config store, Lists page, examples and docs.
3. **Inline source in the condition** (`in_list: {type: trakt, ...}`). No references, but
   duplicates lists across rules and puts Trakt/TMDB credentials into rules. Rejected.

The user picked approach 1 and option B (include TMDB collections).

## Design

### Configuration

```yaml
list_proxy:
  tmdb_token: ${TMDB_TOKEN}
  sources:
    marvel: {type: tmdb, mode: collection, list_id: 86311}
    watchlist: {type: trakt, mode: watchlist, client_id: ..., token: ...}
rules:
  - name: Unmonitor what I can stream
    target: radarr
    action: unmonitor
    when: {streaming: my_providers}
    unless: {in_list: marvel}           # or [marvel, watchlist]: any of them
```

- `ListProxyConfig.api_key` becomes optional and `lists` defaults to `{}`. A validator
  requires `api_key` when `lists` is non-empty. Feed serving and list jobs with no lists
  simply have nothing to do.
- `in_list` parameter: a source name or a non-empty list of names (matches if the title is
  on any). Every name must exist in `list_proxy.sources`; otherwise config validation fails
  with `unknown list source: <name>`.
- Kind compatibility, checked at config load: a `sonarr` rule cannot reference a source
  that only yields movies (`stevenlu`, TMDB `collection`, or any source with
  `media_type: movie`); a `radarr` rule cannot reference one with `media_type: series`.
- `in_list` is rejected in outgoing feed lists' conditions (builder's call): feed lists
  filter external list entries, and keeping `in_list` out leaves the feed path unchanged.

### TMDB collection source

- `type: tmdb, mode: collection, list_id: <positive int>` (the TMDB collection id).
- Allowed fields: `mode`, `list_id`, `token`. Requires a TMDB read token (source `token`
  or `list_proxy.tmdb_token`), like other TMDB modes.
- Fetch: `GET https://api.themoviedb.org/3/collection/{id}` with the bearer token; each
  entry of `parts` becomes a movie `ListItem` with `tmdb_id`, `title` and `year` from
  `release_date`. Not paginated.
- Usable in outgoing radarr feed lists too (it is just another source).

### Evaluation

- Matching: a library item is on a source if any of its `tmdb_id`, `imdb_id`, `tvdb_id`
  equals the same id of an entry of the matching kind (movie for Radarr, series for
  Sonarr). Seasons and episodes use their series' ids (they already inherit them).
- Result: `True` when on any referenced source, with evidence `{"list": <name>}` naming
  the first source that matched. `False` when every referenced source was fetched and none
  contains it. `None` (unknown) when any referenced source could not be fetched and no
  fetched source matched, or when the item has no ids at all.
- Fetching goes through a new lazy lookup on `Context` (facts.py), cached with
  `Context._cached` under a key that includes the source name and a fingerprint of its
  configuration (so editing a source invalidates the cache), TTL 6 hours. `refresh=True`
  forces a fetch. The value cached is the set of ids per kind, not full items.
- A failed fetch is logged once per source per run and remembered for the run (like
  other failed lookups), so the source is not retried for every item.

### Labels and UI

- Label: `is on list marvel`, or `is on list marvel or watchlist` for several. The UI
  phrase in `ui/app/src/conditions.tsx` uses the same wording.
- Rule editor: the phrase "is on list" with a select (or multi-select) of the configured
  source names; when no sources exist, a hint pointing to the Lists page.
- Lists page source editor: TMDB gains a "Collection" mode with a collection id field.
  Saving sources without any outgoing list must work.

### Docs

- README: a recipe "Keep whole collections or lists together", the `collection` mode in
  the sources reference, and the `in_list` condition in the conditions reference.
- docs/web-ui.md: one sentence about the "is on list" phrase.

## Testing

- No network: respx for TMDB collection fetches; fake sources for evaluation.
- Config: unknown source name, kind mismatch, `api_key` optional without lists and
  required with lists, collection field validation, `in_list` rejected in feed lists.
- Evaluation: match by each id type, series match for season/episode, multiple sources,
  failed fetch gives unknown (and a rule with `unless: in_list` then does not act), cache
  reused across items and runs, edited source invalidates the cache.
- Frontend: rule editor renders the phrase with a source select and saves it.

## Calls made while writing this up

- Source names and kind compatibility are checked by a `Config`-level validator, since
  rules and `list_proxy` are sibling keys.
- Trakt sources without `media_type` (lists, watchlist) and Plex Watchlist are compatible
  with both kinds, as in `ListProxyConfig._references`.
- Code that now treats `list_proxy is not None` as "feeds exist" (daemon, jobs, CLI,
  scheduling) switches to "has outgoing lists", so a sources-only config never starts the
  feed server without an `api_key`.
- `in_list` stays out of the feed-list leaf whitelist (`ProxyList`), which rejects it.

## Left to the builder

- Exact cache key format and fingerprint function (reuse `lists/service.fingerprint`
  ideas if they fit).
- Whether `in_list` evaluation prefetches all referenced sources once per run up front.
- UI control for several sources (multi-select or repeatable select).
