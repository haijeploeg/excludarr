# AGENTS.md

This file provides guidance to coding agents working in this repository.

## What this is

Excludarr v2 is a Typer CLI rule engine for Radarr (movies) and Sonarr (series). YAML rules (conditions plus an action) decide what is deleted, unmonitored, monitored, tagged or import-excluded. JustWatch availability is one condition among Radarr/Sonarr, Tautulli and Seerr data. Spec: `docs/superpowers/specs/2026-11-05-library-rules-design.md` (binding).

## Current state

- v2 is a breaking rewrite (src layout, hatchling, version 2.0.0) of the v1 poetry/pyarr code. v1 history: the canonical v1 source was `github.com/excludarr/excludarr` (remote `org`); `origin/v2` is an abandoned Django rewrite.
- Start new work in the normal project checkout on a new branch based on the latest `origin/develop`. Do not create worktrees unless the user explicitly requests one.
- Never commit unprompted (user rule). Never add AI attribution (Co-Authored-By, "Generated with") to commits or PRs.
- `develop` is the integration branch: PRs (including Renovate, config in `renovate.json`) target `develop`; a release happens only when a `develop` → `main` PR is merged.
- Releases are automatic on `main`: `.github/workflows/ci.yml` runs lint + tests, then python-semantic-release (config in `pyproject.toml`) versions from Conventional Commits and publishes to PyPI (trusted publishing) and `ghcr.io/haijeploeg/excludarr`. Merge PRs with a merge commit; rebase is allowed into `develop` but never for the `develop` → `main` PR; the release tool skips merge commits and reads the commits inside, so every commit message must be conventional.

## Commands

```bash
python3.14 -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/pytest -q                                  # no network: respx + fakes
.venv/bin/ruff format src tests && .venv/bin/ruff check src tests   # line length 100
.venv/bin/excludarr --config .examples/excludarr-example.yml config validate
docker build -t excludarr:dev . && docker run --rm excludarr:dev --version
```

## Architecture (`src/excludarr`)

- `cli.py`: Typer app (`run`, `preview`, `queue`, `rescue`, `history`, `exceptions`, `providers`, `config`); thin layer over the core. `output.py` renders rich tables.
- `config.py`: pydantic models (`Config`, `Rule`, `Integrations`, `Profile`), `${VAR}` substitution inside parsed string values (after YAML parsing, so values never become YAML or leak into parse errors), config search path, URL normalization.
- `conditions.py`: leaf registry `LEAVES` (name, parse, evaluate, label, required integrations, targets/levels) plus `all`/`any`/`not` parsing. Three-valued logic: `True`/`False`/`None` (unknown). A rule acts only when `when` is True and `unless` is False.
- `items.py`: `MediaItem` (movie, series, season, episode with inherited series attributes). `facts.py`: lazy lookups (streaming, watch, requests) that return `None` when unknown. `watch()` matches Tautulli history on the live and the stored Plex rating keys.
- `engine.py`: evaluates rules in file order, preview, grace queue, exceptions, Leaving Soon collection. `actions.py`: executes an action plus side effects (queue cleanup, Seerr clear, Plex refresh); a failed side effect does not roll back the action.
- `clients/`: one httpx client per integration on `http.py` (retry, timeouts); `justwatch.py` (GraphQL, queries in `justwatch_queries.py`), `radarr.py`, `sonarr.py`, `tautulli.py`, `seerr.py`, `plex.py`.
- `scheduling.py` / `jobs.py`: five-field cron and timezone/DST policies, deterministic due-job ordering/coalescing. `daemon.py`: one serial worker plus HTTP/heartbeat lifecycle. `execution.py` / `locking.py`: shared native SQLite-file mutation/singleton locks.
- `storage/`: SQLAlchemy models and `repo.py` (queue, exceptions, history, cache, known rating keys); alembic migrations in `storage/migrations` ship in the wheel.
- Docker: `entrypoint.sh` runs `excludarr web --host 0.0.0.0 --port 8484` without arguments (allowed browser hosts via `EXCLUDARR_ALLOWED_HOSTS`; first-run setup needs the logged setup code or `EXCLUDARR_SETUP_CODE`) as `PUID:PGID` (default 1000, dropped with su-exec; cron mode stays root), `excludarr "$@"` otherwise, or `crond -f` with `/config/crontab` when `CRON_MODE=true`. Config is `/config/excludarr.yml`; no env-to-YAML generation.
- `charts/excludarr`: Helm chart (one pod, SQLite on a PVC). The release workflow packages it with the released version and pushes it to `oci://ghcr.io/haijeploeg/charts/excludarr`; `version: 0.0.0` in `Chart.yaml` is a placeholder. Check with `helm lint --strict charts/excludarr`.
- Dependencies: `requirements.lock` (hashed, used by the Docker image) is generated from `pyproject.toml`; after changing dependencies run `uv pip compile pyproject.toml --universal --python-version=3.12 --generate-hashes --output-file=requirements.lock` (CI fails when it is stale). The build backend is locked the same way in `build-requirements.lock`, from `build-requirements.in`.
