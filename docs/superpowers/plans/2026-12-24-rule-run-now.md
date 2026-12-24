# Run now Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Execute one active rule from the web UI after a preview and a confirmation.

**Architecture:** `POST /api/rules/run` validates the request and calls `execute_rules` for one rule.
One `RunNow` React component (button plus dialog) serves the rule list and the editor.

**Spec:** `docs/superpowers/specs/2026-12-24-rule-run-now-design.md`

## Global Constraints

- No new dependencies. Nothing is committed without an explicit request.
- The grace period, execution lock, notifications and history behave as in a scheduled run.

## Review Focus

- Double submit: a preview allows one run, so a repeated request returns 409.
- Lock held by another run: 409 with a readable message, and the preview stays usable.
- Rule changed, paused or preview only since the preview: 409 or 422 and no action.
- Failure halfway: a redacted message that points to Activity.

### Task 1: API

**Files:** `src/excludarr/web/service.py`, `src/excludarr/web/app.py`, `tests/test_web_api.py`

**Produces:** `service.run_rule(config, repo, name, on_acquired) -> dict` and
`POST /api/rules/run {name, revision, confirmed}` returning `{executed, queued, failed, warnings}`.

- [x] Write failing tests: guards, grace queueing, busy lock, single use, failure message
- [x] Implement and run `.venv/bin/pytest -q tests/test_web_api.py`

### Task 2: UI

**Files:** `ui/app/src/Rules.tsx`, `ui/app/src/preview.ts`, `ui/app/src/style.css`,
`ui/app/tests/app.test.mjs`, `docs/web-ui.md`

**Consumes:** the Task 1 endpoint and `/api/preview {rule}`.

- [x] Write failing tests: dialog counts, request body, disabled for inactive rules and unsaved edits
- [x] Implement and run `npm test` in `ui/app`
- [x] Update `docs/web-ui.md`
