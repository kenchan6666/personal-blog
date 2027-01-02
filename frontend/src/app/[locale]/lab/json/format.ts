// Validate the grammar, then only replace whitespace outside strings.
// Re-serializing the parsed object would discard duplicate keys and round large IDs.
export function formatJson(source: string, spaces: 0 | 2 | 4) {
  if (source.length > 250000) throw new RangeError();
  JSON.parse(source);
  const tab = " ".repeat(spaces);
  let depth = 0,
    prev = "",
    out = "";
  const line = () => (spaces ? "\n" + tab.repeat(depth) : "");
  for (const [token] of source.matchAll(
    /"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g,
  )) {
    if (token === "}" || token === "]") {
      depth--;
      if (prev !== "[" && prev !== "{") out += line();
    } else if (prev === "[" || prev === "{" || prev === ",") out += line();
    if (token === "[" || token === "{") depth++;
    if (depth > 120 || out.length > 2000000) throw new RangeError();
    out += token === ":" && spaces ? ": " : token;
    prev = token;
  }
  return out;
}
