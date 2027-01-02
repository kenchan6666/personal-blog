"""Public single-video share links. Never fetch media or follow arbitrary redirects."""
import re
from urllib.parse import urlsplit

TT = re.compile(r"https://(?:www\.|m\.)?tiktok\.com/(?:@[\w.]{1,40}/video|player/v1)/(\d{15,22})/?", re.ASCII)
TT_SHORT = re.compile(r"https://(?:(?:vm|vt)\.tiktok\.com/|www\.tiktok\.com/t/)[\w-]{4,64}/?", re.ASCII)
DY = re.compile(r"https://(?:(?:www\.)?douyin\.com/video/|www\.iesdouyin\.com/share/video/)(\d{15,22})/?", re.ASCII)
DY_SHORT = re.compile(r"https://v\.douyin\.com/[\w-]{4,64}/?", re.ASCII)
CDN = {
    "tiktok": re.compile(r"https://v[0-9][a-z0-9-]*\.tiktokcdn(?:-us|-eu)?\.com/[^\s#\\]+", re.ASCII),
    "douyin": re.compile(r"https://v[0-9][a-z0-9-]*\.douyinvod\.com/[^\s#\\]+", re.ASCII),
}


def classify(url):
    clean = url.split("?", 1)[0]
    if TT.fullmatch(clean) or TT_SHORT.fullmatch(clean):
        return "tiktok", clean
    if DY.fullmatch(clean) or DY_SHORT.fullmatch(clean):
        return "douyin", clean
    return None


async def target(client, platform, clean):
    if platform == "douyin":
        direct = DY.fullmatch(clean)
        if direct:
            return "https://www.douyin.com/video/" + direct[1]
        return clean if DY_SHORT.fullmatch(clean) else None
    for _ in range(3):
        direct = TT.fullmatch(clean)
        if direct:
            return direct[1]
        if not TT_SHORT.fullmatch(clean):
            break
        async with client.stream("GET", clean, follow_redirects=False) as response:
            if not response.next_request:
                break
            clean = str(response.next_request.url).split("#")[0].split("?")[0]
    return None


def api_request(platform, ref):
    if platform == "douyin":
        return "https://api.tikhub.io/api/v1/hybrid/video_data", {"minimal": "true", "url": ref}
    return "https://api.tikhub.io/api/v1/tiktok/app/v3/fetch_one_video_v3", {"aweme_id": ref}


def extract(platform, ref, data):
    if not isinstance(data, dict):
        return []
    if platform == "douyin":
        direct = DY.fullmatch(ref)
        if data.get("platform") != "douyin" or data.get("type") != "video":
            return []
        if direct and str(data.get("aweme_id")) != direct[1]:
            return []
        video = data.get("video_data")
        if not isinstance(video, dict):
            return []
        sources = [video.get("wm_video_url_HQ"), video.get("wm_video_url")]
    else:
        post = data.get("aweme_detail")
        if not isinstance(post, dict) or str(post.get("aweme_id")) != ref:
            return []
        if post.get("is_private") or (post.get("aweme_control") or {}).get("can_share") is False:
            return []
        if (post.get("video_control") or {}).get("allow_download") is False:
            return []
        video = post.get("video") or {}
        streams = [video.get("download_addr"), video.get("play_addr")]
        streams.extend(item.get("play_addr") for item in video.get("bit_rate") or [] if isinstance(item, dict))
        sources = [url for stream in streams if isinstance(stream, dict) for url in stream.get("url_list") or []]
    picked = {}
    for url in sources:
        if isinstance(url, str) and len(url) <= 8192 and CDN[platform].fullmatch(url):
            picked.setdefault(urlsplit(url).hostname, url)
    return list(picked.values())[:4]
