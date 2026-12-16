import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  guideContextFromPath,
  guidePromptsForPath,
  resolveInternalGuideHref,
} from "./guide-context";

const SAMPLE_PROMPTS = {
  prompts: ["General 1", "General 2", "General 3", "General 4"],
  contextPrompts: {
    project: ["Project 1", "Project 2"],
    article: ["Article 1", "Article 2"],
    resume: ["Resume 1", "Resume 2"],
    about: ["About 1", "About 2"],
  },
};

describe("public guide route context", () => {
  it("classifies localized portfolio routes accurately", () => {
    assert.equal(guideContextFromPath("/zh-Hant"), "home");
    assert.equal(guideContextFromPath("/en/projects/customer"), "project");
    assert.equal(guideContextFromPath("/zh-Hant/projects"), "projects");
    assert.equal(guideContextFromPath("/zh-Hant/articles/taiko/7708"), "article");
    assert.equal(guideContextFromPath("/zh-Hans/articles"), "articles");
    assert.equal(guideContextFromPath("/en/journals/day-one"), "journal");
    assert.equal(guideContextFromPath("/zh-Hant/resume/resume"), "resume");
    assert.equal(guideContextFromPath("/en/about"), "about");
  });

  it("prepends page-specific prompts while keeping up to 4 total", () => {
    assert.deepEqual(
      guidePromptsForPath("/zh-Hant/projects/customer", SAMPLE_PROMPTS),
      ["Project 1", "Project 2", "General 1", "General 2"],
    );
    assert.deepEqual(
      guidePromptsForPath("/zh-Hant/articles/taiko/7708", SAMPLE_PROMPTS),
      ["Article 1", "Article 2", "General 1", "General 2"],
    );
    assert.deepEqual(
      guidePromptsForPath("/zh-Hant", SAMPLE_PROMPTS),
      SAMPLE_PROMPTS.prompts,
    );
  });

  it("resolves same-origin site links for in-app navigation and ignores external or API links", () => {
    const origin = "https://kenchan0522.blog";
    assert.equal(
      resolveInternalGuideHref("/zh-Hant/projects/customer", origin),
      "/zh-Hant/projects/customer",
    );
    assert.equal(
      resolveInternalGuideHref("https://kenchan0522.blog/en/about#skills", origin),
      "/en/about#skills",
    );
    assert.equal(
      resolveInternalGuideHref("https://github.com/kenchan6666/personal-blog", origin),
      null,
    );
    assert.equal(
      resolveInternalGuideHref("/api/public/resumes/resume/pdf", origin),
      null,
    );
    assert.equal(resolveInternalGuideHref("mailto:test@example.com", origin), null);
  });
});
