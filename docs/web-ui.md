# Web interface

The web interface uses the same configuration, Python rule engine, database and execution locks as the CLI. It is opt-in: existing `daemon`, `serve` and external cron deployments keep their current behavior.

## Run locally

```bash
pip install -e '.[dev]'
make ui-build
excludarr --config ./excludarr.yml web
```

Open http://127.0.0.1:8484. The config file does not have to exist. On first launch, create an administrator password of at least 12 characters directly in the browser. This requires the one-time setup code that `excludarr web` prints at startup (`docker logs excludarr`), so nobody else on the network can claim a fresh installation; set `EXCLUDARR_SETUP_CODE` (or `--setup-code`) to choose it yourself. Setup closes as soon as that administrator exists. Connect Radarr, Sonarr or both, optionally connect the other integrations, choose locale/providers and save.

API keys and tokens are write-only. An empty credential field keeps its stored value. Environment-backed credentials remain `${VAR}` references; new `${VAR}` references can only be added in the YAML file, not from the browser. Testing a connection against a different address requires entering its key or token again, so a stored credential is never sent somewhere it was not saved for. The web process needs the same environment variables as CLI use. Connections are managed per service under **Settings → Connections**; removing one is rejected if existing rules still require it.

The private `web-auth.json` file next to the configuration contains a salted password hash, not the password. Sessions expire after 12 hours and are cleared on restart. Keep this file private. To reset a lost administrator password, stop the web process, securely back up and remove this file, then restart and create a new administrator password in the browser.

## Preview and automation

**Overview** is the landing page: the space your rules can reclaim in total, split into ready now, in the grace queue and not queued yet, how many titles each action touches (each title counted once, under the rule that acts on it), the next titles leaving the grace queue and the latest activity. Preview-only rules are called out, because their matches never change the library. Overview and Library share one evaluation, and the sidebar shows counts for Library, Grace queue and Exceptions. Library and Grace queue count the same way: every season on its own, and once for each rule that matches it.

Create a rule under **Rules**. Each condition is edited as an English phrase with inline fields (for example "was added more than 90 days ago"), and the side panel reads the whole rule back as one sentence. **Save and preview** shows the matching titles plus a per-condition count, so you can see which condition filters titles out. Library loads matching titles automatically as a poster grid or table; each title lists the streaming services it was found on (the first three, then "+N"). Titles can be sorted by title, size, date added or release year; the choice is remembered per browser. Each media item appears once; its details list every matching rule with matched, not matched and unknown evidence. Refresh checks the results again. Unavailable posters have an explicit fallback. Unknown data is reported and does not become an actionable match. New/edited rules stay in preview until explicitly activated: the **Active** checkbox in the side panel saves the rule, previews it and asks for confirmation. Clearing it returns the rule to preview only. Saving a change to an active rule shows the new matches and asks whether to keep it active; until you confirm, the changed rule stays in preview.
The Library's Protected chip lists the titles a rule would act on but an exception keeps; they are never counted or acted on, and their details offer Remove exception.

**Select** in the Library toolbar turns on bulk selection: tick several titles (or select all shown) and add an exception for all of them at once from the bar at the bottom, after one confirmation.

Activation does not run an action immediately. Give the rule a schedule, use **Run now**, or run it with the CLI. **Run now** is available in the rule list and the editor for active rules without unsaved changes. It previews the rule, shows how many titles are acted on now and how many enter the grace queue, and runs after confirmation. The grace period still applies and the schedule does not change. Daily and Sunday schedules have a time control; advanced cron remains available. Timezone is configured in Settings → Schedule.

The web process owns the scheduler. Do not run a second daemon against the same database; the singleton lock prevents this. Manual CLI mutations use the existing execution lock and report busy when another operation owns it. Configuration changes are adopted between worker batches. A running batch finishes with its original configuration. Changed database paths require a restart. Invalid external edits leave the last valid configuration active and show a reload error.

The grace queue can be shown as a table or as posters. Grace queue, Exceptions and Activity can be searched by title or rule; titles you selected stay selected while you search. Queue titles can be rescued once or forever. Select titles and choose **Act now** to run their rule's action without waiting for the due date. The rule is checked again first: a title that no longer matches leaves the queue without an action, and a title with an unknown condition keeps waiting. Titles of a preview-only or paused rule cannot be selected; the queue shows why. Persistent exceptions can be removed. Activity shows recorded actions. Lists can use TMDB (including collections), Trakt, Plex Watchlist or StevenLu sources, with include/exclude handling for unknown availability and individual refresh schedules. Feeds are served at `/lists/<name>?apikey=<list-key>`; the feed key does not grant access to administration APIs. Rules can use the same sources with the **is on list** condition, for example to keep a whole collection.

Activity also shows where a title was streaming when the rule acted (taken from the recorded match evidence of a streaming condition) and where it is streaming now on your configured providers. Unknown stays unknown: a failed JustWatch lookup, a title that is no longer in Radarr or Sonarr, or a profile without providers is never shown as "not streaming". When files were deleted or a title was unmonitored and it is still in Radarr or Sonarr unmonitored, **Bring back** monitors it again and starts a search after confirmation; the result is recorded as a `Bring back` entry. A title that a rule removed completely is added again with its old root folder, quality profile and tags, and for a series its monitored seasons, as long as that root folder and profile still exist. Titles removed before this was recorded (version 3.0 and older) have to be added again in Radarr or Sonarr.

