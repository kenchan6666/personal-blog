"""Resolve a single public note. Never proxy video bytes."""
import asyncio
import re
import time
from collections import deque
from html.parser import HTMLParser

import httpx
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

NOTE = re.compile(
    r"https://(?:r\.rednote\.com/o/[\w-]+|xhslink\.com/(?:[a-zA-Z]/)?[\w-]+|"
    r"www\.(?:xiaohongshu|rednote)\.com/(?:explore|discovery/item)/[a-zA-Z0-9]+)/?"
    r"(?:\?[^\s#\\]*)?", re.ASCII
)
MEDIA = re.compile(
    r"https://(?:sns-v(?:11|28)\.rednotecdn\.com|sns-video-hw\.xhscdn\.com)"
    r"/stream/[\w/-]+\.mp4(?:\?[^\s#\\]*)?", re.ASCII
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

    def handle_starttag(self, tag, attrs):
        if tag != "meta":
            return
        a = dict(attrs)
        url = a.get("content") or ""
        if ("og:video" in (a.get("name"), a.get("property"))
                and len(url) <= 8192 and MEDIA.fullmatch(url)):
            self.urls.add(url)


async def resolve(client, url):
    for _ in range(5):
        if len(url) > 8192 or not NOTE.fullmatch(url):
            return None
        async with client.stream("GET", url, follow_redirects=False) as response:
            if response.next_request:
                url = str(response.next_request.url).split("#")[0]
                continue
            if response.status_code != 200 or not response.headers.get(
                "content-type", ""
            ).lower().startswith("text/html"):
                return None
            body = bytearray()
            async for part in response.aiter_bytes(16384):
                if len(body) + len(part) > 2097152:
                    return None
                body.extend(part)
            tags = Tags()
            tags.feed(body.decode("utf8", "replace"))
            return next(iter(tags.urls)) if len(tags.urls) == 1 else None
    return None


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
    if not NOTE.fullmatch(url):
        raise HTTPException(400)
    now = time.monotonic()
    while recent and recent[0][0] <= now - 60:
        recent.popleft()
    if slots.locked() or len(recent) >= 30 or sum(k == ip for _, k in recent) >= 6:
        raise HTTPException(429)
    recent.append((now, ip))
    try:
        async with slots, asyncio.timeout(25), httpx.AsyncClient(
            headers=HEADERS, timeout=12, trust_env=False
        ) as client:
            media = await resolve(client, url)
    except (TimeoutError, httpx.HTTPError, httpx.InvalidURL, ValueError):
        media = None
    if not media:
        raise HTTPException(422)
    return JSONResponse({"url": media}, headers={"Cache-Control": "private, no-store"})
