"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Locale } from "@/i18n/config";
import {
  formatCompactDate,
  formatCount,
  formatPostDate,
  monthLabel,
  parsePostDate,
} from "@/lib/post-meta";
import { useCollapseMotion } from "@/lib/use-collapse-motion";

export type TimelinePost = {
  href: string;
  title: string;
  summary: string;
  publishedAt: string;
  wordCount: number;
  readingMinutes: number;
  project?: { slug: string; title: string };
  categorySlug?: string;
};

type Labels = {
  search: string;
  empty: string;
  noMatch: string;
  minutes: string;
  words: string;
};

export type ArchiveChrome = {
  all: string;
  count: string;
  newest: string;
  oldest: string;
  longest: string;
  related: string;
  category?: string;
  filter?: string;
  clearFilters?: string;
};

export type ArchiveCategory = {
  slug: string;
  title: string;
};

type YearGroup = {
  year: number;
  count: number;
  months: {
    key: string;
    label: string;
    count: number;
    posts: TimelinePost[];
  }[];
};

type SortKey = "newest" | "oldest" | "longest";

function groupPosts(
  posts: TimelinePost[],
  locale: Locale,
  oldestFirst: boolean,
): YearGroup[] {
  const years = new Map<number, Map<string, TimelinePost[]>>();
  for (const post of posts) {
    const date = parsePostDate(post.publishedAt);
    const year = date.getFullYear();
    const month = date.getMonth();
    const key = `${year}-${month}`;
    if (!years.has(year)) years.set(year, new Map());
    const months = years.get(year)!;
    if (!months.has(key)) months.set(key, []);
    months.get(key)!.push(post);
  }
  return [...years.entries()]
    .sort(([a], [b]) => (oldestFirst ? a - b : b - a))
    .map(([year, months]) => {
      const monthGroups = [...months.entries()]
        .sort(([a], [b]) => {
          const left = Number(a.split("-")[1]);
          const right = Number(b.split("-")[1]);
          return oldestFirst ? left - right : right - left;
        })
        .map(([key, monthPosts]) => ({
          key,
          label: monthLabel(monthPosts[0].publishedAt, locale),
          count: monthPosts.length,
          posts: [...monthPosts].sort((a, b) => {
            const delta =
              parsePostDate(a.publishedAt).getTime() -
              parsePostDate(b.publishedAt).getTime();
            return oldestFirst ? delta : -delta;
          }),
        }));
      return {
        year,
        count: monthGroups.reduce((sum, item) => sum + item.count, 0),
        months: monthGroups,
      };
    });
}

type Props = {
  locale: Locale;
  posts: TimelinePost[];
  searchPlaceholder: string;
  labels: Labels;
  chrome?: ArchiveChrome;
  categoryOptions?: ArchiveCategory[];
};

