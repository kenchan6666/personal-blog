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
