"""Small read-only probes using the existing integration HTTP transport."""

from urllib.parse import urlsplit

from pydantic import ValidationError

from excludarr.clients.http import HttpClient, IntegrationError
from excludarr.config import ConfigError, Integration, PlexIntegration, SeerrIntegration, _subst

_MODELS = {
    "radarr": Integration,
    "sonarr": Integration,
    "tautulli": Integration,
    "seerr": SeerrIntegration,
    "plex": PlexIntegration,
}


def reject_new_env_refs(stored, draft):
    """A browser draft may keep a stored ``${VAR}`` value but never introduce one.

    Test endpoints expand the draft and send it to a draft-chosen address, so a new
    reference would let a signed-in browser read arbitrary environment variables.
    """
    for key, value in draft.items():
        if isinstance(value, str) and "${" in value and value != stored.get(key):
            raise ConfigError("Environment references can only be set in the config file")


def _origin(url):
    parts = urlsplit(str(_subst({"url": url})["url"]))
    return parts.scheme, parts.hostname, parts.port


def check_connection(store, name, patch):
    if name not in _MODELS:
        raise ConfigError("Unknown integration")
    content = store._bytes()
    raw = store._tree(content) if content is not None else {}
    stored = raw.get("integrations", {}).get(name) or {}
    reject_new_env_refs(stored, patch)
    secret = "token" if name == "plex" else "api_key"
    if (
        stored.get(secret)
        and not patch.get(secret)
        and patch.get("url")
        and _origin(patch["url"]) != _origin(stored.get("url", ""))
    ):
        # Never send the stored credential to an address it was not saved for.
        raise ConfigError("Enter the API key or token again to test a different address")
    candidate = _subst(dict(stored) | patch)
    try:
        cfg = _MODELS[name].model_validate(candidate)
        url = urlsplit(cfg.url)
        if not url.hostname or url.username or url.password or url.query or url.fragment:
            raise ConfigError("Use an integration URL without credentials, query or fragment")
        suffix = "/api/v3" if name in {"radarr", "sonarr"} else "/api/v1" if name == "seerr" else ""
        headers = (
            {"X-Plex-Token": cfg.token, "Accept": "application/json"}
            if name == "plex"
            else {"X-Api-Key": cfg.api_key}
        )
        http = HttpClient(
            name, cfg.url + suffix, headers, verify=cfg.verify_ssl, timeout=10, retries=0
        )
        try:
            if name == "tautulli":
                data = http.get("/api/v2", params={"apikey": cfg.api_key, "cmd": "get_server_info"})
                if data.get("response", {}).get("result") != "success":
                    raise ConfigError("Connection failed; check the URL and credentials")
            elif name == "seerr":
                data = http.get("/request", params={"take": 1, "skip": 0, "filter": "all"})
                if not isinstance(data, dict) or not isinstance(data.get("results"), list):
                    raise ConfigError("Unexpected integration response")
            else:
                data = http.get("/library/sections" if name == "plex" else "/system/status")
                if not isinstance(data, dict):
                    raise ConfigError("Unexpected integration response")
        finally:
            http.close()
    except (ValidationError, IntegrationError, ValueError, TypeError, KeyError) as error:
        raise ConfigError("Connection failed; check the URL and credentials") from error
    return {"connected": True}
