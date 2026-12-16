export type RssEntry = {
  title: string;
  link: string;
  guid: string;
  description: string;
  pubDate: string;
  category?: string;
};

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function toRssPubDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(0).toUTCString();
  }
  return parsed.toUTCString();
}

export function buildRssXml(params: {
  title: string;
  link: string;
  feedUrl: string;
  description: string;
  language: string;
  items: RssEntry[];
}): string {
  const sorted = [...params.items].sort((a, b) =>
    b.pubDate.localeCompare(a.pubDate),
  );
  const lastBuild =
    sorted.length > 0 ? toRssPubDate(sorted[0].pubDate) : new Date().toUTCString();

  const itemXml = sorted
    .map((item) => {
      const categoryTag = item.category
        ? `\n      <category>${escapeXml(item.category)}</category>`
        : "";
      return `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <guid isPermaLink="true">${escapeXml(item.guid)}</guid>
      <pubDate>${toRssPubDate(item.pubDate)}</pubDate>
      <description>${escapeXml(item.description)}</description>${categoryTag}
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(params.title)}</title>
    <link>${escapeXml(params.link)}</link>
    <atom:link href="${escapeXml(params.feedUrl)}" rel="self" type="application/rss+xml" />
    <description>${escapeXml(params.description)}</description>
    <language>${escapeXml(params.language)}</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
${itemXml}
  </channel>
</rss>
`;
}
