"""Web projections of existing Python operations, without a second evaluator."""

from datetime import UTC, datetime
from urllib.parse import urlsplit

from excludarr import reporting
from excludarr.execution import execute_rules
from excludarr.facts import Clients, Context


def preview(config, repo, rule=None):
    clients = Clients.from_config(config)
    try:
        reports = execute_rules(
            Context(config, clients, repo, datetime.now(UTC)),
            dry_run=True,
            rule_names=frozenset({rule}) if rule else None,
        )
        doc = reporting.run_document(reports, dry_run=True, diagnostics=True)
        posters = {}
        for report in reports:
            for match in report.matches:
                images = match.item.raw.get("images", [])
                poster = next(
                    (
                        i.get("remoteUrl") or i.get("url")
                        for i in images
                        if i.get("coverType") == "poster"
                    ),
                    None,
                )
                # Do not expose private integration URLs or credential-bearing artwork URLs.
                if poster:
                    parsed = urlsplit(poster)
                    if (
                        parsed.scheme == "https"
                        and parsed.hostname in ("image.tmdb.org", "artworks.thetvdb.com")
                        and not parsed.query
                    ):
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
