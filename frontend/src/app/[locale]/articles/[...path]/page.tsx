import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArticleToc } from "@/components/article-toc";
import { CommentThread } from "@/components/comment-thread";
import { MarkdownBody } from "@/components/markdown-body";
import { ReadingProgress } from "@/components/reading-progress";
import { ShareActions } from "@/components/share-actions";
import { getDictionary } from "@/i18n/dictionaries";
import { isLocale, type Locale } from "@/i18n/config";
import {
  articleHref,
  fetchMediaMeta,
  fetchPublicArticle,
  fetchPublicSite,
  type PublicArticle,
} from "@/lib/api";
import { markdownImages } from "@/lib/markdown-images";
import { extractMarkdownHeadings } from "@/lib/headings";
import { formatCount, formatPostDate } from "@/lib/post-meta";
import { pageMetadata, pathWithoutLocale } from "@/lib/seo";
import { brandForShell } from "@/lib/site-content";

export const dynamic = "force-dynamic";

async function loadArticle(locale: Locale, path: string[]) {
  if (path.length === 1) return fetchPublicArticle(locale, path[0]);
  if (path.length === 2) return fetchPublicArticle(locale, path[1]);
  return null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; path: string[] }>;
}) {
  const { locale: raw, path } = await params;
  if (!isLocale(raw)) return {};
  const locale = raw as Locale;
  const article = await loadArticle(locale, path);
  if (!article) return {};
  return pageMetadata({
    locale,
    title: article.title,
    description: article.summary,
    path: pathWithoutLocale(locale, articleHref(locale, article)),
    markdown: article.body,
  });
}

export default async function ArticlePathPage({
  params,
}: {
  params: Promise<{ locale: string; path: string[] }>;
}) {
  const { locale: raw, path } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw as Locale;

  if (path.length === 1) {
    const article = await fetchPublicArticle(locale, path[0]);
    if (!article) notFound();
    if (article.categorySlug) {
      redirect(articleHref(locale, article));
    }
    return await renderArticle(locale, article);
  }

  if (path.length !== 2) notFound();

  const [category, slug] = path;
  const article = await fetchPublicArticle(locale, slug);
  if (!article) notFound();

  const canonical = article.categorySlug || "";
  if (category !== canonical) {
    redirect(articleHref(locale, article));
  }

  return await renderArticle(locale, article);
}

async function renderArticle(locale: Locale, article: PublicArticle) {
  const dict = getDictionary(locale);
  const [imageMeta, site] = await Promise.all([
    fetchMediaMeta(markdownImages(article.body).map((image) => image.src)),
    fetchPublicSite(locale).catch(() => null),
  ]);
  const brand = brandForShell(dict, site);
  const figureAlt = (n: number) =>
    dict.figureAlt.replace("{title}", article.title).replace("{n}", String(n));
  const headings = extractMarkdownHeadings(article.body);
  const showToc = headings.length >= 2;
  const showCategory = Boolean(article.categoryTitle);

  return (
    <article className="article-page">
      <ReadingProgress />
      <div className={`article-page-inner${showToc ? " has-toc" : ""}`}>
        <Link href={`/${locale}/articles`} className="page-back">
          ← {dict.nav.articles}
        </Link>
        <header className="article-header">
          <p className="article-kicker">
            {dict.articles.title}
            {showCategory ? (
              <span className="article-tag">{article.categoryTitle}</span>
            ) : null}
          </p>
          <h1 className="article-title display-font">{article.title}</h1>
          {article.summary ? (
            <p className="article-lede">{article.summary}</p>
          ) : null}
          <p className="article-meta">
            <time dateTime={article.publishedAt}>
              {formatPostDate(article.publishedAt, locale)}
            </time>
            <span aria-hidden>·</span>
            <span>
              {formatCount(dict.archive.minutes, article.readingMinutes)}
            </span>
            <span aria-hidden>·</span>
            <span>{formatCount(dict.archive.words, article.wordCount)}</span>
          </p>
          <ShareActions
            title={article.title}
            summary={article.summary}
            kicker={article.categoryTitle || dict.articles.title}
            meta={formatPostDate(article.publishedAt, locale)}
            brand={brand}
            slug={article.slug}
            labels={dict.share}
          />
          {article.relatedProject ? (
            <Link
              href={`/${locale}/projects/${article.relatedProject.slug}`}
              className="article-related"
            >
              {dict.articles.relatedProject}
              {" · "}
              {article.relatedProject.title}
            </Link>
          ) : null}
        </header>
        <div className="article-layout">
          <div className="article-body">
            <MarkdownBody
              source={article.body}
              imageMeta={imageMeta}
              fallbackAlt={figureAlt}
              eagerFirstImage
            />
          </div>
          {showToc ? (
            <ArticleToc headings={headings} label={dict.articles.contents} />
          ) : null}
        </div>
        <CommentThread kind="articles" slug={article.slug} dict={dict} />
      </div>
    </article>
  );
}
