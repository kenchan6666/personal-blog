"""Resolve a single public note. Never proxy video bytes."""
import asyncio
import re
import time
from collections import deque
from html.parser import HTMLParser

import httpx
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

from . import lab_short_video as short
from .lab_provider import MEDIA, fallback, normalize_id

NOTE = re.compile(
    r"https://(?:r\.rednote\.com/o/[\w-]+|xhslink\.(?:com|cn)/(?:[a-zA-Z]/)?[\w-]+|"
    r"www\.(?:xiaohongshu|rednote)\.com/(?:explore|discovery/item)/[a-zA-Z0-9]+)/?"
    r"(?:\?[^\s#\\]*)?", re.ASCII
)
HEADERS = {
    "Accept": "text/html,application/xhtml+xml",
    "Accept-Language": "zh-Hant,zh;q=0.9,en;q=0.8",
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
}


class Tags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = set()
        self.has_video = False

    def handle_starttag(self, tag, attrs):
        if tag != "meta":
            return
        a = dict(attrs)
        url = a.get("content") or ""
        if "og:video" not in (a.get("name"), a.get("property")):
            return
        self.has_video = True
        if len(url) <= 8192 and MEDIA.fullmatch(url):
            self.urls.add(url)


async def resolve(client, url, reasons=None, ids=None):
    def fail(reason):
        if reasons is not None:
            reasons.append(reason)
        return None

    for _ in range(5):
        if len(url) > 8192 or not NOTE.fullmatch(url):
            return fail("unsupported_redirect")
        note_id = normalize_id(url)
        if ids is not None and note_id:
            if ids and ids[0] != note_id:
                return fail("unsupported_redirect")
            ids.append(note_id)
        async with client.stream("GET", url, follow_redirects=False) as response:
            if response.next_request:
                target = response.next_request.url
                if "login" in target.path or target.path.startswith("/signin"):
                    return fail("login_required")
                url = str(target).split("#")[0]
                continue
            if response.status_code != 200 or not response.headers.get(
                "content-type", ""
            ).lower().startswith("text/html"):
                return fail("source_unavailable")
            body = bytearray()
            async for part in response.aiter_bytes(16384):
                if len(body) + len(part) > 2097152:
                    return fail("page_too_large")
                body.extend(part)
            tags = Tags()
            tags.feed(body.decode("utf8", "replace"))
            if len(tags.urls) == 1:
                return next(iter(tags.urls))
            return fail("unsupported_video" if tags.has_video else "no_video")
    return fail("too_many_redirects")


# Per worker. Bound both the request history and active outbound connections.
recent = deque()
slots = asyncio.Semaphore(2)


async def lookup(request: Request, ip: str):
    if request.headers.get("content-type", "").split(";")[0] != "text/plain":
        raise HTTPException(415)
    data = bytearray()
    async for part in request.stream():
        if len(data) + len(part) > 8192:
            raise HTTPException(413)
        data.extend(part)
    url = data.decode("utf8", "replace").split("#")[0]
    video = short.classify(url)
    if not video and not NOTE.fullmatch(url):
        raise HTTPException(400)
    now = time.monotonic()
    while recent and recent[0][0] <= now - 60:
        recent.popleft()
    if slots.locked() or len(recent) >= 30 or sum(k == ip for _, k in recent) >= 3:
        raise HTTPException(429)
    recent.append((now, ip))
    reasons, ids = [], []
    async with slots:
        if video:
            platform, clean = video
            try:
                async with asyncio.timeout(8), httpx.AsyncClient(timeout=6, trust_env=False) as client:
                    ref = await short.target(client, platform, clean)
                if not ref:
                    raise HTTPException(422, "invalid_video")
                urls = await fallback(request.app.state.redis, ref, platform)
            except (TimeoutError, httpx.HTTPError, httpx.InvalidURL, ValueError, RecursionError, TypeError, AttributeError):
                raise HTTPException(502, "provider_unavailable") from None
            if not urls:
                raise HTTPException(422, "no_video")
            return JSONResponse({"url": urls[0], "alternates": urls[1:]},
                                headers={"Cache-Control": "private, no-store"})
        try:
            async with asyncio.timeout(10), httpx.AsyncClient(
                headers=HEADERS, timeout=8, trust_env=False
            ) as client:
                media = await resolve(client, url, reasons, ids)
        except (TimeoutError, httpx.HTTPError, httpx.InvalidURL, ValueError):
            media = None
        reason = reasons[0] if reasons else "upstream_error"
        urls = [media] if media else []
        if not urls and ids and reason in {"login_required", "unsupported_video", "upstream_error", "no_video"}:
            try:
                urls = await fallback(request.app.state.redis, ids[0])
            except (TimeoutError, httpx.HTTPError, ValueError, RecursionError):
                raise HTTPException(502, "provider_unavailable") from None
        if not urls:
            raise HTTPException(422, detail=reason)
        return JSONResponse({"url": urls[0], "alternates": urls[1:]},
                            headers={"Cache-Control": "private, no-store"})
