import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  initialShellBrandState,
  needShellRefresh,
  resolveDisplayedBrand,
  withResolvedBrand,
} from "./shell-brand";

describe("shell brand caching", () => {
  it("uses the server-rendered brand immediately without flashing fallback", () => {
    const state = initialShellBrandState("zh-Hant", "Chan Yat Nam");
    assert.equal(resolveDisplayedBrand(state, "zh-Hant", "ken"), "Chan Yat Nam");
    assert.equal(needShellRefresh(state, "zh-Hant", false), false);
  });

  it("keeps the resolved brand across same-locale route changes", () => {
    const state = initialShellBrandState("zh-Hant", "Chan Yat Nam");
    assert.equal(resolveDisplayedBrand(state, "zh-Hant", "ken"), "Chan Yat Nam");
    assert.equal(needShellRefresh(state, "zh-Hant", false), false);
  });

  it("keeps the last known brand instead of flashing fallback when switching to an uncached locale", () => {
    const state = initialShellBrandState("zh-Hant", "Chan Yat Nam");
    assert.equal(resolveDisplayedBrand(state, "en", "ken"), "Chan Yat Nam");
    assert.equal(needShellRefresh(state, "en", false), true);

    const updated = withResolvedBrand(state, "en", "Chan Yat Nam");
    assert.equal(resolveDisplayedBrand(updated, "en", "ken"), "Chan Yat Nam");
    assert.equal(needShellRefresh(updated, "en", false), false);
  });

  it("refreshes without losing the displayed brand when returning from admin", () => {
    const state = initialShellBrandState("zh-Hant", "Chan Yat Nam");
    assert.equal(needShellRefresh(state, "zh-Hant", true), true);
    assert.equal(resolveDisplayedBrand(state, "zh-Hant", "ken"), "Chan Yat Nam");
  });

  it("falls back to dictionary brand only before any CMS brand has loaded", () => {
    const state = initialShellBrandState("zh-Hant", undefined);
    assert.equal(resolveDisplayedBrand(state, "zh-Hant", "ken"), "ken");
    assert.equal(needShellRefresh(state, "zh-Hant", false), true);
  });
});
