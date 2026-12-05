# Web UI Self-Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** List key reveal/copy/generate, administrator password change, and the web UI as the Docker default.

**Architecture:** Two small authenticated FastAPI routes in `web/app.py` (key reveal, password change) backed by `Auth` in `web/auth.py`; UI additions in `Lists.tsx` and `Settings.tsx`; an argument-less branch in `entrypoint.sh`.

**Tech Stack:** FastAPI, pydantic, stdlib `hashlib.scrypt`/`secrets`, React/TypeScript, lucide-react icons.

**Spec:** `docs/superpowers/specs/2026-12-05-web-ui-self-service-design.md`

## Global Constraints

- Only `list_proxy.api_key` is revealable; every other secret stays write-only.
- New password minimum 12 characters, maximum 1024 (as `Setup`).
- Secrets never in logs, error text or query strings; responses keep `Cache-Control: no-store`.
- CLI, daemon, `CRON_MODE=true` and list feeds unchanged. Never commit unprompted.

## Review Focus

- Wrong current password repeated: rate limit applies (429 after 10 failures), hash file unchanged.
- Password change: other sessions are revoked, the caller's session keeps working.
- Environment-backed key: reveal returns the resolved value with `source: environment`; saving the unchanged revealed value must not replace the placeholder.
- No list proxy configured: reveal returns 404, UI offers Generate.
- Docker with explicit args (`--version`, `run`) must not start the web server.

### Task 1: List key reveal endpoint and UI

**Files:** Modify `src/excludarr/web/app.py`, `ui/app/src/Lists.tsx`; Test `tests/test_web_api.py`.

**Interfaces:** Produces `GET /api/feed-key -> {"api_key": str, "source": "file"|"environment"}`; 404 `"No list API key configured"` when absent.

- [x] Write `test_list_key_reveal_requires_session_and_reports_source`: 401 without session; 404 before list proxy exists; after saving `api_key: "feed-secret"` returns `{"api_key": "feed-secret", "source": "file"}`; `"feed-secret"` not in `GET /api/config` text.
- [x] Run `.venv/bin/pytest tests/test_web_api.py -k list_key -q`; expect FAIL (404 route).
- [x] Implement the route from `store.load_runtime()` config and `store.read().secrets["list_proxy.api_key"]["source"]`.
- [x] Run the test; expect PASS.
- [x] UI: Feed access key field gets eye toggle (`Eye`/`EyeOff`), Copy and Generate buttons. Reveal/copy fetch the stored key once; Save is enabled only when the field differs from the stored value; saving over an environment-sourced key asks `window.confirm` first. Generate fills 32 random bytes base64url from `crypto.getRandomValues` and reveals the field.

### Task 2: Password change

**Files:** Modify `src/excludarr/web/auth.py`, `src/excludarr/web/app.py`, `ui/app/src/Settings.tsx`; Test `tests/test_web_auth.py`.

**Interfaces:** `Auth.change_password(current: str, new: str, keep: str) -> bool` (False when current is wrong; rewrites hash atomically with mode 0600; drops all sessions except `keep`). Route `POST /api/auth/password` body `{current: str(1..1024), new: str(12..1024)}` → `{"ok": true}`; 401 `"Current password is incorrect"` on mismatch (counts as a failed attempt).

- [x] Write `test_password_change_revokes_other_sessions`: second client session exists; wrong current → 401 and file bytes unchanged; short new → 422; valid change → 200, old password login fails, new succeeds, caller still authenticated, other client gets 401.
- [x] Run it; expect FAIL.
- [x] Implement: shared `_write(record)` (temp file in same dir, fsync, `os.replace`, chmod 0600) used by `setup` and `change_password`.
- [x] Run auth tests; expect PASS.
- [x] UI: Settings → General gets a "Password" section (current, new, confirm; confirm mismatch blocks submit; success shows status "Password changed").

### Task 3: Docker default

**Files:** Modify `entrypoint.sh`, `Dockerfile` (`EXPOSE 8989`), `README.md`, `docs/web-ui.md`.

- [x] `entrypoint.sh`: when `$#` is 0, `exec excludarr web --host 0.0.0.0 --port 8989`.
- [x] Verify: `docker build -t excludarr:dev .`; `docker run --rm excludarr:dev --version` prints the version; `docker run -d -p 18999:8989 excludarr:dev` then `curl -s localhost:18999/api/auth/status` returns `setup_required: true`.

### Task 4: Verification

- [x] `.venv/bin/pytest -q`, `ruff format --check`, `ruff check`, `cd ui/app && npm test`.
- [x] Rebuild dev web (`make dev-web`) and check in the browser: reveal/copy/generate key, password change.
