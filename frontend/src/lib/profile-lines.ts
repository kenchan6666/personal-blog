export type StructuredLine = {
  label: string;
  value: string;
};

const LINE_RE = /^([^：:\n]{1,18})[：:]\s*(.+)$/;

/**
 * Parse multi-line "Label: Value" blocks (such as categorized skills in CMS)
 * into structured rows. Returns null unless at least two non-empty lines match
 * cleanly (and never treats URLs like https:// as labels).
 */
export function parseStructuredLines(text: string): StructuredLine[] | null {
  const rawLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (rawLines.length < 2) return null;

  const parsed: StructuredLine[] = [];
  for (const line of rawLines) {
    const match = LINE_RE.exec(line);
    if (!match) return null;
    const label = match[1].trim();
    const value = match[2].trim();
    if (!label || !value || value.startsWith("//")) return null;
    parsed.push({ label, value });
  }

  return parsed;
}
