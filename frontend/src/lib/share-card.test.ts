import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { wrapCardLines } from "./share-card";

const monoMeasure = (text: string) => text.length * 10;

describe("share card line wrapping", () => {
  it("wraps mixed CJK and English strings within width and caps lines with ellipsis", () => {
    const lines = wrapCardLines(
      "這是一篇關於 Next.js 與 FastAPI 個人站架構的深度筆記，包含完整部署流程與效能調整",
      140,
      2,
      monoMeasure,
    );
    assert.equal(lines.length, 2);
    assert.ok(lines[0].length <= 14);
    assert.ok(lines[1].endsWith("…"));
    assert.ok(monoMeasure(lines[1]) <= 140);
  });

  it("returns empty list for blank input", () => {
    assert.deepEqual(wrapCardLines("   ", 200, 3, monoMeasure), []);
  });
});
