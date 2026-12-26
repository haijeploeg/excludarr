"""Web projections of existing Python operations, without a second evaluator."""

from datetime import UTC, datetime
from urllib.parse import urlsplit

from excludarr import reporting
from excludarr.execution import execute_rules
from excludarr.facts import Clients, Context
from excludarr.storage.repo import ALL_RULES


def _poster(raw):
    """Public poster URL of a Radarr movie or Sonarr series, else None."""
    images = raw.get("images") or []
    url = next(
        (i.get("remoteUrl") or i.get("url") for i in images if i.get("coverType") == "poster"), None
    )
    if not url:
        return None
    # Do not expose private integration URLs or credential-bearing artwork URLs.
    parsed = urlsplit(url)
    public = parsed.hostname in ("image.tmdb.org", "artworks.thetvdb.com")
    return url if parsed.scheme == "https" and public and not parsed.query else None


def queue_posters(config, repo):
    """Poster URL per queued item key; seasons and episodes use the poster of their series."""
    clients = Clients.from_config(config)
    try:
        ids = {}
        for row in repo.queue_all():
            target, _, arr_id = row.item_key.split(":")[:3]
            ids.setdefault(target, {})[row.item_key] = int(arr_id)
        posters = {}
        for target, wanted in ids.items():
            try:
                titles = clients.radarr.movies() if target == "radarr" else clients.sonarr.series()
            except Exception:  # noqa: BLE001, S112 - artwork is optional, the queue works without it
                continue
            found = {t["id"]: _poster(t) for t in titles}
            posters |= {key: found[i] for key, i in wanted.items() if found.get(i)}
        return posters
    finally:
        clients.close()


def preview(config, repo, rule=None):
    clients = Clients.from_config(config)
    try:
        reports = execute_rules(
            Context(config, clients, repo, datetime.now(UTC)),
            dry_run=True,
            rule_names=frozenset({rule}) if rule else None,
            include_protected=True,
        )
        doc = reporting.run_document(reports, dry_run=True, diagnostics=True)
        # Matches an exception protects: shown, never counted in the summary or acted on.
        exceptions = repo.exceptions_all()
        for report, entry in zip(reports, doc["rules"], strict=True):
            for match in report.protected:
                item = match.item
                keys = {item.key, f"sonarr:series:{item.arr_id}"}
                if item.kind == "episode":
                    keys.add(f"sonarr:season:{item.arr_id}:{item.season}")
                entry["matches"].append(
                    reporting.match_row(match)
                    | {
                        "outcome": None,
                        "matched": True,
                        "exceptions": [
                            {"rule": e.rule, "item_key": e.item_key}
                            for e in exceptions
                            if e.rule in (ALL_RULES, report.rule.name) and e.item_key in keys
                        ],
                    }
                )
        posters = {}
        for report in reports:
            for match in report.matches + report.protected:
                if poster := _poster(match.item.raw):
                    posters[match.item.key] = poster
        for report in doc["rules"]:
            for item in report["matches"]:
                item["poster"] = posters.get(item["key"])
        return doc
    finally:
        clients.close()


def storage(config):
    """Total and free space of the disks that hold a Radarr or Sonarr root folder."""
    clients = Clients.from_config(config)
    try:
        disks: list[tuple[int, int]] = []
        for client in (clients.radarr, clients.sonarr):
            if not client:
                continue
            space = client.http.get("/diskspace")
            for root in client.http.get("/rootfolder"):
                disk = max(
                    (d for d in space if root["path"].startswith(d["path"])),
                    key=lambda d: len(d["path"]),
                    default=None,
                )
                if not disk:
                    continue
                total, free = disk["totalSpace"], disk["freeSpace"]
                # ponytail: mount ids are not exposed, so a disk seen twice (by both arrs, or as
                # two root folders) is recognised by equal size and free space within 1%. Two
                # equally sized disks that are equally full would count once.
                if not any(t == total and abs(f - free) <= total / 100 for t, f in disks):
                    disks.append((total, free))
        return {
            "total_bytes": sum(total for total, _ in disks),
            "free_bytes": sum(free for _, free in disks),
        }
    finally:
        clients.close()


# Actions that leave the title in Radarr/Sonarr, so monitoring it again brings it back.
RESTORABLE = ("delete_files", "unmonitor")


