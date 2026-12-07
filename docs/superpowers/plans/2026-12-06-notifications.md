# Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send one Apprise summary per event per real run to user-configured channels, configurable and testable in the web UI.

**Architecture:** A `notifications` mapping in the YAML (pydantic model in `config.py`) holds channels. `notifications.py` turns `RuleReport`s and failures into `(title, body)` messages and delivers them through Apprise, never raising. `execution.execute_rules` / `execute_feed` and both rescue paths call it. The web UI gets a Settings → Notifications section and a test endpoint; the CLI gets `notifications test`.

**Tech Stack:** Python 3.12+, pydantic, Apprise 2.4 (new dependency), FastAPI, Typer, React/TypeScript (Vite), pytest, node:test + JSDOM.

**Spec:** `docs/superpowers/specs/2026-12-06-notifications-design.md`

## Global Constraints

- Event keys, exactly: `leaving_soon`, `action_done`, `action_failed`, `left_queue`, `run_failed`, `list_failed`. UI labels: Leaving soon, Action done, Action failed, Left the queue, Run failed, List refresh failed.
- At most one message per event per channel per run, grouped by rule; at most 10 titles per rule, then `…and N more`.
- Nothing is sent for preview rules, dry runs, `excludarr preview`, web preview, or `execute_feed(publish=False)`.
- Events do not overlap: failed action → only `action_failed`; failed list refresh → only `list_failed`; `run_failed` only when a real run raises. `WorkBusy` sends nothing.
- A delivery or formatting failure never raises into the caller, never changes a run's result or exit code; it is logged as a warning with the channel id and a `safe_error`-redacted reason.
- `apprise_url` is a secret: in `config_store.SECRET_KEYS` and in `diagnostics.safe_error` redaction; never returned by any API.
- Channel ids match `^[a-z0-9-]+$`; `name` defaults to the id; `service` defaults to `other`; `enabled` defaults to `true`.
- Apprise dependency: `apprise>=2.4,<3`.
- Conventional commits, no AI attribution. Line length 100 (ruff).

## Review Focus

- A delivery error whose text contains the Apprise URL (token) must not reach the log → Task 2 test `test_delivery_failure_is_logged_redacted`.
- `enabled: false` channels and channels with `events: []` receive nothing → Task 2 test `test_disabled_and_unsubscribed_channels_get_nothing`.
- A bug while building messages must not break a run → Task 3 test `test_notification_bug_does_not_break_run`.
- A run where only preview rules ran, or nothing changed, sends nothing at all → Task 3 test `test_quiet_run_sends_nothing`.
- Titles from several rules over the 10-title cap: the cap is per rule, the count in the title is the total → Task 2 test `test_cap_is_per_rule_and_total_in_title`.

---

### Task 1: Channel config, secret handling, dependency

**Files:**
- Modify: `pyproject.toml` (dependencies: add `"apprise>=2.4,<3"`)
- Modify: `src/excludarr/config.py` (new `NotificationChannel`, `Config.notifications`)
- Modify: `src/excludarr/config_store.py:22` (`SECRET_KEYS`)
- Modify: `src/excludarr/diagnostics.py:14` (redacted field names)
- Test: `tests/test_config.py`, `tests/test_config_store.py`

**Interfaces:**
- Produces:
  - `EVENTS: dict[str, str]` in `config.py`, ordered as in Global Constraints, key → UI label.
  - `class NotificationChannel(BaseModel)` (`extra="forbid"`): `name: str | None = None`, `service: str = "other"`, `apprise_url: str`, `events: list[str] = []`, `enabled: bool = True`. Validators: `apprise_url` non-empty and `apprise.Apprise().add(v)` is true, else `ValueError("apprise_url is not a valid Apprise URL")`; every event in `EVENTS`, else `ValueError(f"unknown notification event {e!r}")`.
  - `Config.notifications: dict[str, NotificationChannel] = {}`; a model validator rejects ids not matching `^[a-z0-9-]+$` with `ConfigError(f"invalid notification id {id!r}")`.
  - Display name everywhere: `channel.name or channel_id` (the model does not know its id).

- [ ] **Step 1: Write failing tests**

