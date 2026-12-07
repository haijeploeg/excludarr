import pytest


@pytest.fixture
def minimal_cfg():
    return {
        "integrations": {
            "radarr": {"url": "http://radarr:7878", "api_key": "k"},
            "sonarr": {"url": "http://sonarr:8989", "api_key": "k"},
        }
    }


@pytest.fixture
def sent(monkeypatch):
    """Records notifications as (apprise_url, title, body) instead of sending them."""
    from excludarr import notifications

    calls = []
    monkeypatch.setattr(notifications, "_send", lambda url, t, b: calls.append((url, t, b)))
    return calls
