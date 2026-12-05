# Web UI self-service: list key, password, Docker default

## Intent

A normal user should run Excludarr without ever opening `excludarr.yml`. Start the container, create
a password in the browser, configure everything in the UI. The YAML file stays the single source of
truth that the UI writes and the CLI/cron read; both keep working side by side.

Three gaps block that today:

1. The list API key is write-only, so users must dig it out of the YAML to configure Radarr/Sonarr.
2. The administrator password cannot be changed in the UI.
3. The Docker image starts the CLI help by default, not the web UI.

## Goals

- Show, copy and generate the list API key in the Lists screen.
- Change the administrator password in Settings.
- `docker run ghcr.io/haijeploeg/excludarr` (no arguments) starts the web UI on port 8989.

## Non-goals

- Moving configuration out of YAML or into the database.
- Revealing any other secret (Radarr, Sonarr, Tautulli, Seerr, Plex, TMDB, Trakt tokens stay
  write-only).
- Multiple users, password recovery by email.

## Approaches (list key)

1. **Dedicated reveal endpoint (chosen).** The Lists screen fetches the key from a dedicated
   authenticated endpoint and shows it masked. The key never appears in the normal config response.
2. Include the key in `GET /api/config`: simpler, but the key travels in every config response.
3. Show once at generation: safest, but the user cannot copy it again later, which is the point.

## Design

**List key reveal.** `GET /api/feed-key` (authenticated, no-store) returns
`{"api_key": ..., "source": "file"|"environment"}` using the resolved runtime value, or 404 when no
key is configured. Lists → Feed access loads the key masked when the screen opens, with an eye toggle and a copy
button. A "Generate key" button fills the field with 32 random bytes (base64url) from the
browser's `crypto.getRandomValues`, saved through the existing config save
(explicit secret replacement). When the key comes from the environment, the UI says so; generating
replaces the placeholder only after explicit confirmation.

**Password change.** `POST /api/auth/password` with `{current, new}` (CSRF + session required). The
current password is verified with the existing login rate limit; the new one needs at least 12
characters, as at setup. The hash file is rewritten atomically (temp file, fsync, replace, mode
0600). All other sessions are revoked; the caller's session stays valid. Settings gets a "Password"
section with current/new/confirm fields.

**Docker default.** `entrypoint.sh`: with no arguments and no `CRON_MODE`, run
`excludarr web --host 0.0.0.0 --port 8989`. Any explicit command (`run`, `preview`, `daemon`, ...)
and `CRON_MODE=true` behave as before. Add `EXPOSE 8989`; README and `docs/web-ui.md` show the
`-p 8989:8989` quick start.

## Constraints

- Keys and passwords never appear in logs, error text or query strings.
- CLI, daemon, cron and list feeds keep their behavior; the feed key still never opens the UI.
- Conventional commits; the Docker default change is a `feat` (not breaking: the old default only
  printed help).

## Left to the builder

Exact component layout, copy, and test file placement, following existing patterns
(`tests/test_web_auth.py`, `tests/test_web_api.py`, `ui/app/tests`).