**Logs** shows what Excludarr has done since it started, updated while you watch: every rule run with its counts, every action, list refreshes, warnings and errors. It keeps the last 1000 lines in memory; `docker logs` has the full history. Configured keys and URLs are redacted.

**Stats** sums up the recorded activity: the space freed in total, per calendar month for the last 12 months (in the scheduler timezone), per action, per streaming service and for the ten rules that freed the most. Only successful actions count. A title that matched several services counts for each of them, so the services do not add up to the total; actions without a recorded streaming match are reported separately instead of being guessed.

**Settings → Notifications** manages Apprise channels. Pick a service for an example URL and a link to its setup page, paste the Apprise URL and tick the events you want. The URL is write-only: once stored it is never shown again, and an empty field keeps it. **Test** sends a test message, using the stored URL when the field is empty.

**Settings → Schedule** holds the scheduler timezone and one table of every rule and list with its schedule in plain words and its next run. **Edit** changes a schedule in place; the rule and list editors show the next three runs while you type. Saving a changed schedule on an active rule returns it to preview only, like any other change to an active rule. Paused rules are marked, since scheduled runs skip them.

If another browser tab or editor changes YAML, a stale save is rejected. Reload before saving again. Comments, secret references and unrelated fields are preserved. Atomic replacement and locks coordinate UI writers; arbitrary text editors do not participate in those locks, so avoid saving from both at the same instant.

## Docker

```bash
docker run -d -p 8484:8484 \
  -e EXCLUDARR_ALLOWED_HOSTS="localhost your-server.lan" \
  -v "$PWD/config:/config" \
  ghcr.io/haijeploeg/excludarr
```

Without a command the image starts the web interface on port 8484; open it and create the administrator password with the setup code from `docker logs`. `EXCLUDARR_ALLOWED_HOSTS` lists the hostnames or IP addresses you type in the browser (space-separated); other Host headers are rejected to block DNS rebinding. Feed URLs (`/lists/...`) are exempt, so Radarr and Sonarr can use a Docker service name; the list API key protects them. Mount the `/config` directory, not the single YAML file: a single-file bind mount cannot be replaced atomically, so saves fall back to an in-place write. Any explicit command (`run`, `preview`, `daemon`, ...) and `CRON_MODE=true` behave as before. The runtime image contains compiled assets and does not require Node.

The container starts as root only to make `/config` owned by `PUID:PGID` (default `1000:1000`) and then drops to that user; `CRON_MODE=true` keeps root because crond needs it. To never run as root and lock the container down further, pick the user yourself (make sure `./config` is writable by it):

```yaml
services:
  excludarr:
    image: ghcr.io/haijeploeg/excludarr
    user: "1000:1000"
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    ports: ["127.0.0.1:8484:8484"]   # publish on localhost and put a reverse proxy in front
    volumes: ["./config:/config"]
```

The image has a health check that probes port 8484 (skipped in cron mode).

The list API key can be generated, shown and copied in Lists → Feed access; the Feed URL button copies a ready-to-paste URL including the key. The administrator password can be changed in Settings → General; other signed-in browsers are signed out.

Use HTTPS through a reverse proxy for access beyond localhost. Set `EXCLUDARR_ALLOWED_HOSTS=your.excludarr.hostname` and `EXCLUDARR_SECURE_COOKIE=true` (or `--allowed-host`, repeatable, and `--secure-cookie`). Forward Host and the normal proxy scheme headers. Limit request bodies at the reverse proxy. Complete administrator setup before making a fresh installation reachable by others. No wildcard CORS is enabled. Access logging is disabled because feed URLs contain credentials.

## Development

For the existing disposable full integration stack:

```bash
make dev-up
make dev-seed       # only when you want to restore disposable fixtures
make dev-web
```

Open http://127.0.0.1:18991 and create your administrator password directly in the browser, using the setup code from `docker compose -p excludarr-dev logs web`. The web profile uses a writable copy of `dev/excludarr.yml` in the `dev_config` volume at `/config/web/excludarr.yml`, with a separate `/config/web/excludarr.db`. Every copied rule starts in preview mode. It does not edit the tracked manual config or use a personal media library. Existing integration credentials are supplied by the development launcher; blank credential fields retain environment references.

```bash
make dev-web-cli ARGS="preview"  # same config/database as the UI
make dev-web-stop
```

For frontend hot reload, use two terminals:

```bash
make web-dev       # isolated sandbox/web config, backend on 8990
make ui-dev        # Vite; proxies /api to 8990
```

The Vite proxy is for local development; use the compiled Python-served interface to verify production cookie/security behavior. `ui/prototype` remains the throwaway design comparison and is not the production application.

Checks: `cd ui/app && npm test`, `.venv/bin/pytest -q`, Ruff, wheel asset inspection and Docker build/run. Browser checks should use the disposable integrations and preview-only rules.
