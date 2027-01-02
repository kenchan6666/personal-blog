import asyncio

import httpx
import pytest

from app.lab_media import resolve

NOTE = "https://r.rednote.com/o/abc"
VIDEO = "https://sns-v28.rednotecdn.com/stream/1/video.mp4?x=1&y=2"


@pytest.mark.parametrize("target", [
    "https://localhost/explore/a", "http://www.rednote.com/explore/a",
    "https://www.rednote.com@localhost/explore/a",
    "https://www.rednote.com/website-login/error",
    "https://www.rednote.com.evil.example/explore/a",
])
def test_reject_untrusted_redirect(target):
    def upstream(request):
        assert str(request.url) == NOTE
        return httpx.Response(302, headers={"Location": target})
    assert asyncio.run(run(upstream)) is None


async def run(handler):
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        return await resolve(client, NOTE)


def test_public_metadata():
    def page(markup):
        def upstream(request):
            if str(request.url) == NOTE:
                return httpx.Response(302, headers={"Location": "https://www.rednote.com/explore/123"})
            return httpx.Response(200, headers={"Content-Type": "text/html"}, text=markup)
        return asyncio.run(run(upstream))
    tag = f'<meta name="og:video" content="{VIDEO.replace("&", "&amp;")}">'
    assert page(tag) == VIDEO
    assert page(tag.replace("name", "property")) == VIDEO
    assert page(tag + tag.replace("video.mp4", "other.mp4")) is None
    assert page(tag.replace("sns-v28", "untrusted")) is None
    assert page("x" * 2097153 + tag) is None


def test_stop_before_login_and_report_only_a_fixed_reason():
    def upstream(request):
        assert str(request.url) == NOTE
        return httpx.Response(302, headers={"Location": "https://www.rednote.com/website-login/error?private=ignored"})

    async def check():
        async with httpx.AsyncClient(transport=httpx.MockTransport(upstream)) as client:
            reasons = []
            assert await resolve(client, NOTE, reasons) is None
            assert reasons == ["login_required"]
    asyncio.run(check())
