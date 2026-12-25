from datetime import UTC, datetime

import httpx
import pytest
import respx

from excludarr.clients.http import IntegrationError
from excludarr.clients.seerr import SeerrClient
from excludarr.config import SeerrIntegration

API = "http://seerr.test/api/v1"


def req(i, **kw):
    return {
        "id": i,
        "type": "tv",
        "createdAt": "2024-05-01T10:00:00.000Z",
        "media": {"id": 50 + i, "tmdbId": 10 + i, "tvdbId": 20 + i, "mediaType": "tv"},
        "requestedBy": {"plexUsername": "Bob", "displayName": "Bobby", "email": None},
        "seasons": [{"seasonNumber": 1}],
    } | kw


@respx.mock
def test_requests_paging():
    def handler(request):
        skip = int(request.url.params["skip"])
        results = [req(1)] if skip == 0 else [req(2)]  # skip advances by len(results)
        return httpx.Response(200, json={"pageInfo": {"pages": 2}, "results": results})

    route = respx.get(f"{API}/request").mock(side_effect=handler)
    out = SeerrClient(SeerrIntegration(url="http://seerr.test", api_key="k")).requests()
    assert [r.id for r in out] == [1, 2]
    assert [c.request.url.params["skip"] for c in route.calls] == ["0", "1"]
    assert route.calls[0].request.headers["X-Api-Key"] == "k"
    assert out[0].created_at == datetime(2024, 5, 1, 10, tzinfo=UTC)
    assert out[0].requested_by == {"bob", "bobby"}
    assert out[0].requester_name == "Bobby"
    assert out[0].seasons == {1}


@respx.mock
def test_seerr_deletes():
    m = respx.delete(f"{API}/media/5").mock(return_value=httpx.Response(204))
    r = respx.delete(f"{API}/request/7").mock(return_value=httpx.Response(204))
    c = SeerrClient(SeerrIntegration(url="http://seerr.test", api_key="k"))
    c.delete_media(5)
    c.delete_request(7)
    assert m.called and r.called


@respx.mock
def test_refused_delete_explains_the_csrf_option():
    respx.delete(f"{API}/media/5").respond(403)
    respx.delete(f"{API}/request/7").respond(404)
    c = SeerrClient(SeerrIntegration(url="http://seerr.test", api_key="k"))
    with pytest.raises(IntegrationError, match="HTTP 403.*csrf") as refused:
        c.delete_media(5)
    assert refused.value.status == 403
    with pytest.raises(IntegrationError, match="HTTP 404$"):
        c.delete_request(7)


@pytest.mark.parametrize("url", ["http://seerr.test", "https://seerr.test"])
@respx.mock
def test_csrf_option_sends_the_token_and_its_secret(url):
    # Seerr marks both cookies Secure, also when it is reached over plain http.
    cookies = [
        ("set-cookie", "_csrf=s3cret; Path=/; HttpOnly; Secure; SameSite=Strict"),
        ("set-cookie", "XSRF-TOKEN=t0ken; Path=/; Secure; SameSite=Strict"),
    ]
    status = respx.get(f"{url}/api/v1/status").respond(json={}, headers=cookies)
    media = respx.delete(f"{url}/api/v1/media/5").respond(204)
    request = respx.delete(f"{url}/api/v1/request/7").respond(204)
    c = SeerrClient(SeerrIntegration(url=url, api_key="k", csrf=True))
    c.delete_media(5)
    c.delete_request(7)
    assert status.call_count == 1  # one token serves the whole run
    for route in (media, request):
        headers = route.calls[0].request.headers
        assert headers["X-XSRF-TOKEN"] == "t0ken" and headers["X-Api-Key"] == "k"
        assert headers.get_list("cookie") == ["_csrf=s3cret"]


@respx.mock
def test_csrf_option_is_harmless_when_seerr_has_no_protection():
    respx.get(f"{API}/status").respond(json={})
    media = respx.delete(f"{API}/media/5").respond(204)
    SeerrClient(SeerrIntegration(url="http://seerr.test", api_key="k", csrf=True)).delete_media(5)
    assert "X-XSRF-TOKEN" not in media.calls[0].request.headers


@respx.mock
def test_without_the_csrf_option_no_token_is_requested():
    media = respx.delete(f"{API}/media/5").respond(204)
    SeerrClient(SeerrIntegration(url="http://seerr.test", api_key="k")).delete_media(5)
    assert media.called and len(respx.calls) == 1
