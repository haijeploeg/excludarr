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
