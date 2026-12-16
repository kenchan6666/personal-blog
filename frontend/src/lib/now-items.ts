import type { Localized, OwnerNowItem } from "./api";

function hasAnyLocaleText(field?: Localized | null): boolean {
  if (!field) return false;
  return Boolean(
    (field["zh-Hant"] ?? "").trim() ||
      (field["zh-Hans"] ?? "").trim() ||
      (field.en ?? "").trim(),
  );
}

/** True when a Now status row has non-blank text in label, text, or note. */
export function isNowItemFilled(item: OwnerNowItem): boolean {
  return (
    hasAnyLocaleText(item.label) ||
    hasAnyLocaleText(item.text) ||
    hasAnyLocaleText(item.note)
  );
}

/** Drop completely blank draft rows before persisting to /api/owner/site. */
export function pruneEmptyNowItems(items: OwnerNowItem[]): OwnerNowItem[] {
  return items.filter(isNowItemFilled);
}

/** Return a new array with the item at `index` removed. */
export function removeNowItemAt(
  items: OwnerNowItem[],
  index: number,
): OwnerNowItem[] {
  return items.filter((_, i) => i !== index);
}
