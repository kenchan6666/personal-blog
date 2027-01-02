const mediaHosts = new Set([
  "sns-video-hw.xhscdn.com",
  "sns-video-v2.xhscdn.com",
]);
export function identify(raw: string) {
  const found = raw.match(/https:\/\/[^\s<>"'，。！？、；【】（）]+/gi) ?? [];
  for (const value of found) {
    try {
      const url = new URL(value.replace(/[),.!;]+$/, ""));
      if (url.username || url.password || url.port || url.protocol !== "https:")
        continue;
      const host = url.hostname,
        path = url.pathname;
      const href = url.href;
      const clean = url.origin + path;
      if (
        /^https:\/\/(?:(?:www\.|m\.)?tiktok\.com\/(?:@[\w.]{1,40}\/video|player\/v1)\/\d{15,22}|(?:(?:vm|vt)\.tiktok\.com\/|www\.tiktok\.com\/t\/)[\w-]{4,64})\/?$/.test(
          clean,
        )
      )
        return { kind: "tiktok", href: clean } as const;
      if (
        /^https:\/\/(?:(?:(?:www\.)?douyin\.com\/video\/|www\.iesdouyin\.com\/share\/video\/)\d{15,22}|v\.douyin\.com\/[\w-]{4,64})\/?$/.test(
          clean,
        )
      )
        return { kind: "douyin", href: clean } as const;
      if (
        (mediaHosts.has(host) ||
          /^sns-v[0-9]{1,3}(?:-ae)?\.rednotecdn\.com$/.test(host)) &&
        /^\/stream\/[\w/-]+\.mp4$/i.test(path)
      )
        return { kind: "direct", href } as const;
      if (
        (host === "r.rednote.com" && /^\/o\/[a-z0-9_-]+\/?$/i.test(path)) ||
        ((host === "xhslink.com" || host === "xhslink.cn") &&
          /^\/(?:[a-z]\/)?[a-z0-9_-]+\/?$/i.test(path)) ||
        (["www.xiaohongshu.com", "www.rednote.com"].includes(host) &&
          /^\/(?:explore|discovery\/item)\/[a-z0-9]+\/?$/i.test(path))
      )
        return { kind: "note", href } as const;
    } catch {
      continue;
    }
  }
  return null;
}
export async function limited(
  response: Response,
  max: number,
  signal: AbortSignal,
) {
  const size = Number(response.headers.get("content-length"));
  if (size > max || !response.body) {
    await response.body?.cancel();
    throw Error("limit");
  }
  const reader = response.body.getReader();
  const parts: BlobPart[] = [];
  let bytes = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > max) throw Error("limit");
      parts.push(value as Uint8Array<ArrayBuffer>);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return new Blob(parts, { type: response.headers.get("content-type") || "" });
}
export async function mediaFile(href: string, signal: AbortSignal) {
  const cdn =
    /^https:\/\/v[0-9][a-z0-9-]*\.(?:douyinvod|tiktokcdn(?:-us|-eu)?)\.com\/[^\s#\\]+$/.test(
      href,
    );
  if (
    !cdn &&
    (identify(href)?.kind !== "direct" || identify(href)?.href !== href)
  )
    throw Error("invalid");
  const r = await fetch(href, {
    signal,
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
  });
  if (
    r.status !== 200 ||
    r.headers.get("content-type")?.split(";")[0] !== "video/mp4"
  ) {
    await r.body?.cancel();
    throw Error("invalid");
  }
  const blob = await limited(r, 50 * 1024 * 1024, signal);
  if (
    blob.size < 24 ||
    (await blob.slice(4, 8).text()) !== "ftyp" ||
    (!r.headers.has("content-encoding") &&
      Number(r.headers.get("content-length")) > 0 &&
      blob.size !== Number(r.headers.get("content-length")))
  )
    throw Error("invalid");
  return blob;
}
export async function noteLink(href: string, signal: AbortSignal) {
  if (identify(href)?.kind !== "note" || identify(href)?.href !== href)
    throw Error("invalid");
  const page = await fetch(href, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
  });
  if (
    !page.ok ||
    !page.headers.get("content-type")?.includes("text/html") ||
    identify(page.url)?.kind !== "note"
  )
    return null;
  const markup = await (await limited(page, 2 * 1024 * 1024, signal)).text();
  const doc = new DOMParser().parseFromString(markup, "text/html");
  return publicMedia(doc, page.url);
}

// Ignore embedded scripts, suggested posts, posters and guessed quality variants.
export function publicMedia(doc: Document, url: string) {
  const entries = doc.querySelectorAll(
    'a[download][href],meta[name="og:video"],meta[property="og:video"]',
  );
  const unique = new Set<string>();
  for (const node of entries) {
    const raw = node.getAttribute(node.tagName === "META" ? "content" : "href");
    if (!raw) continue;
    try {
      const href = new URL(raw, url).href;
      const parsed = identify(href);
      if (parsed?.kind === "direct" && parsed.href === href) unique.add(href);
    } catch {
      continue;
    }
  }
  return unique.size === 1 ? [...unique][0] : null;
}

export async function downloadFirst(sources: string[], signal: AbortSignal) {
  let last: unknown = Error("invalid");
  for (const url of sources.slice(0, 4)) {
    signal.throwIfAborted();
    try {
      return await mediaFile(url, signal);
    } catch (e) {
      if (e instanceof Error && e.message === "limit") throw e;
      last = e;
    }
  }
  throw last;
}
