"""Small read-only probes using the existing integration HTTP transport."""

from urllib.parse import urlsplit

from pydantic import ValidationError

from excludarr.clients.http import HttpClient, IntegrationError
from excludarr.config import ConfigError, Integration, PlexIntegration, _subst


def check_connection(store, name, patch):
    if name not in {"radarr", "sonarr", "tautulli", "seerr", "plex"}:
        raise ConfigError("Unknown integration")
    content = store._bytes()
    raw = store._tree(content) if content is not None else {}
    stored = raw.get("integrations", {}).get(name) or {}
    candidate = _subst(dict(stored) | patch)
    try:
        cfg = (PlexIntegration if name == "plex" else Integration).model_validate(candidate)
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
