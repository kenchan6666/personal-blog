import { notFound } from "next/navigation";
import { CommentThread } from "@/components/comment-thread";
import { MarkdownBody } from "@/components/markdown-body";
import { PageFrame } from "@/components/page-frame";
import { PostMetaLine } from "@/components/post-archive";
import { ShareActions } from "@/components/share-actions";
import { getDictionary } from "@/i18n/dictionaries";
import { isLocale, type Locale } from "@/i18n/config";
import { fetchPublicJournal, fetchPublicSite } from "@/lib/api";
import { formatPostDate } from "@/lib/post-meta";
import { pageMetadata } from "@/lib/seo";
import { brandForShell } from "@/lib/site-content";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: raw, slug } = await params;
  if (!isLocale(raw)) return {};
  const locale = raw as Locale;
  const journal = await fetchPublicJournal(locale, slug);
  if (!journal) return {};
  return pageMetadata({
    locale,
    title: journal.title,
    description: journal.summary,
    path: `/journals/${journal.slug}`,
    markdown: journal.body,
  });
}

export default async function JournalDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: raw, slug } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw as Locale;
  const dict = getDictionary(locale);
  const [journal, site] = await Promise.all([
    fetchPublicJournal(locale, slug),
    fetchPublicSite(locale).catch(() => null),
  ]);
  if (!journal) notFound();
  const brand = brandForShell(dict, site);

  return (
    <PageFrame
      title={journal.title}
      lead={journal.summary}
      back={{ href: `/${locale}/journals`, label: dict.nav.journals }}
      narrow
    >
      <PostMetaLine
        locale={locale}
        publishedAt={journal.publishedAt}
        readingMinutes={journal.readingMinutes}
        wordCount={journal.wordCount}
        labels={{
          minutes: dict.archive.minutes,
          words: dict.archive.words,
        }}
      />
      <ShareActions
        title={journal.title}
        summary={journal.summary}
        kicker={dict.journals.title}
        meta={formatPostDate(journal.publishedAt, locale)}
        brand={brand}
        slug={journal.slug}
        labels={dict.share}
      />
      <div className="post-body">
        <MarkdownBody source={journal.body} />
      </div>
      <CommentThread kind="journals" slug={journal.slug} dict={dict} />
    </PageFrame>
  );
}