def _arr_items(clients, entries):
    """History entries resolved to live items: None = no longer there, absent = unknown."""
    from excludarr.items import build_radarr_items, build_sonarr_items

    groups = {}
    for entry in entries:
        try:
            target, kind, arr_id = entry.item_key.split(":")[:3]
            groups.setdefault((target, kind), {})[entry.item_key] = (int(arr_id), entry.title)
        except ValueError:
            continue
    found = {}
    for (target, kind), wanted in groups.items():
        try:
            if target == "radarr":
                items = build_radarr_items(clients.radarr)
            else:
                ids = {arr_id for arr_id, _ in wanted.values()}
                items = build_sonarr_items(clients.sonarr, kind, only=ids)
        except Exception:  # noqa: BLE001, S112 - an unreachable integration is unknown, not gone
            continue
        by_key = {item.key: item for item in items}
        for key, (_, title) in wanted.items():
            item = by_key.get(key)
            # A reused id with another title is a different item, never the one acted on.
            found[key] = item if item and item.title == title else None
    return found


def _was(evidence):
    """Provider names the streaming condition recorded when the rule acted, else None."""
    observed = [
        e.get("observed") or {} for e in evidence or [] if e.get("condition") == "streaming"
    ]
    offers = [offer for o in observed for offer in o.get("matched_offers") or []]
    # Unknown: no streaming condition, an unnamed provider, or only offers below min_quality.
    if (
        not observed
        or any("provider" not in offer for offer in offers)
        or (not offers and any(o.get("min_quality") for o in observed))
    ):
        return None
    return sorted({offer["provider"] for offer in offers}, key=str.casefold)


def _restorable(entry):
    """Whether the action left the title there; deleting a season or episode only removes files."""
    unit = entry.item_key.split(":")[1:2]
    return entry.action in RESTORABLE or (
        entry.action == "delete" and unit in (["season"], ["episode"])
    )


def _present_ids(client, target):
    """TMDB or TVDB ids in the library now: a removed title may be back under a new id."""
    if target == "radarr":
        return {m.get("tmdbId") for m in client.movies()}
    return {s.get("tvdbId") for s in client.series()}


def _external_id(target, fields):
    return fields.get("tmdbId" if target == "radarr" else "tvdbId")


def _removed_item(target, fields):
    """A removed title as the streaming lookup knows it; ListItem carries no episode list."""
    from excludarr.lists.items import ListItem

    return ListItem(
        title=fields["title"],
        kind="movie" if target == "radarr" else "series",
        year=fields.get("year"),
        tmdb_id=fields.get("tmdbId") or None,
        imdb_id=fields.get("imdbId") or None,
        tvdb_id=fields.get("tvdbId") or None,
    )


def activity_status(config, repo, entries):
    clients = Clients.from_config(config)
    try:
        ctx = Context(config, clients, repo, datetime.now(UTC))
        items = _arr_items(clients, entries)
        present = {}
        for target in {e.item_key.split(":")[0] for e in entries if e.restore}:
            try:
                present[target] = _present_ids(getattr(clients, target), target)
            except Exception:  # noqa: BLE001, S112 - unreachable: unknown whether it is back
                continue
        statuses = []
        for entry in entries:
            target = entry.item_key.split(":")[0]
            item = items.get(entry.item_key)
            if item is None and entry.restore:
                item = _removed_item(target, entry.restore)
            now = None
            # Without configured providers "not streaming" would be a guess: stay unknown.
            if item is not None and config.profile.providers:
                try:
                    now = ctx.streaming_labels(item)
                except Exception:  # noqa: BLE001 - one failing title stays unknown
                    now = None
            if entry.ok and entry.restore:
                restorable = (
                    _external_id(target, entry.restore) not in present[target]
                    if target in present
                    else None
                )
            elif not entry.ok or not _restorable(entry):
                restorable = False
            elif entry.item_key not in items:
                restorable = None
            else:
                restorable = item is not None and not item.monitored
            statuses.append(
                {"id": entry.id, "was": _was(entry.evidence), "now": now, "restorable": restorable}
            )
        return statuses
    finally:
        clients.close()


