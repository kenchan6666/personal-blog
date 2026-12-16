"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ProjectTile, type ProjectTileData } from "@/components/project-tile";
import { useCollapseMotion } from "@/lib/use-collapse-motion";

export type ArchiveItem = {
  href: string;
  title: string;
  summary: string;
  meta?: string;
  tags: string[];
  /** When set, the item renders as a project card instead of a plain entry. */
  project?: ProjectTileData;
};

export type ArchiveFilter = {
  id: string;
  label: string;
  color?: string;
  count?: number;
};

type Labels = {
  search: string;
  all: string;
  results: string;
  empty: string;
  noMatch: string;
  filter?: string;
  clearFilters?: string;
  filterGroupLabel?: string;
};

type Props = {
  items: ArchiveItem[];
  /** Label for the external source link on project cards. */
  sourceLabel?: string;
  filters: ArchiveFilter[];
  searchPlaceholder: string;
  labels: Labels;
};

function formatResults(template: string, n: number) {
  return template.replace("{n}", String(n));
}

export function ArchiveIndex({
  items,
  filters,
  searchPlaceholder,
  labels,
  sourceLabel = "",
}: Props) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { ref: drawerRef } = useCollapseMotion<HTMLDivElement>(filtersOpen);

  const visibleFilters = useMemo(
    () =>
      filters.filter((filter) =>
        items.some((item) => item.tags.includes(filter.id)),
      ),
    [filters, items],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (active !== "all" && !item.tags.includes(active)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        (item.meta ?? "").toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [items, query, active]);

  const activeCount = active !== "all" ? 1 : 0;
  const hasAnyFilter = activeCount > 0 || Boolean(query.trim());

  function resetAll() {
    setQuery("");
    setActive("all");
  }

  if (items.length === 0) {
    return (
      <div className="archive-empty glass">
        <p>{labels.empty}</p>
      </div>
    );
  }

  return (
    <div className="archive">
      <div className="archive-toolbar">
        <input
          className="field archive-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={searchPlaceholder}
          type="search"
          aria-label={labels.search}
        />
        {visibleFilters.length > 0 ? (
          <button
            type="button"
            className={`filter-toggle-btn${filtersOpen || activeCount > 0 ? " is-active" : ""}`}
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
            <span>{labels.filter ?? labels.all}</span>
            {activeCount > 0 ? (
              <span className="filter-toggle-badge">{activeCount}</span>
            ) : null}
            <span className="chevron" aria-hidden />
          </button>
        ) : null}
        <p className="archive-count">
          {formatResults(labels.results, filtered.length)}
        </p>
      </div>

      {visibleFilters.length > 0 ? (
        <div
          ref={drawerRef}
          data-motion=""
          className={`disclosure filter-drawer${filtersOpen ? " is-open" : ""}`}
          inert={!filtersOpen}
        >
          <div className="disclosure-inner">
            <div className="filter-drawer-panel">
              <div className="filter-drawer-head">
                <span className="filter-drawer-label">
                  {labels.filterGroupLabel ?? labels.filter ?? labels.all}
                </span>
                {hasAnyFilter && labels.clearFilters ? (
                  <button
                    type="button"
                    className="filter-clear-btn"
                    onClick={resetAll}
                  >
                    {labels.clearFilters}
                  </button>
                ) : null}
              </div>
              <div
                className="archive-filters"
                role="group"
                aria-label={labels.filterGroupLabel ?? labels.all}
              >
                <button
                  type="button"
                  className={`archive-chip${active === "all" ? " is-active" : ""}`}
                  aria-pressed={active === "all"}
                  onClick={() => setActive("all")}
                >
                  {labels.all}
                  <span className="archive-chip-count">{items.length}</span>
                </button>
                {visibleFilters.map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    className={`archive-chip${active === filter.id ? " is-active" : ""}`}
                    aria-pressed={active === filter.id}
                    onClick={() => setActive(filter.id)}
                  >
                    {filter.color ? (
                      <span
                        className="project-chip-dot"
                        style={{ background: filter.color }}
                        aria-hidden
                      />
                    ) : null}
                    <span>{filter.label}</span>
                    {typeof filter.count === "number" ? (
                      <span className="archive-chip-count">{filter.count}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <div className="archive-empty glass">
          <p>{labels.noMatch}</p>
          {hasAnyFilter && labels.clearFilters ? (
            <button
              type="button"
              className="btn-ghost mt-4 text-sm"
              onClick={resetAll}
            >
              {labels.clearFilters}
            </button>
          ) : null}
        </div>
      ) : (
        <ul
          className={
            filtered.some((item) => item.project)
              ? "project-grid project-grid-archive"
              : "entry-grid"
          }
        >
          {filtered.map((item) =>
            item.project ? (
              <li key={item.href}>
                <ProjectTile
                  project={item.project}
                  sourceLabel={sourceLabel}
                  headingLevel="h2"
                />
              </li>
            ) : (
              <li key={item.href}>
                <Link href={item.href} className="glass glass-hover entry-card">
                  {item.meta ? (
                    <p className="entry-card-meta">{item.meta}</p>
                  ) : null}
                  <h2 className="display-font entry-card-title">
                    {item.title}
                  </h2>
                  {item.summary ? (
                    <p className="entry-card-summary">{item.summary}</p>
                  ) : null}
                </Link>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
