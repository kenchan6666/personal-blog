import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ProjectTileData } from "@/components/project-tile";
import {
  extractProjectLanguageFilters,
  projectLanguageTags,
} from "./project-filters";

const makeTile = (
  title: string,
  languages: ProjectTileData["languages"],
): ProjectTileData => ({
  href: `/zh-Hant/projects/${title}`,
  title,
  summary: "",
  languages,
});

describe("project language filters", () => {
  it("extracts languages >= 2% ordered by project count then aggregate share", () => {
    const tiles = [
      makeTile("a", [
        { name: "Python", share: 0.8, color: "#3572A5" },
        { name: "TypeScript", share: 0.19, color: "#3178c6" },
        { name: "Shell", share: 0.01, color: "#89e051" },
      ]),
      makeTile("b", [
        { name: "TypeScript", share: 0.7, color: "#3178c6" },
        { name: "CSS", share: 0.3, color: "#563d7c" },
      ]),
    ];

    const filters = extractProjectLanguageFilters(tiles);
    assert.deepEqual(
      filters.map((f) => [f.id, f.label, f.count]),
      [
        ["lang:typescript", "TypeScript", 2],
        ["lang:python", "Python", 1],
        ["lang:css", "CSS", 1],
      ],
    );
  });

  it("produces matching per-tile language tags", () => {
    const tile = makeTile("a", [
      { name: "Python", share: 0.8, color: "#3572A5" },
      { name: "Shell", share: 0.005, color: "#89e051" },
    ]);
    assert.deepEqual(projectLanguageTags(tile), ["lang:python"]);
  });
});
