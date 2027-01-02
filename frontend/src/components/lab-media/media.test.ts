import { test } from "node:test";
import assert from "node:assert/strict";
import { identify, limited, mediaFile } from "./media";
const cdn = "https://sns-video-hw.xhscdn.com/stream/2/test.mp4";
test("classify shared text and direct links separately", () => {
  for (const s of [
    "r.rednote.com/o/ABC1",
    "xhslink.com/a/example",
    "www.xiaohongshu.com/explore/a1",
    "www.rednote.com/discovery/item/aa",
  ])
    assert.equal(identify("分享 https://" + s + "，打开")?.kind, "note");
  assert.equal(identify(cdn + "?v=1")?.kind, "direct");
  for (const s of [
    "https://sns-video-hw.xhscdn.com.example.com/stream/test.mp4",
    cdn.replace("https://", "https://a@"),
    cdn.replace("https:", "http:"),
    "https://www.rednote.com/website-login/error",
  ])
    assert.equal(identify(s), null);
});
test("bound downloads with or without a length header", async () => {
  const { signal } = new AbortController();
  await assert.rejects(limited(new Response("abcd"), 3, signal), /limit/);
  await assert.rejects(
    limited(
      new Response("abcd", { headers: { "Content-Length": "1000" } }),
      4,
      signal,
    ),
    /limit/,
  );
  assert.equal((await limited(new Response("abc"), 3, signal)).size, 3);
});
test("reject disguised HTML and truncated MP4", async (t) => {
  for (const body of ["<html>error</html>", "0000ftyp" + "x".repeat(25)]) {
    const fake = t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(body, {
          headers: { "Content-Type": "video/mp4", "Content-Length": "40" },
        }),
    );
    await assert.rejects(
      mediaFile(cdn, new AbortController().signal),
      /invalid/,
    );
    fake.mock.restore();
  }
});
test("recognize only observed public media hosts and retain URL query", () => {
  for (const host of ["sns-v11.rednotecdn.com", "sns-v28.rednotecdn.com"]) {
    const href = "https://" + host + "/stream/79/110/258/video_258.mp4?x=3&v=2";
    assert.deepEqual(identify(href), { kind: "direct", href });
    assert.equal(identify(href.replace(host, host + ".example.com")), null);
  }
});

test("try verified alternatives only", async (t) => {
  const { downloadFirst } = await import("./media");
  const calls: string[] = [];
  const primary = cdn
    .replace("video-hw", "v10")
    .replace("xhscdn", "rednotecdn");
  const backup = primary.replace("v10", "v14-ae");
  assert.equal(identify(cdn.replace("video-hw", "video-v2"))?.kind, "direct");
  assert.equal(identify("https://xhslink.cn/o/a1")?.kind, "note");
  t.mock.method(globalThis, "fetch", async (href: string) => {
    calls.push(href);
    return href === backup
      ? new Response("0000ftyp" + "a".repeat(25), {
          headers: { "Content-Type": "video/mp4" },
        })
      : new Response("", { status: 403 });
  });
  const blob = await downloadFirst(
    [primary, "https://untrusted.invalid/file.mp4", backup],
    new AbortController().signal,
  );
  assert.equal(blob.size, 33);
  assert.deepEqual(calls, [primary, backup]);
});

test("recognize single-video shares and strip tracking from provider URLs", () => {
  for (const link of [
    "https://vm.tiktok.com/Zabc1/",
    "https://vt.tiktok.com/Zabc1/",
    "https://www.tiktok.com/t/Zabc1/",
    "https://www.tiktok.com/@creator/video/7350810998023949599",
  ]) {
    assert.deepEqual(identify("分享 " + link + "?tracking=private，打开"), {
      kind: "tiktok",
      href: link,
    });
  }
  for (const link of [
    "https://www.douyin.com/video/6918273131559881997",
    "https://v.douyin.com/L4FJNR3/",
  ])
    assert.deepEqual(identify("复制 " + link + "?share_id=1"), {
      kind: "douyin",
      href: link,
    });
  for (const bad of [
    "https://www.tiktok.com/@creator",
    "https://v.douyin.com.invalid/aaa1/",
    "https://www.douyin.com/user/abc",
    "https://www.tiktok.com/@abc/video/123",
  ])
    assert.equal(identify(bad), null);
});
test("signed MP4 sources must be on video CDN hosts", async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (href: string) => {
    calls.push(href);
    return new Response("0000ftyp" + "a".repeat(25), {
      headers: { "Content-Type": "video/mp4" },
    });
  });
  for (const host of [
    "v11-colds.douyinvod.com",
    "v19.tiktokcdn-us.com",
    "v16m.tiktokcdn-us.com",
  ]) {
    const href = "https://" + host + "/a/video/tos/test/?signature=1";
    await mediaFile(href, new AbortController().signal);
    await assert.rejects(
      mediaFile(
        href.replace(host, host + ".invalid"),
        new AbortController().signal,
      ),
    );
  }
  assert.equal(calls.length, 3);
});
