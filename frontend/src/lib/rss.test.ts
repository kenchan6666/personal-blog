import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRssXml, escapeXml } from "./rss";

describe("RSS 2.0 feed builder", () => {
  it("escapes XML special characters cleanly", () => {
    assert.equal(
      escapeXml(`A & B <tag> "quoted" 'single'`),
      "A &amp; B &lt;tag&gt; &quot;quoted&quot; &apos;single&apos;",
    );
  });

  it("sorts entries newest-first and emits valid RSS channel metadata", () => {
    const xml = buildRssXml({
      title: "Chan Yat Nam",
      link: "https://kenchan0522.blog/zh-Hant",
      feedUrl: "https://kenchan0522.blog/rss.xml",
      description: "Notes & projects",
      language: "zh-Hant",
      items: [
        {
          title: "Older",
          link: "https://kenchan0522.blog/zh-Hant/journals/older",
          guid: "https://kenchan0522.blog/zh-Hant/journals/older",
          description: "First note",
          pubDate: "2026-10-01T00:00:00Z",
        },
        {
          title: "Newer <Article>",
          link: "https://kenchan0522.blog/zh-Hant/articles/taiko/newer",
          guid: "https://kenchan0522.blog/zh-Hant/articles/taiko/newer",
          description: "Second & better",
          pubDate: "2026-12-10T08:00:00Z",
          category: "Taiko",
        },
      ],
    });

    assert.ok(xml.includes("<title>Chan Yat Nam</title>"));
    assert.ok(xml.includes("Notes &amp; projects"));
    assert.ok(xml.includes("Newer &lt;Article&gt;"));
    assert.ok(xml.includes("<category>Taiko</category>"));
    assert.ok(xml.indexOf("Newer &lt;Article&gt;") < xml.indexOf("<title>Older</title>"));
  });
});
