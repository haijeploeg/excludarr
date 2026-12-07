"""Round-trip configuration edits with revision checks and write-only secrets."""

import copy
import errno
import hashlib
import io
import os
import re
import stat
import tempfile
from dataclasses import dataclass
from pathlib import Path

import yaml
from filelock import FileLock, Timeout
from pydantic import ValidationError
from ruamel.yaml import YAML
from ruamel.yaml.error import YAMLError

from excludarr.config import Config, ConfigError, PublicConfigError, _subst, _UniqueLoader

SECRET_KEYS = frozenset({"api_key", "token", "tmdb_token", "client_id", "apprise_url"})


class ConfigConflict(ConfigError):
    pass


class ConfigValidation(ConfigError):
    def __init__(self, fields):
        self.fields = fields
        super().__init__("Invalid configuration; check " + ", ".join(fields))


@dataclass
class ConfigDocument:
    data: dict
    secrets: dict
    revision: str


def _yaml():
    parser = YAML()
    parser.preserve_quotes = True
    return parser


def _validate(text):
    try:
        raw = yaml.load(text, Loader=_UniqueLoader) or {}
        return Config.model_validate(_subst(raw))
    except ValidationError as error:
        for entry in error.errors(include_input=False):
            if isinstance(entry.get("ctx", {}).get("error"), PublicConfigError):
                raise ConfigError(str(entry["ctx"]["error"])) from error
        fields = [
            ".".join(map(str, entry["loc"])) or "configuration"
            for entry in error.errors(include_input=False)
        ]
        raise ConfigValidation(fields) from error
    except (yaml.YAMLError, ConfigError, TypeError, ValueError) as error:
        # Even custom validator messages may embed credential-bearing input.
        raise ConfigError(
            "Invalid configuration; check fields and environment references"
        ) from error


def _redact(value, secrets, prefix=""):
    if isinstance(value, dict):
        result = {}
        for key, item in value.items():
            path = f"{prefix}.{key}" if prefix else str(key)
            if key in SECRET_KEYS:
                secrets[path] = {
                    "configured": bool(item),
                    "source": "environment" if isinstance(item, str) and "${" in item else "file",
                }
            elif item is not None:
                result[key] = _redact(item, secrets, path)
        return result
    if isinstance(value, list):
        return [_redact(item, secrets, f"{prefix}.{i}") for i, item in enumerate(value)]
    return value


def _detach(value):
    value = copy.deepcopy(value)
    seen = set()

    def clear(item):
        if id(item) in seen:
            return
        seen.add(id(item))
        if hasattr(item, "yaml_set_anchor"):
            item.yaml_set_anchor(None)
        for child in (
            item.values() if isinstance(item, dict) else item if isinstance(item, list) else []
        ):
            clear(child)

    clear(value)
    return value


def _merge(target, patch):
    for key, value in patch.items():
        if not isinstance(key, str):
            raise ConfigError("Configuration keys must be strings")
        if (
            key in SECRET_KEYS
            and value is not None
            and (not isinstance(value, str) or not value.strip() or re.search(r"\$\{|^\*+$", value))
        ):
            raise ConfigError("Enter a new credential or leave the stored credential unchanged")
        if value is None:
            target.pop(key, None)
        elif isinstance(value, dict):
            # An edited YAML alias must not mutate a second integration or source.
            target[key] = _detach(target[key]) if isinstance(target.get(key), dict) else {}
            _merge(target[key], value)
        else:
            target[key] = copy.deepcopy(value)


def _replace(temporary: Path, path: Path, text: str) -> None:
    try:
        # Keep the host user's ownership and mode: the container usually runs as root.
        st = path.stat()
        os.chmod(temporary, stat.S_IMODE(st.st_mode))
        os.chown(temporary, st.st_uid, st.st_gid)
    except FileNotFoundError:
        pass
    except PermissionError:
        pass  # not root: the file keeps our own owner
    try:
        os.replace(temporary, path)
    except OSError as error:
        if error.errno != errno.EBUSY:
            raise
        # ponytail: a single-file Docker bind mount cannot be renamed over; write in place
        # (not atomic). Mount the /config directory instead for atomic saves.
        with path.open("w", encoding="utf-8") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())


class ConfigStore:
    def __init__(self, path: Path):
        self.path = path.resolve()

    def _bytes(self):
        try:
            return self.path.read_bytes()
        except FileNotFoundError:
            return None
        except OSError as error:
            raise ConfigError("Cannot read configuration file") from error

    @staticmethod
    def _revision(content):
        return hashlib.sha256(content).hexdigest() if content is not None else "absent"

    @staticmethod
    def _tree(content):
        try:
            text = content.decode("utf-8")
            # Match the CLI's YAML semantics, including duplicate/unsafe-tag rejection.
            yaml.load(text, Loader=_UniqueLoader)
            tree = _yaml().load(text) or {}
            if not isinstance(tree, dict):
                raise ConfigError("Configuration must be a mapping")
            return tree
        except (UnicodeError, yaml.YAMLError, YAMLError, ValueError, TypeError) as error:
            raise ConfigError("Cannot parse configuration file") from error

    def _document(self, content):
        secrets = {}
        data = _redact(self._tree(content), secrets) if content is not None else {}
        return ConfigDocument(data, secrets, self._revision(content))

    def read(self) -> ConfigDocument:
        return self._document(self._bytes())

    def load_runtime(self) -> tuple[Config, str]:
        content = self._bytes()
        if content is None:
            raise ConfigError("Setup is not complete")
        return _validate(content.decode("utf-8")), self._revision(content)

    def update(self, patch: dict, expected_revision: str) -> ConfigDocument:
        if not isinstance(patch, dict):
            raise ConfigError("Configuration update must be an object")
        temporary = None
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with FileLock(str(self.path) + ".config.lock", timeout=0):
                original = self._bytes()
                if self._revision(original) != expected_revision:
                    raise ConfigConflict("Configuration changed; reload before saving")
                tree = self._tree(original) if original is not None else {}
                _merge(tree, patch)
                stream = io.StringIO()
                _yaml().dump(tree, stream)
                text = stream.getvalue()
                _validate(text)
                with tempfile.NamedTemporaryFile(
                    mode="w", encoding="utf-8", dir=self.path.parent, suffix=".tmp", delete=False
                ) as handle:
                    temporary = Path(handle.name)
                    handle.write(text)
                    handle.flush()
                    os.fsync(handle.fileno())
                if self._revision(self._bytes()) != expected_revision:
                    raise ConfigConflict("Configuration changed; reload before saving")
                _replace(temporary, self.path, text)
                return self._document(text.encode("utf-8"))
        except Timeout as error:
            raise ConfigConflict("Configuration is being edited; retry shortly") from error
        except OSError as error:
            raise ConfigError("Cannot save configuration file") from error
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