```python
# tests/test_config.py
def test_notification_channels_validate(minimal_cfg):
    cfg = Config.model_validate({**minimal_cfg, "notifications": {
        "discord": {"apprise_url": "json://localhost/hook", "events": ["leaving_soon", "run_failed"]}}})
    ch = cfg.notifications["discord"]
    assert (ch.service, ch.enabled, ch.name) == ("other", True, None)
    for bad in ({"apprise_url": "nope://x"}, {"apprise_url": "json://localhost", "events": ["deleted"]},
                {"apprise_url": ""}):
        with pytest.raises((ValueError, ConfigError)):
            Config.model_validate({**minimal_cfg, "notifications": {"d": bad}})
    with pytest.raises((ValueError, ConfigError)):
        Config.model_validate({**minimal_cfg, "notifications": {"Bad Id": {"apprise_url": "json://localhost"}}})

def test_safe_error_redacts_apprise_url(minimal_cfg):
    cfg = Config.model_validate({**minimal_cfg, "notifications": {"d": {"apprise_url": "json://secret-host/tok"}}})
    assert "secret-host" not in safe_error(cfg, "failed json://secret-host/tok")
```

```python
# tests/test_config_store.py
def test_apprise_url_is_write_only_and_kept_per_channel(tmp_path):
    store = ConfigStore(tmp_path / "excludarr.yml")
    doc = store.update({**setup_document(), "notifications": {
        "a": {"apprise_url": "json://host-a/x"}, "b": {"apprise_url": "json://host-b/y"}}}, "absent")
    assert "host-a" not in str(doc.data) and doc.secrets["notifications.a.apprise_url"]["configured"]
    doc = store.update({"notifications": {"a": {"name": "Renamed", "events": ["run_failed"]}, "b": None}}, doc.revision)
    cfg = load_config(tmp_path / "excludarr.yml")[0]
    assert cfg.notifications["a"].apprise_url == "json://host-a/x" and "b" not in cfg.notifications
```

- [ ] **Step 2: Run them, expect FAIL** — `.venv/bin/pytest -q tests/test_config.py tests/test_config_store.py -k "notification or apprise"` → fails (no `notifications` field).
- [ ] **Step 3: Implement** the interfaces above; `pip install -e '.[dev]'` after editing `pyproject.toml`. Import `apprise` lazily inside the validator so CLI start-up stays fast.
- [ ] **Step 4: Run tests, expect PASS**, then the full suite and ruff.
- [ ] **Step 5: Commit** — `feat(notifications): add notification channel config`

---

### Task 2: Message building and delivery

**Files:**
- Create: `src/excludarr/notifications.py`
- Test: `tests/test_notifications.py`, `tests/conftest.py` (shared `sent` fixture)

**Interfaces:**
- Consumes: `EVENTS`, `NotificationChannel`, `Config.notifications` (Task 1); `engine.RuleReport`, `engine.Match`, `actions.ActionResult`; `preview.action_description(rule)`; `diagnostics.safe_error`.
- Produces (all in `notifications.py`):
  - `Message = tuple[str, str]` — `(title, markdown body)`.
  - `run_messages(reports: list[RuleReport]) -> dict[str, Message]` — keys among `leaving_soon`, `action_done`, `action_failed`, `left_queue`; an event with nothing to say is absent. Reports of preview rules are ignored.
  - `run_failed_message(error: str) -> Message`, `list_failed_message(name: str, error: str) -> Message`, `rescued_message(rule: str, title: str) -> Message` (event `left_queue`).
  - `deliver(config: Config, event: str, message: Message) -> None` — sends to every channel with `enabled` and `event in events`; catches every exception per channel and logs `log.warning("Notification %s failed: %s", channel_id, safe_error(config, error))`.
  - `notify_run(config: Config, reports: list[RuleReport], error: BaseException | None = None) -> None` — `deliver`s each of `run_messages(reports)`, then `run_failed` when `error` is given (error text via `safe_error`). Wraps everything in `try/except Exception` + warning, so it never raises.
  - `send_test(channel: NotificationChannel) -> None` — sends `("Excludarr test notification", "If you can read this, notifications work.")`; raises `ConfigError("Notification failed; check the Apprise URL")` on failure.
  - `_send(url: str, title: str, body: str) -> None` — the only Apprise call: `Apprise().add(url)` then `notify(title=..., body=..., body_format=NotifyFormat.MARKDOWN)`; raises `RuntimeError("delivery failed")` when `notify` returns false. Tests monkeypatch this. Keep each channel's delivery bounded to a few seconds: check Apprise's default connect/read timeouts and only pass explicit ones (its `cto`/`rto` options) if the defaults are longer than about 5 s.

