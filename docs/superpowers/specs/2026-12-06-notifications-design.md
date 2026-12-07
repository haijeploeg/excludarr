# Notifications

Status: approved

## Why

Excludarr runs unattended (daemon, web scheduler, cron) and removes media. Today the user learns
what happened only by opening the CLI or the web UI. A scheduled run that fails (Radarr down,
JustWatch error) is visible only through `excludarr schedule status`. Users know the model from
Maintainerr and Seerr: configure one or more notification channels and tick, per channel, which
events send a message. Everything must be configurable in the web UI, without editing YAML.

## Goals

- One or more notification channels, each with its own set of events.
- Configure, test and remove channels in the web UI (Settings). The YAML stays the single source
  of truth, so CLI and cron users can configure the same thing by hand.
- One summary message per event per run, not one message per title.
- Notifications work in every mode that performs a real run: CLI `run`, `excludarr daemon`, the
  web scheduler, and cron mode.

## Non-goals

- Per-title messages with posters (rejected: a 40-title cleanup would flood the channel).
- In-app notifications or toasts in the web UI.
- Per-rule event filters. Events are per channel only.
- Retrying or queueing undelivered messages across runs.

## Anti-goals (a failure even if it works)

- A notification failure that fails, delays noticeably or rolls back a run.
- A channel token that becomes readable in the UI, the API, logs or error messages.
- Messages for preview rules, dry runs, `excludarr preview`, web preview or list previews
  (`execute_feed(publish=False)`).

## Approaches considered

1. **Own channel code on the existing `HttpClient`** (Discord, Telegram, ntfy, Pushover, webhook):
   no new dependency, respx tests, rich per-service formatting, but every new service is new code.
2. **Apprise library**: one dependency covering 100+ services through URLs such as
   `discord://id/token`. Little code; the URL syntax is cryptic, it uses `requests` instead of
   httpx, and formatting is the common denominator.
3. **Generic webhook only**: least work, but the user has to run something in between.

**Chosen: Apprise (2)**, by the user. Apprise 2.4.0 is BSD-2-Clause, supports Python 3.10 to 3.15
and depends on `requests`, `requests-oauthlib`, `click`, `markdown`, `PyYAML` and `certifi`. It is
added as a regular dependency, like `fastapi`.

For the UI three shapes were considered: a bare URL field; one URL field with per-service help;
a full form per service that builds the URL. **Chosen: one URL field with per-service help**, by
the user: pick a service, the field shows an example URL and a link to that service's Apprise
documentation page; "Other" accepts any Apprise URL.

## Events

Each channel subscribes to any subset of these events. Event keys are stable config values.

| Key | Label in UI | Sent when | Message content |
|---|---|---|---|
| `leaving_soon` | Leaving soon | A run adds titles to the grace queue | per rule: action, due date, count, size, titles |
| `action_done` | Action done | A run executes actions successfully (from the queue or directly) | per rule: action, count, freed size, titles |
| `action_failed` | Action failed | An action fails, or succeeds with side-effect errors (Plex, Seerr, queue cleanup) or rule warnings | per rule: titles with the redacted reason |
| `left_queue` | Left the queue | Queued titles no longer match and are dropped, or are rescued (CLI or web) | per rule: titles, and "rescued" or "no longer matches" |
| `run_failed` | Run failed | A real run cannot complete: it raises before or during evaluation (for example an integration is unreachable in preflight) | the redacted error and, when known, the rule |
| `list_failed` | List refresh failed | A list feed refresh fails (scheduled, CLI or web) | list name and redacted error |

Rules:

- A run sends at most one message per event per channel. The message groups by rule.
- A message lists at most 10 titles per rule, then "…and N more".
- A run in which nothing happened for an event sends nothing for that event.
- Preview rules and dry runs send nothing.
- Events report what actually happened. In an interactive run, declined or skipped titles are not
  reported, but titles that were queued anyway (the grace queue is filled before `confirm`) still
  produce `leaving_soon`, so nothing is deleted later without warning. *Builder's call, made in
  review.*
- Events do not overlap: a failed action is only `action_failed`, a failed list refresh only
  `list_failed`, and `run_failed` only covers a run that could not complete. A channel that wants
  every problem subscribes to all three. *Builder's call, made in review.*
- Unknown data alone ("required data unavailable for N titles") is not an event in this version.

Example (`leaving_soon`, markdown body):

```text
Excludarr: 12 titles leaving soon

**Streaming duplicates** (delete files on 2026-12-13, 84.2 GB)
- Alien (1979)
- Arrival (2016)
- …and 10 more
```

## Configuration

A new optional top-level `notifications` mapping in the YAML, keyed by a stable channel id:

```yaml
notifications:
  discord:                      # stable id: never changes, even when the name does
    name: Discord               # display name
    service: discord            # UI hint only; Apprise reads the URL scheme
    apprise_url: "${DISCORD_APPRISE_URL}"
    events: [leaving_soon, action_done, action_failed, run_failed]
    enabled: true               # default true
```

