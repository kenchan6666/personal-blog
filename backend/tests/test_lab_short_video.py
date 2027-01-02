import httpx
import pytest
from app import lab_short_video as short
from app import lab_provider as provider

ID = "7350810998023949599"
TT = "https://www.tiktok.com/@creator/video/" + ID
DY = "https://v.douyin.com/L4FJNR3/"
TFILE = "https://v19.tiktokcdn-us.com/hash/video/?key=1"
DFILE = "https://v11-colds.douyinvod.com/hash/file/?a=b"


@pytest.mark.parametrize("url", ["https://v.douyin.com.invalid/abc123",
    "https://www.tiktok.com/@creator", "https://vt.tiktok.com@evil.invalid/foo123",
    "http://v.douyin.com/abc123", "https://vm.tiktok.com/../login"])
def test_reject_unknown(url):
    assert short.classify(url) is None


async def test_tiktok_shortlink_only_follows_allowed_destinations():
    visited = []
    def server(request):
        visited.append(request.url.host)
        return httpx.Response(302, headers={"Location": TT if request.url.path == "/abc123" else "https://example.org/"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(server)) as c:
        assert await short.target(c, "tiktok", "https://vm.tiktok.com/abc123") == ID
        assert await short.target(c, "tiktok", "https://vt.tiktok.com/def123") is None
    assert visited == ["vm.tiktok.com", "vt.tiktok.com"]


async def test_specific_endpoints_and_cdn_selection():
    def server(request):
        assert request.url.host == "api.tikhub.io"
        if request.url.path.endswith("fetch_one_video_v3"):
            assert request.url.params["aweme_id"] == ID
            data = {"aweme_detail": {"aweme_id": ID, "video": {
                "bit_rate": [{"play_addr": {"url_list": [DFILE, TFILE]}}]}}}
        else:
            assert request.url.params["url"] == DY
            data = {"type": "video", "platform": "douyin", "video_data": {
                "wm_video_url_HQ": DFILE, "wm_video_url": TFILE}}
        return httpx.Response(200, json={"data": data, "code": 200})
    async with httpx.AsyncClient(transport=httpx.MockTransport(server)) as c:
        assert await provider.fetch_video(c, ID, "test", "tiktok") == [TFILE]
        assert await provider.fetch_video(c, DY, "test", "douyin") == [DFILE]
    assert not short.extract("tiktok", ID, {"aweme_detail": {"aweme_id": "wrong"}})
    assert not short.extract("douyin", DY, {"type": "image", "platform": "douyin"})


async def test_shares_use_existing_cache_and_budget(client, monkeypatch):
    from app import lab_media
    monkeypatch.setattr(lab_media, "recent", lab_media.deque())
    monkeypatch.setenv("TIKHUB_API_KEY", "test")
    requests = []
    async def video(client, ref, token, platform):
        requests.append((ref, platform))
        return [DFILE if platform == "douyin" else TFILE]
    monkeypatch.setattr(provider, "fetch_video", video)
    for url in (TT, DY, DY):
        res = await client.post("/api/lab/media", content=url+"?tracking=secret",
                                headers={"Content-Type": "text/plain"})
        assert res.json()["url"] == (DFILE if url == DY else TFILE)
    assert requests == [(ID, "tiktok"), (DY, "douyin")]