def restore(config, repo, entry):
    """Monitor a title again and search for it; a removed title is added again first."""
    from excludarr.actions import execute
    from excludarr.config import ConfigError, Rule
    from excludarr.diagnostics import safe_error

    name = entry.item_key.split(":")[0].capitalize()
    if not entry.ok or not (entry.restore or entry.action == "delete" or _restorable(entry)):
        raise ConfigError("This action cannot be brought back")
    if not entry.restore and not _restorable(entry):
        raise ConfigError(f"No longer in {name}; add it there")
    clients = Clients.from_config(config)
    try:
        if entry.restore:
            return _readd(config, repo, clients, entry, name)
        items = _arr_items(clients, [entry])
        if entry.item_key not in items:
            raise ConfigError(f"Cannot reach {name}; check the connection and try again")
        item = items[entry.item_key]
        if item is None:
            raise ConfigError(f"No longer in {name}; add it there")
        # ponytail: only action and search are read by execute; no real rule exists here.
        rule = Rule.model_construct(name="Bring back", action="monitor", search=True)
        result = execute(rule, item, Context(config, clients, repo, datetime.now(UTC)))
        repo.history_add(
            rule.name,
            item.key,
            item.title,
            rule.action,
            0,
            result.ok,
            safe_error(config, result.detail),
        )
        if not result.ok:
            raise ConfigError(f"Bring back failed; check the {name} connection")
    finally:
        clients.close()


def _readd(config, repo, clients, entry, name):
    """Add a removed movie or series again with its old root folder, profile and tags."""
    from excludarr.config import ConfigError
    from excludarr.diagnostics import safe_error

    target, fields = name.lower(), dict(entry.restore)
    client = getattr(clients, target)
    unreachable = ConfigError(f"Cannot reach {name}; check the connection and try again")
    if client is None:
        raise unreachable
    try:
        present = _present_ids(client, target)
        folders = {path.rstrip("/\\") for path in client.root_folders()}
        profiles = client.quality_profile_ids()
        tags = client.tags()
    except Exception as e:
        raise unreachable from e
    if _external_id(target, fields) in present:
        raise ConfigError(f"Already in {name} again")
    folder = fields.get("rootFolderPath") or ""
    if folder.rstrip("/\\") not in folders:
        raise ConfigError(f"Root folder {folder} no longer exists in {name}; add the title there")
    if fields.get("qualityProfileId") not in profiles:
        raise ConfigError(f"Its quality profile no longer exists in {name}; add the title there")
    fields["tags"] = [tag for tag in fields.get("tags", []) if tag in tags]
    fields["monitored"] = True
    key, ok, detail = entry.item_key, True, f"added to {name} again and searched"
    try:
        if target == "radarr":
            added = client.add_movie(fields | {"addOptions": {"searchForMovie": True}})
            key = f"radarr:movie:{added['id']}"
        else:
            # "skip" keeps the stored season flags; with none monitored a search finds nothing.
            keep = any(s["monitored"] for s in fields.get("seasons", []))
            options = {"monitor": "skip" if keep else "all", "searchForMissingEpisodes": True}
            added = client.add_series(fields | {"addOptions": options})
            key = f"sonarr:series:{added['id']}"
    except Exception as e:  # noqa: BLE001 - recorded and reported like any failed action
        ok, detail = False, safe_error(config, str(e))
    repo.history_add("Bring back", key, entry.title, "monitor", 0, ok, detail)
    if not ok:
        raise ConfigError(f"Bring back failed; check the {name} connection")


def run_rule(config, repo, name, on_acquired):
    """Execute one rule for real, exactly like a scheduled run, and count what happened."""
    clients = Clients.from_config(config)
    try:
        (report,) = execute_rules(
            Context(config, clients, repo, datetime.now(UTC)),
            dry_run=False,
            rule_names=frozenset({name}),
            on_acquired=on_acquired,
        )
    finally:
        clients.close()
    summary = reporting.run_document([report], dry_run=False)["summary"]
    return {
        "executed": len(report.executed) - summary["failed"],
        "queued": len(report.queued),
        "failed": summary["failed"],
        "warnings": summary["cleanup_warnings"],
    }


def run_queued(config, repo, rows):
    """Act now on queued (rule, item key) pairs. Rules are checked again; nothing else is touched."""
    clients = Clients.from_config(config)
    try:
        reports = execute_rules(
            Context(config, clients, repo, datetime.now(UTC)),
            dry_run=False,
            rule_names=frozenset(rule for rule, _ in rows),
            only_queued=frozenset(rows),
        )
    finally:
        clients.close()
    summary = reporting.run_document(reports, dry_run=False)["summary"]
    return {
        "executed": sum(len(report.executed) for report in reports) - summary["failed"],
        "failed": summary["failed"],
        "dropped": sum(len(report.dropped) for report in reports),
        "unknown": sum(len(report.pending) for report in reports),
        "warnings": summary["cleanup_warnings"],
    }
