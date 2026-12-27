"""Authenticated web transport; evaluation remains in the Python core."""

import hmac
import logging
import secrets
from contextlib import asynccontextmanager, contextmanager
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path
from threading import RLock
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from excludarr import __version__
from excludarr.config import ConfigError
from excludarr.config_store import ConfigConflict, ConfigStore
from excludarr.web.auth import Auth

log = logging.getLogger(__name__)


class BrowserHostOnly(TrustedHostMiddleware):
    """Host check for the browser UI; feeds are key-authenticated and fetched by Radarr/Sonarr,
    which often use a Docker service name that is not an allowed browser host."""

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"].startswith("/lists/"):
            await self.app(scope, receive, send)
        else:
            await super().__call__(scope, receive, send)


class Login(BaseModel):
    password: str = Field(min_length=1, max_length=1024)


class Setup(Login):
    password: str = Field(min_length=12, max_length=1024)
    code: str = Field(min_length=1, max_length=256)


class PasswordChange(BaseModel):
    current: str = Field(min_length=1, max_length=1024)
    new: str = Field(min_length=12, max_length=1024)


class ConfigUpdate(BaseModel):
    revision: str = Field(max_length=64)
    patch: dict


class ScheduleQuery(BaseModel):
    schedules: list[Annotated[str, Field(max_length=200)]] = Field(max_length=200)
    timezone: str | None = Field(default=None, max_length=64)


class ActivityIds(BaseModel):
    ids: list[int] = Field(max_length=100)  # one Activity page (`repo.history()` default)


