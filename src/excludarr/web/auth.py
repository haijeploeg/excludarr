"""Single-administrator bootstrap and process-local authenticated sessions."""

import hashlib
import hmac
import json
import os
import secrets
from pathlib import Path
from threading import RLock
from time import monotonic

from excludarr.config import ConfigError


class Auth:
    def __init__(self, path: Path, setup_code: str | None = None):
        self.path = path
        # Proves the first administrator can read the server's log or environment;
        # without it anyone who reaches the port first could claim a fresh install.
        self.setup_code = setup_code or secrets.token_urlsafe(16)
        self.sessions = {}
        self.failures = {}
        self.lock = RLock()

    def valid_setup_code(self, code):
        return hmac.compare_digest(code.encode(), self.setup_code.encode())

    def setup(self, password):
        with self.lock:
            if self.path.exists():
                return False
            salt = secrets.token_bytes(16)
            digest = self._hash(password, salt)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            try:
                fd = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                with os.fdopen(fd, "w") as handle:
                    json.dump({"salt": salt.hex(), "hash": digest.hex()}, handle)
                    handle.flush()
                    os.fsync(handle.fileno())
            except FileExistsError:
                return False
            except OSError as error:
                raise ConfigError("Cannot create administrator credentials") from error
            return True

    def change_password(self, current, new, keep):
        """Replace the hash atomically and revoke every session except ``keep``."""
        with self.lock:
            if not self.verify(current):
                return False
            salt = secrets.token_bytes(16)
            record = {"salt": salt.hex(), "hash": self._hash(new, salt).hex()}
            temp = self.path.with_name(f".{self.path.name}.{secrets.token_hex(8)}")
            try:
                fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                with os.fdopen(fd, "w") as handle:
                    json.dump(record, handle)
                    handle.flush()
                    os.fsync(handle.fileno())
                os.replace(temp, self.path)
            except OSError as error:
                temp.unlink(missing_ok=True)
                raise ConfigError("Cannot update administrator credentials") from error
            self.sessions = {k: v for k, v in self.sessions.items() if k == keep}
            return True

    @staticmethod
    def _hash(password, salt):
        return hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)

    def verify(self, password):
        try:
            record = json.loads(self.path.read_text())
            return hmac.compare_digest(
                self._hash(password, bytes.fromhex(record["salt"])), bytes.fromhex(record["hash"])
            )
        except (OSError, ValueError, KeyError, TypeError):
            return False

    def limited(self, address):
        with self.lock:
            now = monotonic()
            self.failures = {k: [t for t in v if now - t < 300] for k, v in self.failures.items()}
            self.failures = {k: v for k, v in self.failures.items() if v}
            return (
                len(self.failures.get(address, [])) >= 10
                or sum(map(len, self.failures.values())) >= 100
            )

    def failed(self, address):
        with self.lock:
            self.failures.setdefault(address, []).append(monotonic())

    def issue(self):
        with self.lock:
            now = monotonic()
            self.sessions = {k: v for k, v in self.sessions.items() if v[1] > now}
            if len(self.sessions) >= 128:
                self.sessions.pop(next(iter(self.sessions)))
            token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
            self.sessions[token] = (csrf, now + 12 * 3600)
            return token, csrf

    def session(self, token):
        with self.lock:
            record = self.sessions.get(token)
            return record if record and record[1] > monotonic() else None

    def logout(self, token):
        with self.lock:
            self.sessions.pop(token, None)