Message rules (titles pinned for tests; body wording is the builder's within this shape):
- `leaving_soon`: title `Excludarr: {n} titles leaving soon`; per rule `**{rule}** ({action} on {YYYY-MM-DD}, {size})` from `report.queued` (date = earliest due, size = sum of `item.size_bytes`).
- `action_done`: title `Excludarr: {n} actions done`; per rule `**{rule}** ({action}, {freed} freed)` from `executed` with `ok` and no `side_effect_errors`.
- `action_failed`: title `Excludarr: {n} actions failed`; per rule the titles of failed results or results with `side_effect_errors`, each with its `detail`/errors, plus `report.warnings` lines. `n` counts titles plus warnings.
- `left_queue`: title `Excludarr: {n} titles left the queue`; per rule the `report.dropped` titles with "no longer matches". `rescued_message`: title `Excludarr: 1 title left the queue`, body `**{rule}**\n- {title} (rescued)`.
- `run_failed_message`: title `Excludarr: run failed`; `list_failed_message`: title `Excludarr: list refresh failed`, body names the list.
- Each rule lists at most 10 titles, then `- …and {k} more`. Sizes use the existing byte formatter in `output.py`/`reporting.py` if one exists, else `f"{b / 1e9:.1f} GB"`.

- [ ] **Step 1: Write failing tests** (build `RuleReport`s directly with a `Rule` from `Config.model_validate` and `MediaItem`s). Add to `tests/conftest.py` a `sent` fixture: a list that records `(url, title, body)` via `monkeypatch.setattr(notifications, "_send", lambda url, t, b: sent.append((url, t, b)))`; Tasks 3 and 4 reuse it.

```python
def test_run_messages_per_event(): ...
    # queued 2 → "Excludarr: 2 titles leaving soon" with due date 2026-01-08
    # executed ok 1 + failed 1 + ok-with-side-effect-error 1 → action_done n=1, action_failed n=2
    # dropped ["Old"] → left_queue body contains "Old" and "no longer matches"
    # preview rule report with queued items → contributes nothing

def test_cap_is_per_rule_and_total_in_title():
    # rule A queues 12, rule B queues 3 → title "15 titles", A shows 10 + "…and 2 more", B shows 3

def test_disabled_and_unsubscribed_channels_get_nothing(sent):
    # channels: on (events [leaving_soon]), off (enabled False), mute (events [])
    # deliver(config, "leaving_soon", msg) → sent URLs == [on's url]; deliver(..., "run_failed") → none

def test_delivery_failure_is_logged_redacted(caplog, monkeypatch):
    # _send raises RuntimeError("POST json://secret-host/tok failed"); second channel still receives
    # "secret-host" not in caplog.text; channel id in caplog.text

def test_notify_run_adds_run_failed_after_completed_rules(sent):
    # notify_run(cfg, [report_with_queued], error=IntegrationError("radarr", "down", None))
    # titles sent in order: "...leaving soon", "Excludarr: run failed"

def test_send_test_raises_config_error(monkeypatch):
    # _send raises → ConfigError("Notification failed; check the Apprise URL")
```

- [ ] **Step 2: Run, expect FAIL** — `.venv/bin/pytest -q tests/test_notifications.py` → ImportError.
- [ ] **Step 3: Implement** `notifications.py` per the interfaces.
- [ ] **Step 4: Run, expect PASS**; full suite + ruff.
- [ ] **Step 5: Commit** — `feat(notifications): build and deliver run summaries`

---

### Task 3: Wire events into runs, feeds and rescue

**Files:**
- Modify: `src/excludarr/execution.py` (`execute_rules`, `execute_feed`)
- Modify: `src/excludarr/cli.py:551` (rescue) and `src/excludarr/web/app.py` (`rescue_item`)
- Test: `tests/test_engine.py` (extend `env["make"]` with `config: dict | None = None` merged into `Config.model_validate`), `tests/test_cli_commands.py`, `tests/test_web_api.py`

**Interfaces:**
- Consumes: `notify_run`, `deliver`, `list_failed_message`, `rescued_message` (Task 2); `locking.WorkBusy`.
- Produces: `execute_rules(ctx, *, dry_run, on_acquired=None, **kwargs)` (unchanged signature) notifies when `dry_run` is false; `execute_feed(...)` (unchanged signature) notifies `list_failed` when `publish` is true.

Behaviour:
- `execute_rules`: when not `dry_run`, chain a collector onto `kwargs["on_rule_complete"]` (keep the caller's callback). Call `notify_run(ctx.config, completed)` after the `with` block (lock released). On `WorkBusy`: re-raise without notifying. On any other `Exception`: `notify_run(ctx.config, completed, error=error)`, then re-raise.
- `execute_feed`: on an exception other than `WorkBusy` with `publish=True`: `deliver(config, "list_failed", list_failed_message(slug, safe_error(config, error)))`, then re-raise.
- Rescue (CLI and web): after `queue_remove`, `deliver(config, "left_queue", rescued_message(rule, row.title))`.

- [ ] **Step 1: Write failing tests** (tests patch `notifications._send` to record):

```python
# tests/test_engine.py
def test_real_run_notifies_and_dry_run_does_not(env, sent):
    # rule with grace_period "7d", movie(1); config notifications {"d": {"apprise_url": "json://localhost/h", "events": ["leaving_soon"]}}
    # execute_rules(ctx, dry_run=True) → sent == []
    # execute_rules(ctx, dry_run=False) → one message, title "Excludarr: 1 titles leaving soon"

def test_quiet_run_sends_nothing(env, sent):
    # only preview rules (preview True) and a rule matching nothing → sent == []

def test_preflight_failure_sends_run_failed_and_reraises(env, sent, monkeypatch):
    # make ctx.provider_ids (or build_radarr_items) raise IntegrationError → execute_rules raises
    # sent titles == ["Excludarr: run failed"]

def test_work_busy_sends_nothing(env, sent, monkeypatch):
    # hold execution_lock for the repo url, then execute_rules(..., dry_run=False) raises WorkBusy; sent == []

def test_notification_bug_does_not_break_run(env, monkeypatch):
    # monkeypatch notifications.run_messages to raise → execute_rules returns reports, no exception
```

```python
# tests/test_cli_commands.py
def test_rescue_sends_left_queue(env, sent): ...   # title "Excludarr: 1 title left the queue", body has "(rescued)"
# tests/test_web_api.py
def test_list_refresh_failure_notifies(tmp_path, respx_mock, sent): ...  # source 500 → refresh 422, sent title "Excludarr: list refresh failed", no apikey in body
```

- [ ] **Step 2: Run, expect FAIL** — `.venv/bin/pytest -q tests/test_engine.py tests/test_cli_commands.py tests/test_web_api.py -k "notif or rescue_sends or quiet or preflight or busy or list_refresh_failure"`.
- [ ] **Step 3: Implement** the behaviour above.
- [ ] **Step 4: Run, expect PASS**; full suite + ruff.
- [ ] **Step 5: Commit** — `feat(notifications): notify on runs, rescues and list failures`

---

### Task 4: Test command and endpoint

**Files:**
- Modify: `src/excludarr/cli.py` (new `notifications` Typer group with `test`)
- Modify: `src/excludarr/web/app.py` (new `POST /api/notifications/test`)
- Modify: `src/excludarr/output.py` (table for the CLI result)
- Test: `tests/test_cli_commands.py`, `tests/test_web_api.py`

**Interfaces:**
- Consumes: `send_test` (Task 2), `NotificationChannel` (Task 1), `config._subst`, `ConfigStore._bytes/_tree` (same pattern as `web/integrations.check_connection`).
- Produces:
  - CLI `excludarr notifications test [--name ID] [-o table|json|yaml]`: tests every enabled channel (or only `ID`, enabled or not); doc `items: [{"id", "name", "delivered": bool, "error": str | None}]`; exit code 2 when any channel failed; unknown `--name` → `ConfigError(f"unknown notification channel {id!r}")`.
  - `POST /api/notifications/test` body `{"id": str, ...draft}`: merges stored raw `notifications[id]` with the draft (draft wins), `_subst`, validates `NotificationChannel`, calls `send_test`; returns `{"delivered": true}`; any failure → `ConfigError("Notification failed; check the Apprise URL")` (422). The response never contains the URL.

- [ ] **Step 1: Write failing tests**

```python
def test_notifications_test_command(env, sent): ...
    # two enabled channels, one disabled; _send fails for one → exit 2, json items delivered [True, False], disabled absent
    # --name disabled-id → tested; --name nope → exit 1 "unknown notification channel"

def test_notification_test_endpoint_uses_stored_url(tmp_path, sent):
    # store channel "d" with apprise_url json://stored-host/x; POST {"id": "d", "events": []} with session + CSRF
    # → 200 {"delivered": True}; sent url == stored url; "stored-host" not in response text
    # POST without session → 401
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS**; full suite + ruff.
- [ ] **Step 5: Commit** — `feat(notifications): add test command and endpoint`

---

### Task 5: Settings → Notifications in the web UI, docs

**Files:**
- Modify: `ui/app/src/lib.ts` (service help + events)
- Modify: `ui/app/src/Settings.tsx` (new section, form)
- Modify: `ui/app/src/main.tsx:34-36` (route `settings/notifications`, label "Notifications")
- Test: `ui/app/tests/app.test.mjs`
- Docs: `README.md` (config section: `notifications` example), `docs/web-ui.md` (one paragraph)

**Interfaces:**
- Consumes: `PATCH /api/config` via `save`, `POST /api/notifications/test` (Task 4), `doc.secrets["notifications.<id>.apprise_url"]`.
- Produces:
  - `lib.ts`: `NOTIFY_EVENTS: [string, string][]` (Global Constraints order and labels); `NOTIFY_SERVICES: Record<string, { label: string; example: string; docs: string }>` for `discord`, `telegram`, `ntfy`, `pushover`, `email`, `slack`, `gotify`, `other` (examples like `discord://webhook_id/webhook_token`, `tgram://bot_token/chat_id`; `docs` = the Apprise wiki page per service, `other` = the services overview); `channelId(name: string, taken: string[]): string` (lowercase, non-`[a-z0-9]` runs → `-`, trimmed, fallback `channel`, suffix `-2`, `-3` … while taken).
  - `Settings` section `notifications`: cards (name, service label, `Pill` "Enabled"/"Disabled", "{k} events") plus "Add channel"; modal like Connections with fields Name, Service (select), Apprise URL (password input; stored → placeholder `••••••••`, help "Stored. Leave empty to keep it."; example as placeholder otherwise; "How to get this" link to `docs`), Enabled checkbox, one checkbox per event; footer Remove / Test / Save. New channel defaults: `service: "discord"`, `enabled: true`, events all except `left_queue`. Save → `save({ notifications: { [id]: draft } })` (id from `channelId` for a new channel, unchanged for an existing one); Remove → `save({ notifications: { [id]: null } })`; Test → `api("/notifications/test", { id, ...draft })`, status "Sent".

- [ ] **Step 1: Write failing frontend test** `"notifications settings add a channel with per-service help and events"`: render at `#/settings/notifications` with an empty `notifications`; click "Add channel"; select service `telegram` → URL input placeholder contains `tgram://`; untick "Action done", type name "My Phone" and a URL; submit → the recorded `PATCH /api/config` body has `patch.notifications["my-phone"]` with `service: "telegram"` and events without `action_done`. A second render with a stored channel shows the `••••••••` placeholder and never puts a URL in the page.
- [ ] **Step 2: Run, expect FAIL** — `cd ui/app && npm test`.
- [ ] **Step 3: Implement** lib, section, route; docs.
- [ ] **Step 4: Run, expect PASS** — `npm test` (typecheck + build + tests), backend suite + ruff.
- [ ] **Step 5: Commit** — `feat(web): configure notifications in settings`
