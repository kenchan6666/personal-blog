import type { ProjectTileData } from "@/components/project-tile";

export type ProjectLanguageFilter = {
  id: string;
  label: string;
  color: string;
  count: number;
};

/**
 * Derive language/tech-stack filter options from real project language shares.
 * Only counts languages with >= 2% share on a project, ordered by project count
 * then aggregate share so the most representative stack leads.
 */
export function extractProjectLanguageFilters(
  tiles: ProjectTileData[],
): ProjectLanguageFilter[] {
  const stats = new Map<
    string,
    { label: string; color: string; count: number; totalShare: number }
  >();

  for (const tile of tiles) {
    const seenOnTile = new Set<string>();
    for (const lang of tile.languages) {
      if (lang.share < 0.02) continue;
      const key = lang.name.toLowerCase();
      if (seenOnTile.has(key)) continue;
      seenOnTile.add(key);
      const current = stats.get(key);
      if (current) {
        current.count += 1;
        current.totalShare += lang.share;
      } else {
        stats.set(key, {
          label: lang.name,
          color: lang.color,
          count: 1,
          totalShare: lang.share,
        });
      }
    }
  }

  return [...stats.entries()]
    .sort(
      (a, b) =>
        b[1].count - a[1].count ||
        b[1].totalShare - a[1].totalShare ||
        a[1].label.localeCompare(b[1].label),
    )
    .map(([key, info]) => ({
      id: `lang:${key}`,
      label: info.label,
      color: info.color,
      count: info.count,
    }));
}

/** Language tag IDs (>= 2% share) matching `extractProjectLanguageFilters`. */
export function projectLanguageTags(tile: ProjectTileData): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const lang of tile.languages) {
    if (lang.share < 0.02) continue;
    const key = `lang:${lang.name.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(key);
    }
  }
  return tags;
}
