"""Shared mutation boundaries for manual commands and the daemon worker."""

from contextlib import nullcontext

from excludarr.locking import WorkBusy, execution_lock


def execute_rules(ctx, *, dry_run: bool, on_acquired=None, **kwargs):
    from excludarr import notifications
    from excludarr.engine import run

    completed = []
    if not dry_run:
        caller = kwargs.get("on_rule_complete")

        def on_rule_complete(report):
            completed.append(report)
            if caller:
                caller(report)

        kwargs["on_rule_complete"] = on_rule_complete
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
            return refresh_list(config, slug, repo, now, publish=publish)
    except WorkBusy:
        raise
    except Exception as error:
        if publish:
            message = notifications.list_failed_message(slug, safe_error(config, error))
            notifications.deliver(config, "list_failed", message)
        raise
