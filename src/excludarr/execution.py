"""Shared mutation boundaries for manual commands and the daemon worker."""

import logging
from contextlib import nullcontext

from excludarr.locking import WorkBusy, execution_lock

log = logging.getLogger(__name__)


def _log_result(report):
    failed = sum(not action.ok for _, action in report.executed)
    counts = {
        "done": len(report.executed) - failed,
        "failed": failed,
        "added to the grace queue": len(report.queued),
        "waiting in the grace queue": len(report.pending),
        "left the grace queue": len(report.dropped),
        "unknown": len(report.unknown),
    }
    parts = [f"{len(report.matches)} matched"] + [f"{n} {what}" for what, n in counts.items() if n]
    mode = " (preview only, nothing changed)" if report.rule.preview else ""
    log.info("Rule %s finished%s: %s", report.rule.name, mode, ", ".join(parts))


def execute_rules(ctx, *, dry_run: bool, on_acquired=None, **kwargs):
    from excludarr import notifications
    from excludarr.engine import run

    completed = []
    if not dry_run:
        caller, starting = kwargs.get("on_rule_complete"), kwargs.get("on_rule_start")

        def on_rule_start(rule):
            log.info("Rule %s started", rule.name)
            if starting:
                starting(rule)

        def on_rule_complete(report):
            completed.append(report)
            _log_result(report)
            if caller:
                caller(report)

        kwargs |= {"on_rule_start": on_rule_start, "on_rule_complete": on_rule_complete}
    try:
        with nullcontext() if dry_run else execution_lock(str(ctx.repo._engine.url)):
            if on_acquired:
                on_acquired()
            reports = run(ctx, dry_run=dry_run, **kwargs)
    except WorkBusy:
        raise  # another process is working: not a failure
    except Exception as error:
        if not dry_run:
            notifications.notify_run(ctx.config, completed, error=error)
        raise
    if not dry_run:
        notifications.notify_run(ctx.config, completed)  # after the lock is released
    return reports


def execute_feed(config, slug, repo, now, *, publish=True, on_acquired=None):
    from excludarr import notifications
    from excludarr.diagnostics import safe_error
    from excludarr.lists.service import refresh_list

    try:
        with execution_lock(str(repo._engine.url)) if publish else nullcontext():
            if on_acquired:
                on_acquired()
            report = refresh_list(config, slug, repo, now, publish=publish)
            if publish:
                summary = ", ".join(f"{n} {what}" for what, n in report["summary"].items())
                log.info("List %s refreshed: %s", slug, summary)
            return report
    except WorkBusy:
        raise
    except Exception as error:
        if publish:
            detail = safe_error(config, error)
            log.error("List %s failed: %s", slug, detail)
            message = notifications.list_failed_message(slug, detail)
            notifications.deliver(config, "list_failed", message)
        raise
