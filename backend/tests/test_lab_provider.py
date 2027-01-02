import httpx
import pytest
from fastapi import HTTPException

from app import lab_provider as provider
from app.lab_media import resolve
from app.memory_redis import MemoryRedis

ID = "a" * 24
URL = "https://sns-v10.rednotecdn.com/stream/1/a.mp4?key=demo"
OTHER = URL.replace("v10", "v14-ae")
ADMIN = "/api/owner/lab/media"


async def test_exact_note_and_allowlist():
    def upstream(request):
        assert request.headers["Authorization"] == "Bearer example"
        assert request.url.params["note_id"] == ID
        return httpx.Response(200, json={"code": 200, "data": {"data": [
            {"id": "b" * 24, "video_info_v2": {"url": URL + "2"}},
            {"id": ID, "video_info_v2": {"media": [
                URL, URL, OTHER, URL.replace(".com", ".com.invalid"),
                URL.replace("https:", "http:"), "https://evil.invalid/a.mp4"
            ]}},
        ]}})
    async with httpx.AsyncClient(transport=httpx.MockTransport(upstream)) as client:
        assert set(await provider.fetch_video(client, ID, "example")) == {URL, OTHER}


async def test_login_keeps_only_id():
    def upstream(request):
        if request.url.host == "r.rednote.com":
            return httpx.Response(302, headers={"Location": "https://www.rednote.com/explore/" + ID + "?private=test"})
        return httpx.Response(302, headers={"Location": "/website-login/error"})
    reasons, ids = [], []
    async with httpx.AsyncClient(transport=httpx.MockTransport(upstream)) as client:
        assert not await resolve(client, "https://r.rednote.com/o/abc", reasons, ids)
    assert reasons == ["login_required"] and ids == [ID]


async def test_budget_cache_and_disabled_provider(monkeypatch):
    redis = MemoryRedis()
    monkeypatch.setenv("TIKHUB_API_KEY", "fake")
    monkeypatch.setattr(provider, "MONTH_LIMIT", 1)
    async def video(client, note, token, platform):
        assert note == ID and token == "fake"
        return [URL]
    monkeypatch.setattr(provider, "fetch_video", video)
    for _ in range(2):
        assert await provider.fallback(redis, ID) == [URL]
    with pytest.raises(HTTPException) as e:
        await provider.fallback(redis, "b" * 24)
    assert e.value.status_code == 429
    day, month = provider.periods()
    assert await redis.get(day) == await redis.get(month) == "1"
    assert await redis.get(month + ":ok") == "1"
    assert not await provider.fallback(redis, "garbage")


async def test_owner_settings(client, mailer, settings, monkeypatch):
    monkeypatch.delenv("TIKHUB_API_KEY", raising=False)
    assert (await client.get(ADMIN)).status_code == 401
    await client.post("/api/auth/otp/request", json={"email": settings.owner_email})
    await client.post("/api/auth/otp/verify", json={"email": settings.owner_email, "code": mailer.sent[-1]["code"]})
    assert not (await client.get(ADMIN)).json()["configured"]
    headers = {"content-type": "text/plain"}
    value = "example-test-value-123456"
    r = await client.put(ADMIN, headers=headers, content=value)
    assert r.json()["configured"] and value not in r.text
    assert value not in (await client.get(ADMIN)).text
    assert not (await client.delete(ADMIN)).json()["configured"]


def test_prefer_compatible_stream_then_resolution():
    streams = {"h265": [{"url": URL}], "h264": [
        {"width": 640, "height": 360, "url": OTHER},
        {"width": 1280, "height": 720, "url": URL + "2"},
    ]}
    result = provider.matches({"id": ID, "video_info_v2": streams}, ID)
    assert result == [URL + "2", OTHER, URL]


async def test_http_fallback(client, monkeypatch):
    from app import lab_media
    monkeypatch.setenv("TIKHUB_API_KEY", "test-token")
    calls = []
    async def unavailable(client, url, reasons, ids):
        reasons.append("login_required")
        ids.append(ID)
    async def video(client, note, token, platform):
        calls.append(note)
        return [URL, OTHER]
    monkeypatch.setattr(lab_media, "resolve", unavailable)
    monkeypatch.setattr(provider, "fetch_video", video)
    for _ in range(2):
        r = await client.post("/api/lab/media", content="https://r.rednote.com/o/abc",
                              headers={"content-type": "text/plain"})
        assert r.json() == {"url": URL, "alternates": [OTHER]}
        assert "no-store" in r.headers["cache-control"]
    assert calls == [ID]
