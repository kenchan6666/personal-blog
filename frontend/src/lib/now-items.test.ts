import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { OwnerNowItem } from "./api";
import {
  isNowItemFilled,
  pruneEmptyNowItems,
  removeNowItemAt,
} from "./now-items";

const blank = (order = 0): OwnerNowItem => ({
  label: { "zh-Hant": "", "zh-Hans": "", en: "" },
  text: { "zh-Hant": "", "zh-Hans": "", en: "" },
  note: { "zh-Hant": "", "zh-Hans": "", en: "" },
  order,
});

const filled = (label: string, text: string, order = 0): OwnerNowItem => ({
  label: { "zh-Hant": label, "zh-Hans": "", en: "" },
  text: { "zh-Hant": text, "zh-Hans": "", en: "" },
  note: { "zh-Hant": "", "zh-Hans": "", en: "" },
  order,
});

describe("now-items helpers", () => {
  it("detects filled vs blank items across locales", () => {
    assert.equal(isNowItemFilled(blank()), false);
    assert.equal(isNowItemFilled(filled("工作", "寫代碼")), true);
  });

  it("prunes blank draft rows while preserving filled rows", () => {
    const items = [blank(0), filled("太鼓", "打全良", 1), blank(2)];
    const pruned = pruneEmptyNowItems(items);
    assert.equal(pruned.length, 1);
    assert.equal(pruned[0].label["zh-Hant"], "太鼓");
  });

  it("removes exact item by index without mutating input", () => {
    const items = [filled("A", "1", 0), filled("B", "2", 1), filled("C", "3", 2)];
    const next = removeNowItemAt(items, 1);
    assert.deepEqual(
      next.map((item) => item.label["zh-Hant"]),
      ["A", "C"],
    );
    assert.equal(items.length, 3);
  });
});
