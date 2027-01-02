import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { shortcut } from "./local";
test("Safari shortcut returns only a unique public video and ignores login pages", () => {
  const href = "https://www.rednote.com/discovery/item/abc?x=1";
  const mp4 = "https://sns-v22.rednotecdn.com/stream/1/video.mp4?a=b&c=d";
  function run(url: string, ...sources: string[]) {
    let result = "";
    runInNewContext(shortcut, {
      location: { href: url },
      document: {
        head: {
          querySelectorAll: () => sources.map((content) => ({ content })),
        },
      },
      completion: (s: string) => {
        result = s;
      },
    });
    return result;
  }
  assert.equal(run(href, mp4, mp4), mp4);
  assert.equal(run(href, mp4, mp4 + "2"), "No public MP4");
  assert.equal(
    run(href, mp4.replace(".com/", ".com.invalid/")),
    "No public MP4",
  );
  assert.equal(
    run("https://www.rednote.com/website-login/error", mp4),
    "No public MP4",
  );
});
