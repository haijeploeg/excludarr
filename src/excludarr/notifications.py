"""Apprise notifications: one summary per event per real run, never failing the run."""

import logging
from typing import TYPE_CHECKING

from excludarr.config import EVENTS, Config, ConfigError, NotificationChannel
from excludarr.diagnostics import safe_error
from excludarr.output import gb
from excludarr.preview import action_description

if TYPE_CHECKING:
    from excludarr.engine import RuleReport

__all__ = ["EVENTS"]

log = logging.getLogger(__name__)

Message = tuple[str, str]  # (title, markdown body)
MAX_TITLES = 10


def _titles(titles: list[str]) -> list[str]:
    lines = [f"- {t}" for t in titles[:MAX_TITLES]]
    if len(titles) > MAX_TITLES:
        lines.append(f"- …and {len(titles) - MAX_TITLES} more")
    return lines


def _message(title: str, sections: list[tuple[str, list[str]]]) -> Message:
    return title, "\n\n".join("\n".join([head, *lines]) for head, lines in sections)


def run_messages(reports: list["RuleReport"]) -> dict[str, Message]:
    """Summaries of what the run did, per event; events with nothing to report are absent."""
    sections: dict[str, list[tuple[str, list[str]]]] = {e: [] for e in EVENTS}
    counts = dict.fromkeys(EVENTS, 0)
    warnings = 0
    for report in reports:
        rule = report.rule
        if rule.preview:
            continue
        action = action_description(rule)
        if report.queued:
            due = min(d for _, d in report.queued).date().isoformat()
            size = gb(sum(m.item.size_bytes for m, _ in report.queued))
            titles = [m.item.title for m, _ in report.queued]
            sections["leaving_soon"].append(
                (f"**{rule.name}** ({action} on {due}, {size})", _titles(titles))
            )
            counts["leaving_soon"] += len(titles)
        done = [(m, r) for m, r in report.executed if r.ok]
        if done:
            freed = gb(sum(r.size_freed for _, r in done))
            sections["action_done"].append(
                (
                    f"**{rule.name}** ({action}, {freed} freed)",
                    _titles([m.item.title for m, _ in done]),
                )
            )
            counts["action_done"] += len(done)
        failed = [f"{m.item.title}: {r.detail}" for m, r in report.executed if not r.ok]
        if failed:
            sections["action_failed"].append((f"**{rule.name}** ({action})", _titles(failed)))
            counts["action_failed"] += len(failed)
        # The action itself succeeded here; only a follow-up step in another service did not.
        cleanup = [
            f"{m.item.title}: {'; '.join(r.side_effect_errors)}"
            for m, r in report.executed
            if r.ok and r.side_effect_errors
        ]
        # Rule warnings only concern the collection; often no action was due yet.
        for what, lines in (
            ("action done, cleanup failed", cleanup),
            ("Leaving Soon collection not updated", list(report.warnings)),
        ):
            if lines:
                sections["action_failed"].append((f"**{rule.name}** ({what})", _titles(lines)))
                warnings += len(lines)
        if report.dropped:
            sections["left_queue"].append(
                (f"**{rule.name}** (no longer matches)", _titles(list(report.dropped)))
            )
            counts["left_queue"] += len(report.dropped)
    problems = [
        f"{n} {label}"
        for n, label in (
            (counts["action_failed"], "actions failed"),
            (warnings, "cleanup warnings"),
        )
        if n
    ]
    titles = {
        "leaving_soon": "Excludarr: {} titles leaving soon",
        "action_done": "Excludarr: {} actions done",
        "action_failed": f"Excludarr: {', '.join(problems)}",
        "left_queue": "Excludarr: {} titles left the queue",
    }
    return {
        event: _message(template.format(counts[event]), sections[event])
        for event, template in titles.items()
        if sections[event]
    }


def run_failed_message(error: str) -> Message:
    return "Excludarr: run failed", error


def list_failed_message(name: str, error: str) -> Message:
    return "Excludarr: list refresh failed", f"**{name}**\n{error}"


def rescued_message(rule: str, title: str) -> Message:
    return "Excludarr: 1 title left the queue", f"**{rule}**\n- {title} (rescued)"


def _send(url: str, title: str, body: str) -> None:
    """The only Apprise call; Apprise's 4 s connect/read timeouts bound each channel."""
    import apprise

    sender = apprise.Apprise()
    if not sender.add(url) or not sender.notify(
        title=title, body=body, body_format=apprise.NotifyFormat.MARKDOWN
    ):
        raise RuntimeError("delivery failed")


def deliver(config: Config, event: str, message: Message) -> None:
    """Send to every enabled channel subscribed to event; a failing channel is only logged."""
    title, body = message
    for channel_id, channel in config.notifications.items():
        if not channel.enabled or event not in channel.events:
            continue
        try:
            _send(channel.apprise_url, title, safe_error(config, body))
        except Exception as error:  # noqa: BLE001 - a notification never breaks the caller
            log.warning("Notification %s failed: %s", channel_id, safe_error(config, error))


def notify_run(config: Config, reports: list["RuleReport"], error: BaseException | None = None):
    """Deliver the run's summaries, then run_failed when the run raised. Never raises."""
    try:
        for event, message in run_messages(reports).items():
            deliver(config, event, message)
        if error is not None:
            deliver(config, "run_failed", run_failed_message(safe_error(config, error)))
    except Exception as failure:  # noqa: BLE001 - a notification never breaks the caller
        log.warning("Notifications failed: %s", safe_error(config, failure))


def send_test(channel: NotificationChannel) -> None:
    try:
        _send(
            channel.apprise_url,
            "Excludarr test notification",
            "If you can read this, notifications work.",
        )
    except Exception as error:
        raise ConfigError("Notification failed; check the Apprise URL") from error
