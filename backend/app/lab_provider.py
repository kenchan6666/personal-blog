"""Bounded TikHub integration for public video metadata only."""
import asyncio
import json
import os
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException
from fastapi.responses import JSONResponse

from . import lab_short_video as short

ENDPOINT = "https://api.tikhub.io/api/v1/xiaohongshu/app_v2/get_video_note_detail"
MEDIA = re.compile(
    r"https://(?:sns-v[0-9]{1,3}(?:-ae)?\.rednotecdn\.com|sns-video-(?:hw|v2)\.xhscdn\.com)"
    r"/stream/[\w/-]+\.mp4(?:\?[^\s#\\]*)?", re.ASCII
)
SECRET = "klab_tikhub"
DAY_LIMIT = 20
MONTH_LIMIT = 200


def normalize_id(url):
    match = re.fullmatch(r"/(?:explore|discovery/item)/([0-9a-fA-F]{24})/?", urlsplit(url).path)
    return match[1].lower() if match else None


def values(obj):
    if isinstance(obj, dict):
        yield from obj.values()
    elif isinstance(obj, list):
        yield from obj


def matches(payload, note_id):
    # The response can contain recommendations. Only descend into video data
    # belonging to the exact note. Do not use a poster, related post or cache URL.
    queue = [payload]
    urls = {}
    while queue:
        item = queue.pop()
        if isinstance(item, dict) and item.get("id") == note_id:
            stack = [(item.get("video_info_v2") or {}, False, 0)]
            while stack:
                value, avc, pixels = stack.pop()
                if isinstance(value, str) and len(value) <= 8192 and MEDIA.fullmatch(value):
                    score = (avc, pixels, "rednotecdn.com" in urlsplit(value).netloc)
                    urls[value] = max(score, urls.get(value, score))
                elif isinstance(value, dict):
                    width, height = value.get("width"), value.get("height")
                    if isinstance(width, int) and isinstance(height, int):
                        pixels = width * height
                    for field, child in value.items():
                        stack.append((child, avc or field.lower() in {"h264", "avc"}, pixels))
                elif isinstance(value, list):
                    stack.extend((child, avc, pixels) for child in value)
        else:
            queue.extend(values(item))
    return sorted(urls, key=urls.get, reverse=True)[:4]


async def fetch_video(client, note_id, token, platform="xhs"):
    endpoint, params = ((ENDPOINT, {"note_id": note_id}) if platform == "xhs"
                        else short.api_request(platform, note_id))
    async with client.stream(
        "GET", endpoint, params=params,
        headers={"Authorization": "Bearer " + token}, follow_redirects=False
    ) as response:
        if response.status_code != 200:
            return []
        body = bytearray()
        async for part in response.aiter_bytes(16384):
            if len(body) + len(part) > 2097152:
                return []
            body.extend(part)
        payload = json.loads(body)
        if not isinstance(payload, dict) or payload.get("code") != 200:
            return []
        if platform != "xhs":
            return short.extract(platform, note_id, payload.get("data"))
        return matches(payload.get("data"), note_id)


async def key(update=None):
    env = os.getenv("TIKHUB_API_KEY", "").strip()
    if env:
        if update is not None:
            raise HTTPException(409, "managed_by_environment")
        return env
    from app.models import OwnerSecret, utc_now
    from app.store import current_store, new_document
    store = current_store()
    row = await store.find_one(OwnerSecret, name=SECRET)
    if update is None:
        return row.value if row else ""
    if not update:
        if row:
            await store.delete(row)
    elif row:
        row.value = update
        row.updated_at = utc_now()
        await store.save(row)
    else:
        await store.insert(new_document(OwnerSecret, name=SECRET, value=update))
    return update


def periods():
    now = datetime.now(timezone(timedelta(hours=8)))
    return f"klab:day:{now:%Y%m%d}", f"klab:month:{now:%Y%m}"


async def stats(redis):
    day, month = periods()
    return JSONResponse({
        "configured": bool(await key()),
        "managed": bool(os.getenv("TIKHUB_API_KEY", "").strip()),
        "day": int(await redis.get(day) or 0), "dayLimit": DAY_LIMIT,
        "month": int(await redis.get(month) or 0), "monthLimit": MONTH_LIMIT,
        "resolved": int(await redis.get(month + ":ok") or 0),
    }, headers={"Cache-Control": "no-store"})


async def reserve(redis, day, month):
    # Reserve before outbound I/O. Failed upstream attempts may still be billed.
    for name, ttl, limit in ((day, 172800, DAY_LIMIT), (month, 2764800, MONTH_LIMIT)):
        count = await redis.incr(name)
        if count == 1:
            await redis.expire(name, ttl)
        if count > limit:
            await redis.decr(name)
            if name == month:
                await redis.decr(day)
            raise HTTPException(429, "quota")


async def fallback(redis, note_id, platform="xhs"):
    if platform == "tiktok":
        valid = re.fullmatch("[0-9]{15,22}", note_id)
    elif platform == "douyin":
        valid = short.DY.fullmatch(note_id) or short.DY_SHORT.fullmatch(note_id)
    else:
        valid = platform == "xhs" and note_id and re.fullmatch("[0-9a-f]{24}", note_id)
    if not valid:
        return []
    token = await key()
    if not token:
        return []
    cache = f"klab:{platform}:{note_id}"
    cached = await redis.get(cache)
    if cached:
        pattern = MEDIA if platform == "xhs" else short.CDN[platform]
        return [url for url in json.loads(cached) if pattern.fullmatch(url)]
    # A short lease suppresses duplicate charges across concurrent workers.
    if not await redis.set(cache + ":pending", "1", ex=20, nx=True):
        raise HTTPException(429, "pending")
    day, month = periods()
    await reserve(redis, day, month)
    async with asyncio.timeout(16), httpx.AsyncClient(timeout=14, trust_env=False) as client:
        urls = await fetch_video(client, note_id, token, platform)
    if not urls:
        raise HTTPException(502, "provider_unavailable")
    await redis.set(cache, json.dumps(urls), ex=120 if platform == "xhs" else 60)
    await redis.incr(month + ":ok")
    await redis.expire(month + ":ok", 2764800)
    return urls