def create_app(
    config_path: Path,
    *,
    allowed_hosts: list[str] | None = None,
    secure_cookie: bool = False,
    start_runtime: bool = True,
    setup_code: str | None = None,
) -> FastAPI:
    store = ConfigStore(config_path)
    from excludarr.web.logs import BUFFER
    from excludarr.web.runtime import WebRuntime

    logging.getLogger("excludarr").addHandler(BUFFER)

    runtime = WebRuntime(store)

    @asynccontextmanager
    async def lifespan(application):
        if start_runtime:
            runtime.start()
        yield
        if start_runtime:
            runtime.close()

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.runtime = runtime
    auth = Auth(store.path.parent / "web-auth.json", setup_code)
    app.state.auth, app.state.store = auth, store
    previews = set()
    preview_lock = RLock()
    app.add_middleware(
        BrowserHostOnly,
        allowed_hosts=allowed_hosts or ["localhost", "127.0.0.1", "[::1]", "testserver"],
    )

    @app.middleware("http")
    async def browser_boundary(request: Request, call_next):
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            if origin and urlsplit(origin).netloc != request.headers.get("host"):
                return JSONResponse({"detail": "Request origin rejected"}, status_code=403)
            if request.headers.get("sec-fetch-site") == "cross-site":
                return JSONResponse({"detail": "Cross-site request rejected"}, status_code=403)
        public = {"/api/auth/status", "/api/auth/login", "/api/auth/setup"}
        if request.url.path.startswith("/api/") and request.url.path not in public:
            session = auth.session(request.cookies.get("excludarr_session"))
            if session is None:
                return JSONResponse({"detail": "Sign in to continue"}, status_code=401)
            if request.method not in {"GET", "HEAD", "OPTIONS"} and not hmac.compare_digest(
                request.headers.get("x-csrf-token", ""), session[0]
            ):
                return JSONResponse(
                    {"detail": "Refresh this page before trying again"}, status_code=403
                )
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' https://image.tmdb.org https://artworks.thetvdb.com; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'"
        )
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, error):
        return JSONResponse(
            {"detail": "Invalid fields", "fields": [list(e["loc"]) for e in error.errors()]},
            status_code=422,
        )

    @app.exception_handler(ConfigError)
    async def config_error(request, error):
        return JSONResponse(
            {
                "detail": str(error),
                "code": "config_conflict"
                if isinstance(error, ConfigConflict)
                else "config_invalid",
                "fields": getattr(error, "fields", []),
            },
            status_code=409 if isinstance(error, ConfigConflict) else 422,
        )

    def signed_in(response):
        token, csrf = auth.issue()
        response.set_cookie(
            "excludarr_session",
            token,
            httponly=True,
            samesite="strict",
            secure=secure_cookie,
            max_age=12 * 3600,
        )
        return {"csrf": csrf}

    def rate_limit(request):
        address = request.client.host if request.client else "unknown"
        if auth.limited(address):
            raise HTTPException(429, "Too many attempts; try again in five minutes")
        return address

    @app.get("/api/auth/status")
    def status(request: Request):
        record = auth.session(request.cookies.get("excludarr_session"))
        return {
            "setup_required": not auth.path.exists(),
            "authenticated": bool(record),
            "csrf": record[0] if record else None,
            # Only after sign-in: a public version number tells strangers what to attack.
            "version": __version__ if record else None,
        }

    @app.post("/api/auth/setup")
    def setup(body: Setup, request: Request, response: Response):
        address = rate_limit(request)
        if not auth.valid_setup_code(body.code):
            auth.failed(address)
            raise HTTPException(403, "Invalid setup code; it is printed in the Excludarr log")
        if not auth.setup(body.password):
            raise HTTPException(409, "Administrator already configured")
        return signed_in(response)

    @app.post("/api/auth/login")
    def login(body: Login, request: Request, response: Response):
        address = rate_limit(request)
        if not auth.verify(body.password):
            auth.failed(address)
            raise HTTPException(401, "Invalid password")
        return signed_in(response)

    @app.post("/api/auth/password")
    def change_password(body: PasswordChange, request: Request):
        address = rate_limit(request)
        if not auth.change_password(
            body.current, body.new, keep=request.cookies.get("excludarr_session")
        ):
            auth.failed(address)
            raise HTTPException(401, "Current password is incorrect")
        return {"ok": True}

    @app.post("/api/auth/logout")
    def logout(request: Request, response: Response):
        auth.logout(request.cookies.get("excludarr_session"))
        response.delete_cookie("excludarr_session")
        return {"ok": True}

    @app.get("/api/config")
    def get_config():
        return asdict(store.read())

    @app.patch("/api/config")
    def update_config(body: ConfigUpdate):
        current = store.read()
        if (
            "database" in body.patch
            and current.revision != "absent"
            and body.patch["database"] != current.data.get("database")
        ):
            raise ConfigConflict(
                "Database changes require stopping the web server, editing YAML and restarting"
            )
        existing = {r["name"]: r for r in current.data.get("rules", [])}
        for rule in body.patch.get("rules", []):
            if rule.get("preview") is False and rule != existing.get(rule.get("name")):
                raise ConfigError("Save changed rules in preview mode before activation")
        patch = body.patch
        if current.revision == "absent":
            # Setup creates the file: give it a feed key, so a list works without extra steps.
            defaults = {"api_key": secrets.token_urlsafe(32), "sources": {}}
            patch = patch | {"list_proxy": defaults | (patch.get("list_proxy") or {})}
        return asdict(store.update(patch, body.revision))

    @app.post("/api/integrations/{name}/test")
    def test_integration(name: str, body: dict):
        from excludarr.web.integrations import check_connection

        return check_connection(store, name, body)

    @app.post("/api/notifications/test")
    def test_notification(body: dict):
        from pydantic import ValidationError

        from excludarr.config import NotificationChannel, _subst
        from excludarr.notifications import send_test

        draft = dict(body)
        channel_id = draft.pop("id", None)
        if not draft.get("apprise_url"):
            draft.pop("apprise_url", None)  # empty field: keep the stored URL
        content = store._bytes()
        raw = store._tree(content) if content is not None else {}
        stored = (raw.get("notifications") or {}).get(channel_id) or {}
        from excludarr.web.integrations import reject_new_env_refs

        reject_new_env_refs(stored, draft)
        try:
            channel = NotificationChannel.model_validate(_subst(dict(stored) | draft))
        except (ValidationError, ConfigError, ValueError, TypeError, AttributeError) as error:
            raise ConfigError("Notification failed; check the Apprise URL") from error
        send_test(channel)
        return {"delivered": True}

    @app.get("/api/providers")
    def providers(locale: str = "en_US"):
        from excludarr.clients.http import IntegrationError
        from excludarr.clients.justwatch import JustWatchClient

        client = None
        try:
            client = JustWatchClient(locale)
            return [asdict(p) for p in client.providers()]
        except (IntegrationError, ValueError) as error:
            raise ConfigError("Cannot load providers; check locale and try again") from error
        finally:
            if client:
                client.http.close()

    @contextmanager
    def context():
        from excludarr.config import database_url
        from excludarr.storage.repo import Repo

        config, revision = store.load_runtime()
        with runtime.lock:
            storage_config = runtime.config or config
            repo = Repo(database_url(storage_config, store.path))
        try:
            yield config, revision, repo
        finally:
            repo._engine.dispose()

    @app.get("/api/runtime")
    def runtime_status():
        return runtime.status()

    @app.post("/api/schedule/next")
    def schedule_next(body: ScheduleQuery):
        from excludarr.scheduling import next_occurrence

        saved = store.read().data.get("scheduler") or {}
        timezone = body.timezone or saved.get("timezone") or "UTC"

        def upcoming(cron):
            try:
                runs, at = [], datetime.now(UTC)
                for _ in range(3):
                    at = next_occurrence(cron, at, timezone)
                    runs.append(at.isoformat())
            except (ValueError, KeyError, OSError):  # bad cron, or an unknown/odd zone name
                return None
            return runs

        return {"next": {cron: upcoming(cron) for cron in body.schedules}}

    @app.get("/api/conditions")
    def conditions():
        from excludarr.conditions import LEAVES

        return [
            {
                "name": name,
                "integrations": sorted(spec.integrations),
                "targets": sorted(spec.targets) if spec.targets else None,
            }
            for name, spec in LEAVES.items()
        ]

    @app.post("/api/preview")
    def preview_rules(body: dict):
        from fastapi.encoders import jsonable_encoder

        from excludarr.diagnostics import safe_error
        from excludarr.web import service

        with context() as (config, revision, repo):
            name = body.get("rule")
            if name is not None and name not in {r.name for r in config.rules}:
                raise ConfigError("Rule not found")
            try:
                document = service.preview(config, repo, name)
            except Exception as error:
                raise ConfigError(
                    "Preview failed; check integration connections and try again"
                ) from error
            with preview_lock:
                previews.clear()
                previews.update(
                    (revision, r.name) for r in config.rules if name is None or r.name == name
                )
            document["revision"] = revision

            def redact(value):
                if isinstance(value, str):
                    return safe_error(config, value)
                if isinstance(value, list):
                    return [redact(v) for v in value]
                if isinstance(value, dict):
                    return {k: redact(v) for k, v in value.items()}
                return value

            return redact(jsonable_encoder(document))

    @app.get("/api/storage")
    def storage():
        from excludarr.clients.http import IntegrationError
        from excludarr.web import service

        with context() as (config, _revision, _repo):
            try:
                return service.storage(config)
            except (IntegrationError, KeyError, TypeError):
                # The Overview simply leaves the storage bar out.
                return {"total_bytes": 0, "free_bytes": 0}

    @app.post("/api/rules/activate")
    def activate(body: dict):
        name, revision = body.get("name"), body.get("revision")
        if body.get("confirmed") is not True:
            raise ConfigError("Confirm activation before continuing")
        with preview_lock:
            doc = store.read()
            if revision != doc.revision or (revision, name) not in previews:
                raise ConfigConflict("Preview the current saved rule before activation")
            rules = doc.data.get("rules", [])
            for rule in rules:
                if rule["name"] == name:
                    rule["preview"] = False
            result = asdict(store.update({"rules": rules}, revision))
            previews.clear()
            return result

    @contextmanager
    def run_errors(config):
        from excludarr.diagnostics import safe_error
        from excludarr.locking import WorkBusy

        try:
            yield
        except WorkBusy as error:
            raise ConfigConflict("Another run is active; try again when it has finished") from error
        except Exception as error:
            log.error("Run failed: %s", safe_error(config, error))
            raise ConfigError(
                "Run failed; check integration connections, and Activity for completed actions"
            ) from error

    @app.post("/api/rules/run")
    def run_rule(body: dict):
        from excludarr.web import service

        name, revision = body.get("name"), body.get("revision")
        if not isinstance(name, str) or not isinstance(revision, str):
            raise ConfigError("Select a rule to run")
        if body.get("confirmed") is not True:
            raise ConfigError("Confirm the run before continuing")
        with context() as (config, current, repo):
            with preview_lock:
                previewed = (revision, name) in previews
            if revision != current or not previewed:
                raise ConfigConflict("Preview the current saved rule before running it")
            rule = next(r for r in config.rules if r.name == name)
            if rule.preview or not rule.enabled:
                raise ConfigError("Only an active rule can run; activate it first")

            def acquired():
                # One preview allows one run, but a busy lock leaves the preview usable.
                with preview_lock:
                    previews.discard((revision, name))

            with run_errors(config):
                return service.run_rule(config, repo, name, acquired)

    @app.post("/api/queue/run")
    def run_queued(body: dict):
        from excludarr.web import service

        items = body.get("items")
        if (
            not isinstance(items, list)
            or not items
            or not all(
                isinstance(i, dict)
                and isinstance(i.get("rule"), str)
                and isinstance(i.get("item_key"), str)
                for i in items
            )
        ):
            raise ConfigError("Select queued titles")
        if body.get("confirmed") is not True:
            raise ConfigError("Confirm the run before continuing")
        rows = {(i["rule"], i["item_key"]) for i in items}
        with context() as (config, current, repo):
            # The user confirmed the actions of the rules as they were loaded.
            if body.get("revision") != current:
                raise ConfigConflict("The rules changed; reload the page and try again")
            if not rows <= {(q.rule, q.item_key) for q in repo.queue_all()}:
                raise ConfigConflict("A title is no longer queued; reload the queue")
            active = {r.name for r in config.rules if r.enabled and not r.preview}
            if inactive := sorted({rule for rule, _ in rows} - active):
                raise ConfigError(f"Not an active rule: {', '.join(inactive)}; activate it first")
            with run_errors(config):
                return service.run_queued(config, repo, rows)

    @app.get("/api/logs")
    def logs(after: int = 0):
        from excludarr.diagnostics import safe_error

        try:
            config = store.load_runtime()[0]
        except ConfigError:  # the log matters most when something is broken
            config = runtime.config
        return {
            "items": [
                entry | {"message": safe_error(config, entry["message"])}
                for entry in BUFFER.since(after)
            ]
        }

    @app.get("/api/queue/posters")
    def queue_posters():
        from excludarr.web import service

        with context() as (config, _, repo):
            return {"posters": service.queue_posters(config, repo)}

    @app.get("/api/records/{kind}")
    def records(kind: str):
        with context() as (config, _revision, repo):
            if kind == "Grace queue":
                items = [asdict(r) for r in repo.queue_all()]
            elif kind == "Exceptions":
                items = [asdict(r) for r in repo.exceptions_all()]
            elif kind == "Activity":
                items = [asdict(r) for r in repo.history()]
            elif kind == "Lists":
                items = [
                    {"name": name, "endpoint": "/lists/" + name, "on_unknown": rule.on_unknown}
                    for name, rule in (config.list_proxy.lists.items() if config.list_proxy else [])
                ]
            else:
                raise HTTPException(404, "Page not found")
            return {"items": items}

    @app.post("/api/activity/status")
    def activity_status(body: ActivityIds):
        from excludarr.web import service

        with context() as (config, _, repo):
            return {"items": service.activity_status(config, repo, repo.history_by_ids(body.ids))}

    @app.post("/api/activity/restore")
    def activity_restore(body: dict):
        from excludarr.locking import execution_lock
        from excludarr.web import service

        entry_id = body.get("id")
        if not isinstance(entry_id, int) or isinstance(entry_id, bool):
            raise ConfigError("Select an activity entry")
        if body.get("confirmed") is not True:
            raise ConfigError("Confirm bringing this title back before continuing")
        with context() as (config, _, repo), execution_lock(str(repo._engine.url)):
            entries = repo.history_by_ids([entry_id])
            if not entries:
                raise ConfigConflict("Activity entry not found; reload the page")
            service.restore(config, repo, entries[0])
        return {"ok": True}

    @app.get("/api/stats")
    def stats():
        with context() as (config, _revision, repo):
            return repo.stats(config.scheduler.timezone)

    @app.post("/api/exceptions/add")
    def add_exception(body: dict):
        from excludarr.locking import execution_lock
        from excludarr.storage.repo import ALL_RULES

        fields = [body.get(k) for k in ("rule", "item_key", "title")]
        if not all(isinstance(v, str) and v for v in fields):
            raise ConfigError("Select a title and rule")
        with context() as (config, _, repo), execution_lock(str(repo._engine.url)):
            if body["rule"] != ALL_RULES and body["rule"] not in {r.name for r in config.rules}:
                raise ConfigError("Rule not found; reload and try again")
            # A queued row for this title is dropped by the next run, which skips exceptions.
            repo.exception_add(*fields)
        return {"ok": True}

    @app.post("/api/exceptions/remove")
    def remove_exception(body: dict):
        from excludarr.locking import execution_lock

        with context() as (_, _, repo), execution_lock(str(repo._engine.url)):
            repo.exception_remove(body["rule"], body["item_key"])
        return {"ok": True}

    @app.post("/api/rescue")
    def rescue_item(body: dict):
        from excludarr import engine, notifications
        from excludarr.facts import Clients, Context
        from excludarr.items import build_radarr_items, build_sonarr_items
        from excludarr.locking import execution_lock

        if (
            not isinstance(body.get("rule"), str)
            or not isinstance(body.get("item_key"), str)
            or not isinstance(body.get("forever", False), bool)
        ):
            raise ConfigError("Select a queued title and rescue mode")
        warnings = []
        with context() as (config, _, repo), execution_lock(str(repo._engine.url)):
            row = repo.queue_for(body["rule"]).get(body["item_key"])
            if row is None:
                raise ConfigConflict("Title is no longer queued; reload the queue")
            repo.queue_remove(row.rule, row.item_key)
            if body.get("forever"):
                repo.exception_add(row.rule, row.item_key, row.title)
            if config.integrations.plex:
                clients = Clients.from_config(config)
                try:
                    target, kind = row.item_key.split(":")[:2]
                    items = (
                        build_radarr_items(clients.radarr)
                        if target == "radarr"
                        else build_sonarr_items(clients.sonarr, kind)
                    )
                    warning = engine._uncollect(
                        Context(config, clients, repo, datetime.now(UTC)),
                        next((i for i in items if i.key == row.item_key), None),
                    )
                    if warning:
                        warnings.append("Rescued, but Leaving Soon collection cleanup failed")
                except Exception:  # noqa: BLE001 - cleanup must not undo rescue
                    warnings.append("Rescued, but Leaving Soon collection cleanup failed")
                finally:
                    clients.close()
        # After the lock is released: a slow channel must not make scheduled work busy.
        notifications.deliver(
            config, "left_queue", notifications.rescued_message(row.rule, row.title)
        )
        return {"ok": True, "warnings": warnings}

    @app.post("/api/lists/refresh")
    def refresh_feed(body: dict):
        from excludarr.execution import execute_feed

        with context() as (config, _, repo):
            name = body.get("name")
            if (
                not isinstance(name, str)
                or not config.list_proxy
                or name not in config.list_proxy.lists
            ):
                raise ConfigError("List not found")
            try:
                return execute_feed(config, name, repo, datetime.now(UTC))
            except Exception as error:
                raise ConfigError("List refresh failed; check sources and credentials") from error

    @app.get("/api/feed-key")
    def feed_key():
        # The feed key only authorizes list feeds; it is the one secret the UI may reveal.
        config, _ = store.load_runtime()
        if not config.list_proxy or not config.list_proxy.api_key:
            raise HTTPException(404, "No list API key configured")
        source = store.read().secrets.get("list_proxy.api_key", {}).get("source", "file")
        return {"api_key": config.list_proxy.api_key.get_secret_value(), "source": source}

    @app.get("/api/lists/{name}")
    def list_contents(name: str):
        with context() as (config, _, repo):
            if not config.list_proxy or name not in config.list_proxy.lists:
                raise HTTPException(404, "List not found")
            snapshot = repo.list_snapshot(name)
            report = (snapshot and snapshot.report) or {}
            return {
                "refreshed_at": snapshot and snapshot.successful_at,
                "error": snapshot and snapshot.last_error,
                "summary": report.get("summary"),
                "items": report.get("items", []),
            }

    @app.get("/lists/{slug}")
    def feed(slug: str, request: Request):
        from excludarr.lists.service import fingerprint, snapshot_valid

        with context() as (config, _, repo):
            keys = request.query_params.getlist("apikey")
            proxy = config.list_proxy
            if (
                not proxy
                or not proxy.api_key
                or len(keys) != 1
                or not hmac.compare_digest(
                    keys[0].encode(), proxy.api_key.get_secret_value().encode()
                )
            ):
                raise HTTPException(401, "Invalid list API key")
            if slug not in proxy.lists:
                raise HTTPException(404, "List not found")
            snapshot = repo.list_snapshot(slug)
            if not snapshot_valid(snapshot, fingerprint(config, slug), datetime.now(UTC)):
                raise HTTPException(503, "No valid snapshot; refresh this list")
            return snapshot.payload

    static = Path(__file__).parent / "static"
    if static.is_dir():
        from fastapi.staticfiles import StaticFiles

        app.mount("/", StaticFiles(directory=static, html=True), name="web")

    return app
