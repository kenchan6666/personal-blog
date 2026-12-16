import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseStructuredLines } from "./profile-lines";

describe("parseStructuredLines", () => {
  it("parses multi-line Chinese and English label:value rows", () => {
    const input = [
      "開發技術： Python, Java, FastAPI",
      "數據相關： LangChain, RAG",
      "Safety: Kali Linux, Wireshark",
    ].join("\n");

    assert.deepEqual(parseStructuredLines(input), [
      { label: "開發技術", value: "Python, Java, FastAPI" },
      { label: "數據相關", value: "LangChain, RAG" },
      { label: "Safety", value: "Kali Linux, Wireshark" },
    ]);
  });

  it("returns null for plain prose or single-line text", () => {
    assert.equal(parseStructuredLines("曾於 Virpluz 擔任全棧。"), null);
    assert.equal(parseStructuredLines("開發技術：Python"), null);
    assert.equal(
      parseStructuredLines("第一段介紹\n第二段沒有冒號"),
      null,
    );
  });

  it("returns null if any line has an overly long label or URL colon", () => {
    assert.equal(
      parseStructuredLines("https://example.com\nhttps://github.com"),
      null,
    );
  });
});
