"""Web-owned scheduler, adopting validated configuration only between batches."""

from threading import Event, RLock, Thread

from excludarr.config import ConfigError, database_url
from excludarr.daemon import run_daemon
from excludarr.locking import daemon_lock
from excludarr.storage.repo import Repo


class WebRuntime:
    def __init__(self, store):
        self.store = store
        self.stop = Event()
        self.lock = RLock()
        self.config = None
        self.revision = None
        self.error = None
        self.restart_required = False
        self.thread = None

    def latest(self):
        with self.lock:
            try:
                candidate, revision = self.store.load_runtime()
                if self.config is not None and database_url(
                    candidate, self.store.path
                ) != database_url(self.config, self.store.path):
                    self.restart_required = True
                    self.error = "Database path changed; restart Excludarr to apply it"
                    return self.config
                if revision != self.revision:
                    self.config, self.revision = candidate, revision
                self.error, self.restart_required = None, False
            except ConfigError:
                self.error = (
                    "Cannot reload configuration; the last valid configuration remains active"
                )
            return self.config

    def status(self):
        with self.lock:
            try:
                saved = self.store.read().revision
            except ConfigError:
                saved = None
            return {
                "active_revision": self.revision,
                "saved_revision": saved,
                "pending": saved != self.revision,
                "restart_required": self.restart_required,
                "error": self.error,
                "running": bool(self.thread and self.thread.is_alive()),
            }

    def start(self):
        def run():
            config = None
            while not self.stop.is_set() and config is None:
                config = self.latest()
                if config is None:
                    self.stop.wait(1)
            if self.stop.is_set():
                return
            repo = None
            try:
                url = database_url(config, self.store.path)
                with daemon_lock(url):
                    with self.lock:
                        repo = Repo(url)
                    run_daemon(
                        config,
                        repo,
                        host="127.0.0.1",
                        port=0,
                        stop=self.stop,
                        get_config=self.latest,
                        serve_http=False,
                    )
            except Exception:  # noqa: BLE001 - expose a redacted worker failure state
                with self.lock:
                    self.error = (
                        "Scheduler unavailable; check for another daemon or a storage error"
                    )
            finally:
                if repo:
                    repo._engine.dispose()

        self.thread = Thread(target=run, name="excludarr-web-runtime", daemon=True)
        self.thread.start()

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join()
