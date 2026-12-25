"""Configuration models and loading for Excludarr v2."""

import logging
import os
import re
from datetime import timedelta
from pathlib import Path
from typing import Annotated, Literal

import yaml
from pydantic import (
    BaseModel,
    ConfigDict,
    PlainValidator,
    ValidationError,
    field_validator,
    model_validator,
)

from excludarr.conditions import (
    LEAVES,
    Condition,
    leaves,
    parse_condition,
    parse_duration,
    parse_size,  # noqa: F401 - re-exported
    required_integrations,
)
from excludarr.list_config import ListProxyConfig
from excludarr.scheduling import Schedule, SchedulerConfig

ParsedCondition = Annotated[Condition, PlainValidator(parse_condition)]


class ConfigError(ValueError):
    # ValueError subclass so raising it inside a validator surfaces as a ValidationError.
    pass


class PublicConfigError(ConfigError):
    """A message built only from rule and source names, never values: safe to show in the UI."""


def _normalize_url(v: str) -> str:
    if not v.startswith(("http://", "https://")):
        raise ConfigError("url must start with http:// or https://")
    return v.rstrip("/")


class Integration(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str
    api_key: str
    verify_ssl: bool = True

    _url = field_validator("url")(_normalize_url)


class SeerrIntegration(Integration):
    # Send Seerr's CSRF token with changes; needed when CSRF Protection is on in Seerr.
    csrf: bool = False


class PlexIntegration(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str
    token: str
    verify_ssl: bool = True
    leaving_soon_collection: str = "Leaving Soon"

    _url = field_validator("url")(_normalize_url)


class Integrations(BaseModel):
    model_config = ConfigDict(extra="forbid")

    radarr: Integration | None = None
    sonarr: Integration | None = None
    tautulli: Integration | None = None
    seerr: SeerrIntegration | None = None
    plex: PlexIntegration | None = None

    @model_validator(mode="after")
    def _need_arr(self):
        if not (self.radarr or self.sonarr):
            raise ConfigError("at least one of radarr/sonarr must be configured")
        return self


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    locale: str = "en_US"
    providers: list[str] = []


class Rule(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    target: Literal["radarr", "sonarr"]
    level: Literal["movie", "series", "season", "episode"] | None = None
    when: ParsedCondition
    unless: list[ParsedCondition] = []
    action: Literal["delete", "delete_files", "unmonitor", "monitor", "tag", "import_exclusion"]
    delete_files: bool = False
    import_exclusion: bool = False
    search: bool = False
    tag: str | None = None
    preview: bool = True
    grace_period: timedelta = timedelta(0)
    leaving_soon_collection: bool = False
    enabled: bool = True
    schedule: Schedule = None

    @field_validator("grace_period", mode="before")
    @classmethod
    def _grace(cls, v):
        if isinstance(v, bool) or not isinstance(v, (int, str)):
            raise ValueError("grace_period must be 0 or a duration like '30d' (<int>(h|d|w))")  # noqa: TRY004
        if v == 0 or v == "0":
            return timedelta(0)
        if isinstance(v, int):
            raise ValueError("grace_period must be 0 or a duration like '30d' (<int>(h|d|w))")  # noqa: TRY004
        return parse_duration(v)

    @model_validator(mode="after")
    def _level(self):
        if self.name == "*":
            raise ConfigError("rule name '*' is reserved for exceptions that apply to every rule")
        if self.level is None:
            self.level = "movie" if self.target == "radarr" else "season"
        elif (self.level == "movie") != (self.target == "radarr"):
            raise ConfigError(
                f"rule {self.name!r}: level must be 'movie' for radarr and not 'movie' for sonarr"
            )
        for leaf in (x for c in [self.when, *self.unless] for x in leaves(c)):
            spec = LEAVES[leaf.name]
            if spec.targets is not None and self.target not in spec.targets:
                raise ConfigError(
                    f"rule {self.name!r}: condition {leaf.name!r} is only valid for "
                    + "/".join(sorted(spec.targets))
                )
            if spec.levels is not None and self.level not in spec.levels(leaf.params):
                raise ConfigError(
                    f"rule {self.name!r}: condition {leaf.name!r} with {leaf.raw!r} is not "
                    f"valid at level {self.level!r}"
                )
        return self


# Notification events a channel can subscribe to: key -> label shown in the web UI.
EVENTS = {
    "leaving_soon": "Leaving soon",
    "action_done": "Action done",
    "action_failed": "Action failed",
    "left_queue": "Left the queue",
    "run_failed": "Run failed",
    "list_failed": "List refresh failed",
}


class NotificationChannel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    service: str = "other"  # web UI hint only; Apprise reads the URL scheme
    apprise_url: str
    events: list[str] = []
    enabled: bool = True

    @field_validator("apprise_url")
    @classmethod
    def _apprise_url(cls, v: str) -> str:
        import apprise  # lazy: keeps CLI start-up fast

        # Apprise logs unparseable URLs (tokens included) and request URLs at debug level.
        logging.getLogger("apprise").setLevel(logging.CRITICAL)

        if not v.strip() or not apprise.Apprise().add(v):
            raise ValueError("apprise_url is not a valid Apprise URL")
        return v

    @field_validator("events")
    @classmethod
    def _events(cls, v: list[str]) -> list[str]:
        for e in v:
            if e not in EVENTS:
                raise ValueError(f"unknown notification event {e!r}")
        return v


class Config(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: Profile = Profile()
    scheduler: SchedulerConfig = SchedulerConfig()
    integrations: Integrations
    rules: list[Rule] = []
    database: str | None = None
    list_proxy: ListProxyConfig | None = None
    notifications: dict[str, NotificationChannel] = {}

    @model_validator(mode="after")
    def _check(self):
        for channel_id in self.notifications:
            if not re.fullmatch(r"[a-z0-9-]+", channel_id):
                raise ConfigError(f"invalid notification id {channel_id!r}")
        names = [r.name for r in self.rules]
        for n in set(names):
            if names.count(n) > 1:
                raise ConfigError(f"duplicate rule name {n!r}")
        for r in self.rules:
            if r.action == "tag" and not r.tag:
                raise ConfigError(f"rule {r.name!r}: action 'tag' requires 'tag'")
            if r.leaving_soon_collection and not self.integrations.plex:
                raise ConfigError(f"rule {r.name!r}: leaving_soon_collection requires plex")
            if not self.profile.providers and any(
                leaf.name == "streaming" and leaf.params[0] == "my_providers"
                for c in [r.when, *r.unless]
                for leaf in leaves(c)
            ):
                raise ConfigError(
                    f"rule {r.name!r}: streaming uses my_providers but profile.providers is empty"
                )
            for leaf in (x for c in [r.when, *r.unless] for x in leaves(c)):
                if leaf.name != "in_list":
                    continue
                for name in leaf.params:
                    try:
                        if self.list_proxy is None:
                            raise ValueError("unknown list source: " + name)
                        kind = "movie" if r.target == "radarr" else "series"
                        self.list_proxy.check_source(name, kind)
                    except ValueError as error:
                        raise PublicConfigError(f"rule {r.name!r}: {error}") from error
            needed = set().union(*(required_integrations(c) for c in [r.when, *r.unless]))
            missing = sorted(n for n in needed if getattr(self.integrations, n) is None)
            if missing:
                raise ConfigError(
                    f"rule {r.name!r}: its conditions require {', '.join(missing)}, not configured"
                )
        if self.list_proxy and not self.profile.providers:
            for rule in self.list_proxy.lists.values():
                if any(
                    leaf.name == "streaming" and leaf.params[0] == "my_providers"
                    for c in [rule.when, *rule.unless]
                    for leaf in leaves(c)
                ):
                    raise ConfigError(
                        "list streaming uses my_providers but profile.providers is empty"
                    )
        return self


def find_config_path(explicit: Path | None) -> Path:
    if explicit:
        if not explicit.exists():
            raise ConfigError(f"config file not found: {explicit}")
        return explicit
    candidates = []
    if os.environ.get("EXCLUDARR_CONFIG"):
        candidates.append(Path(os.environ["EXCLUDARR_CONFIG"]))
    candidates += [
        Path("excludarr.yml"),
        Path.home() / ".config/excludarr/excludarr.yml",
        Path("/config/excludarr.yml"),
        Path("/etc/excludarr/excludarr.yml"),
    ]
    for c in candidates:
        if c.exists():
            return c
    raise ConfigError("no config file found; tried: " + ", ".join(str(c) for c in candidates))


def _subst(value):
    """Expand ${VAR} inside parsed string values only.

    Substituting after parsing keeps secrets out of YAML error snippets and
    stops env values from injecting YAML structure.
    """
    if isinstance(value, dict):
        return {k: _subst(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_subst(v) for v in value]
    if not isinstance(value, str):
        return value

    def repl(m: re.Match) -> str:
        if m[1] not in os.environ:
            raise ConfigError(f"environment variable {m[1]} is not set")
        return os.environ[m[1]]

    return re.sub(r"\$\{(\w+)\}", repl, value)


class _UniqueLoader(yaml.SafeLoader):
    def construct_mapping(self, node, deep=False):
        keys = set()
        for key_node, _ in node.value:
            if key_node.tag == "tag:yaml.org,2002:merge":
                continue
            key = self.construct_object(key_node, deep=deep)
            if isinstance(key, (str, int, float, bool, type(None))):
                if key in keys:
                    raise ConfigError("duplicate YAML mapping key")
                keys.add(key)
        return super().construct_mapping(node, deep=deep)


def load_config(path: Path | None) -> tuple[Config, Path]:
    p = find_config_path(path)
    try:
        data = yaml.load(p.read_text(), Loader=_UniqueLoader) or {}
    except yaml.YAMLError as e:
        mark = getattr(e, "problem_mark", None)
        location = f" at line {mark.line + 1}, column {mark.column + 1}" if mark else ""
        raise ConfigError(f"invalid YAML in {p}{location}") from e
    data = _subst(data)
    try:
        return Config.model_validate(data), p
    except ValidationError as e:
        # include_input=False: never echo values (API keys, tokens) back in the error.
        msg = "; ".join(
            f"{'.'.join(map(str, err['loc'])) or 'config'}: {err['msg']}"
            for err in e.errors(include_input=False)
        )
        raise ConfigError(msg) from e


def database_url(config: Config, config_path: Path) -> str:
    return config.database or f"sqlite:///{config_path.parent / 'excludarr.db'}"