export function PostArchive({
  locale,
  posts,
  searchPlaceholder,
  labels,
  chrome,
  categoryOptions,
}: Props) {
  const [query, setQuery] = useState("");
  const [year, setYear] = useState("all");
  const [project, setProject] = useState("all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<SortKey>("newest");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { ref: drawerRef } = useCollapseMotion<HTMLDivElement>(filtersOpen);

  const years = useMemo(() => {
    const counts = new Map<number, number>();
    for (const post of posts) {
      const value = parsePostDate(post.publishedAt).getFullYear();
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => b - a);
  }, [posts]);

  const categories = useMemo(() => {
    if (categoryOptions && categoryOptions.length > 0) {
      // Categories with no published posts are noise in the filter row.
      return categoryOptions
        .map((item) => ({
          ...item,
          count: posts.filter((post) => post.categorySlug === item.slug).length,
        }))
        .filter((item) => item.count > 0);
    }
    const seen = new Map<string, { slug: string; title: string; count: number }>();
    for (const post of posts) {
      if (!post.categorySlug) continue;
      const current = seen.get(post.categorySlug);
      if (current) current.count += 1;
      else
        seen.set(post.categorySlug, {
          slug: post.categorySlug,
          title: post.categorySlug,
          count: 1,
        });
    }
    return [...seen.values()];
  }, [posts, categoryOptions]);

  const projects = useMemo(() => {
    const seen = new Map<string, { slug: string; title: string; count: number }>();
    for (const post of posts) {
      if (!post.project) continue;
      const current = seen.get(post.project.slug);
      if (current) current.count += 1;
      else seen.set(post.project.slug, { ...post.project, count: 1 });
    }
    return [...seen.values()].sort((a, b) => a.title.localeCompare(b.title, locale));
  }, [posts, locale]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((post) => {
      if (year !== "all" && String(parsePostDate(post.publishedAt).getFullYear()) !== year) {
        return false;
      }
      if (project !== "all" && post.project?.slug !== project) return false;
      if (category !== "all" && post.categorySlug !== category) return false;
      if (!q) return true;
      return (
        post.title.toLowerCase().includes(q) ||
        post.summary.toLowerCase().includes(q) ||
        (post.project?.title.toLowerCase().includes(q) ?? false)
      );
    });
  }, [posts, query, year, project, category]);

  const ranked = useMemo(() => {
    const next = [...filtered];
    if (sort === "longest") {
      next.sort((a, b) => b.wordCount - a.wordCount || b.readingMinutes - a.readingMinutes);
    }
    return next;
  }, [filtered, sort]);

  const groups = useMemo(
    () => groupPosts(ranked, locale, sort === "oldest"),
    [ranked, locale, sort],
  );

  const totalWords = posts.reduce((sum, post) => sum + post.wordCount, 0);
  const activeFilterCount =
    (category !== "all" ? 1 : 0) +
    (year !== "all" ? 1 : 0) +
    (project !== "all" ? 1 : 0);
  const hasFilterGroups =
    categories.length > 0 || years.length > 1 || projects.length > 0;
  const browsing = Boolean(
    query.trim() || activeFilterCount > 0 || sort !== "newest",
  );

  function resetAll() {
    setQuery("");
    setYear("all");
    setProject("all");
    setCategory("all");
    setSort("newest");
  }

  if (posts.length === 0) {
    return <p className="post-archive-empty">{labels.empty}</p>;
  }

  return (
    <div className="post-archive">
      {chrome ? (
        <div className="post-archive-chrome">
          <p className="post-archive-stats">
            {formatCount(chrome.count, browsing ? filtered.length : posts.length)}
            {" · "}
            {formatCount(labels.words, browsing ? ranked.reduce((sum, post) => sum + post.wordCount, 0) : totalWords)}
          </p>
          <div className="post-archive-toolbar">
            <input
              className="field field-tight post-archive-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              type="search"
              aria-label={labels.search}
            />
            {hasFilterGroups ? (
              <button
                type="button"
                className={`filter-toggle-btn${filtersOpen || activeFilterCount > 0 ? " is-active" : ""}`}
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((v) => !v)}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                  <path
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    d="M2 4h12M4.5 8h7M6.5 12h3"
                  />
                </svg>
                <span>{chrome.filter ?? chrome.all}</span>
                {activeFilterCount > 0 ? (
                  <span className="filter-toggle-badge">{activeFilterCount}</span>
                ) : null}
                <span className="chevron" aria-hidden />
              </button>
            ) : null}
            <div className="segment" role="group" aria-label={chrome.newest}>
              {(
                [
                  ["newest", chrome.newest],
                  ["oldest", chrome.oldest],
                  ["longest", chrome.longest],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={sort === key ? "segment-active" : undefined}
                  aria-pressed={sort === key}
                  onClick={() => setSort(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {hasFilterGroups ? (
            <div
              ref={drawerRef}
              data-motion=""
              className={`disclosure filter-drawer${filtersOpen ? " is-open" : ""}`}
              inert={!filtersOpen}
            >
              <div className="disclosure-inner">
                <div className="filter-drawer-panel post-archive-filters">
                  {activeFilterCount > 0 || query.trim() ? (
                    <div className="filter-drawer-head">
                      <span className="filter-drawer-label">
                        {chrome.filter ?? chrome.all}
                      </span>
                      {chrome.clearFilters ? (
                        <button
                          type="button"
                          className="filter-clear-btn"
                          onClick={resetAll}
                        >
                          {chrome.clearFilters}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {categories.length > 0 ? (
                    <div
                      className="post-archive-chips"
                      role="group"
                      aria-label={chrome.category ?? chrome.all}
                    >
                      <button
                        type="button"
                        className={`post-archive-chip${category === "all" ? " is-active" : ""}`}
                        aria-pressed={category === "all"}
                        onClick={() => setCategory("all")}
                      >
                        {chrome.category ?? chrome.all}
                        <span>{posts.length}</span>
                      </button>
                      {categories.map((item) => (
                        <button
                          key={item.slug}
                          type="button"
                          className={`post-archive-chip${category === item.slug ? " is-active" : ""}`}
                          aria-pressed={category === item.slug}
                          onClick={() => setCategory(item.slug)}
                        >
                          {item.title}
                          <span>{item.count}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {years.length > 1 ? (
                    <div className="post-archive-chips" role="group" aria-label={chrome.all}>
                      <button
                        type="button"
                        className={`post-archive-chip${year === "all" ? " is-active" : ""}`}
                        aria-pressed={year === "all"}
                        onClick={() => setYear("all")}
                      >
                        {chrome.all}
                        <span>{posts.length}</span>
                      </button>
                      {years.map(([value, count]) => (
                        <button
                          key={value}
                          type="button"
                          className={`post-archive-chip${year === String(value) ? " is-active" : ""}`}
                          aria-pressed={year === String(value)}
                          onClick={() => setYear(String(value))}
                        >
                          {value}
                          <span>{count}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {projects.length > 0 ? (
                    <div className="post-archive-chips" role="group" aria-label={chrome.related}>
                      <button
                        type="button"
                        className={`post-archive-chip${project === "all" ? " is-active" : ""}`}
                        aria-pressed={project === "all"}
                        onClick={() => setProject("all")}
                      >
                        {chrome.related}
                      </button>
                      {projects.map((item) => (
                        <button
                          key={item.slug}
                          type="button"
                          className={`post-archive-chip${project === item.slug ? " is-active" : ""}`}
                          aria-pressed={project === item.slug}
                          onClick={() => setProject(item.slug)}
                        >
                          {item.title}
                          <span>{item.count}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="post-archive-search-wrap">
          <input
            className="field field-tight post-archive-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            type="search"
            aria-label={labels.search}
          />
        </div>
      )}
      {ranked.length === 0 ? (
        <div className="post-archive-empty">
          <p>{labels.noMatch}</p>
          {browsing && chrome?.clearFilters ? (
            <button
              type="button"
              className="btn-ghost mt-3 text-sm"
              onClick={resetAll}
            >
              {chrome.clearFilters}
            </button>
          ) : null}
        </div>
      ) : sort === "longest" ? (
        <ul className="post-list">
          {ranked.map((post) => (
            <PostRow key={post.href} post={post} labels={labels} headingLevel="h2" />
          ))}
        </ul>
      ) : (
        groups.map((group) => (
          <section key={group.year} className="post-year">
            <h2 className="post-year-title">
              {group.year}
              <span>{group.count}</span>
            </h2>
            {group.months.map((month) => (
              <section key={month.key} className="post-month">
                <h3 className="post-month-title">
                  {month.label}
                  <span>{month.count}</span>
                </h3>
                <ul className="post-list">
                  {month.posts.map((post) => (
                    <PostRow key={post.href} post={post} labels={labels} headingLevel="h4" />
                  ))}
                </ul>
              </section>
            ))}
          </section>
        ))
      )}
    </div>
  );
}

function PostRow({
  post,
  labels,
  headingLevel = "h4",
}: {
  post: TimelinePost;
  labels: Labels;
  headingLevel?: "h2" | "h4";
}) {
  const Heading = headingLevel;
  return (
    <li>
      <Link href={post.href} className="post-item">
        <time className="post-item-date" dateTime={post.publishedAt}>
          {formatCompactDate(post.publishedAt)}
        </time>
        <div className="post-item-copy">
          <Heading className="post-item-title display-font">{post.title}</Heading>
          <p className="post-item-meta">
            {formatCount(labels.minutes, post.readingMinutes)}
            {" · "}
            {formatCount(labels.words, post.wordCount)}
            {post.project ? ` · ${post.project.title}` : ""}
          </p>
          {post.summary ? <p className="post-item-summary">{post.summary}</p> : null}
        </div>
      </Link>
    </li>
  );
}

export function PostMetaLine({
  locale,
  publishedAt,
  readingMinutes,
  wordCount,
  labels,
}: {
  locale: Locale;
  publishedAt: string;
  readingMinutes: number;
  wordCount: number;
  labels: { minutes: string; words: string };
}) {
  return (
    <p className="post-item-meta">
      {formatPostDate(publishedAt, locale)}
      {" · "}
      {formatCount(labels.minutes, readingMinutes)}
      {" · "}
      {formatCount(labels.words, wordCount)}
    </p>
  );
}