- The key is a slug (`[a-z0-9-]+`). The UI generates it from the name when a channel is created
  (`discord`, `discord-2`, …) and never changes it. *Builder's call, made in review:* a mapping
  instead of a list, so the existing dict-based secret merge in `config_store._merge` keeps a
  stored `apprise_url` per channel when a patch omits it, and the test endpoint finds the stored
  URL by id. A list would lose or swap secrets on rename, reorder or removal.
- `name`: optional display name, defaults to the id; shown in the UI and in delivery logs.
- `service`: optional string used only by the UI to pick help text (`discord`, `telegram`,
  `ntfy`, `pushover`, `email`, `slack`, `gotify`, `other`). Defaults to `other`.
- `apprise_url`: required, a secret. Validation: non-empty and accepted by Apprise
  (`Apprise().add(url)` returns true), so a typo fails `config validate` and the UI save.
- `events`: list of event keys from the table above; unknown keys are a validation error.
  An empty list is allowed (channel kept but silent).
- `${VAR}` substitution works as for every other string value.
- `apprise_url` is added to `config_store.SECRET_KEYS` (write-only in the UI and API, kept when a
  patch omits it, rejected when it contains `${`) and to the `diagnostics.safe_error` redaction.

## Delivery

- A new module `notifications.py` owns event collection, message formatting and sending.
- Sending uses `apprise.Apprise` with one instance per channel and a short per-channel timeout so a
  dead service cannot hold the run for long. Each channel is sent independently; one failing
  channel does not stop the others.
- Delivery happens after the run's work is done (after the execution lock is released is
  preferred), synchronously in the same process.
- A delivery failure is logged as a warning with the channel name and a redacted reason. It never
  raises into the run, never changes the run's outcome or exit code, and is not retried.
- `run_failed` must also fire for rules that completed before a later failure: the rules that
  finished still produce their `leaving_soon`, `action_done`, `action_failed` and `left_queue`
  summaries, followed by `run_failed`.

## Where events are produced

- **Rule runs:** `execution.execute_rules` is the single entry for CLI `run`, the daemon and the
  web scheduler. With `dry_run=False` it collects the `RuleReport`s (via `on_rule_complete` or the
  returned list), builds the events and delivers them; on an exception it delivers what completed
  plus `run_failed`, then re-raises. Data per event comes from `RuleReport`: `queued` →
  `leaving_soon`; `executed` with `ok` and no side-effect errors → `action_done`; failed results,
  side-effect errors and `warnings` → `action_failed`; `dropped` → `left_queue`.
- **Rescue:** CLI `rescue` and web `POST /api/rescue` send `left_queue` ("rescued") for the one
  title.
- **List feeds:** `execution.execute_feed` sends `list_failed` when `refresh_list` raises and
  `publish=True`.
- **Daemon:** preflight failures raise inside `execute_rules`, which already sends `run_failed`.
  The daemon adds no notifications of its own, so a batch failure is reported once. A run skipped
  because another process holds the execution lock (`WorkBusy`, or a manual CLI run that the
  daemon blocks) is not a failure and sends nothing. *Builder's call, made in review.*

## Web UI

- Settings gets a new **Notifications** section (route `settings/notifications`) next to
  Connections, Streaming and General.
- It lists the channels as cards (name, service, enabled, event count) with "Add channel".
- Editing a channel opens a modal like the Connections modal:
  - Name.
  - Service select. Changing it updates the URL field's placeholder (an example Apprise URL) and a
    "How to get this" link to that service's Apprise wiki page. "Other" links to the Apprise
    services overview.
  - Apprise URL, a password-style input. When stored: placeholder "••••••••" and help "Stored.
    Leave empty to keep it.", exactly like integration secrets.
  - Enabled toggle.
  - One checkbox per event with its label from the table above.
  - Footer: Remove, Test, Save.
- **Test** calls `POST /api/notifications/test` with the draft. The server merges the stored
  `apprise_url` when the draft omits it (same pattern as `web/integrations.check_connection`),
  sends a short "Excludarr test notification", and returns success or a generic redacted error.
- Saving uses the existing `PATCH /api/config` with revision check, patching
  `notifications.<id>`; removing a channel patches `notifications.<id>: null`, as Connections does
  for integrations.

## CLI

- `excludarr notifications test [--name NAME]` sends the test message to one or all enabled
  channels and reports per channel whether it was delivered. This lets YAML-only users verify
  their setup.

## Testing

- No network: tests replace the Apprise send call with a fake that records title, body and URL.
- Unit tests for event building from `RuleReport` fixtures, the 10-title cap, grouping by rule, and
  "no event, no message".
- Integration tests through `execute_rules`: a real run notifies; preview, dry run and declined
  runs do not; a delivery exception does not change the run result; a preflight failure sends
  `run_failed`.
- Config tests: unknown event key, invalid Apprise URL, secret redaction in `config_store` and
  `safe_error`.
- Web tests: test endpoint uses the stored secret, never returns it; config read never contains it.
- Frontend test: the Notifications section renders, changes help per service and saves events.

## Left to the builder

- Exact message wording and markdown, within the example's shape.
- The per-service example URLs and wiki links.
- Timeout value per channel.
- Whether the test endpoint and CLI share one helper.
