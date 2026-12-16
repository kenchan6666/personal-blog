import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import {
  articleHref,
  fetchPublicArticles,
  fetchPublicJournals,
  fetchPublicSite,
} from "@/lib/api";
import { buildRssXml, type RssEntry } from "@/lib/rss";
import { siteOrigin } from "@/lib/seo";
import { brandForShell } from "@/lib/site-content";

export const dynamic = "force-dynamic";

async function safeList<T>(load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load();
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawLocale = searchParams.get("locale") ?? defaultLocale;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : defaultLocale;
  const dict = getDictionary(locale);
  const origin = siteOrigin();

  const [site, articles, journals] = await Promise.all([
    fetchPublicSite(locale).catch(() => null),
    safeList(() => fetchPublicArticles(locale)),
    safeList(() => fetchPublicJournals(locale)),
  ]);

  const brand = brandForShell(dict, site);
  const description =
    site?.hero.support?.trim() ||
    site?.profile.bio?.trim() ||
    dict.seoFallback;

  const items: RssEntry[] = [
    ...articles.map((article) => {
      const link = `${origin}${articleHref(locale, article)}`;
      return {
        title: article.title,
        link,
        guid: link,
        description: article.summary || article.title,
        pubDate: article.publishedAt,
        category: article.categoryTitle || dict.articles.title,
      };
    }),
    ...journals.map((journal) => {
      const link = `${origin}/${locale}/journals/${journal.slug}`;
      return {
        title: journal.title,
        link,
        guid: link,
        description: journal.summary || journal.title,
        pubDate: journal.publishedAt,
        category: dict.journals.title,
      };
    }),
  ];

  const feedUrl =
    locale === defaultLocale
      ? `${origin}/rss.xml`
      : `${origin}/rss.xml?locale=${locale}`;

  const xml = buildRssXml({
    title: brand,
    link: `${origin}/${locale}`,
    feedUrl,
    description,
    language: locale,
    items,
  });

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=600",
    },
  });
}
