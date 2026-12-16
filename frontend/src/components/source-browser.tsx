"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useCollapseMotion } from "@/lib/use-collapse-motion";
import type { Dictionary } from "@/i18n/dictionaries";
import type { SourceRepo } from "@/lib/api";
import {
  fetchPublicSource,
  fetchPublicSourceBlob,
  fetchPublicSourceTree,
  type PublicSourceOverview,
  type SourceTreeEntry,
} from "@/lib/api";
import { githubBlobUrl, parentPath } from "@/lib/repo-path";
import { isMarkdownPath, sourceLanguage } from "@/lib/source-lang";
import { GithubMarkdown } from "./github-markdown";
import { SoftLoader } from "./page-loading";
import { SourceCode } from "./source-code";

type Props = {
  slug: string;
  dict: Dictionary;
  sourceRepo: SourceRepo;
  initial?: PublicSourceOverview | null;
};

const EXPAND_CLOSE_MS = 200;

function FileIcon({ dir }: { dir: boolean }) {
  return dir ? (
    <svg viewBox="0 0 16 16" className="gh-icon is-dir" aria-hidden>
      <path
        fill="currentColor"
        d="M1.75 2.5A.75.75 0 0 1 2.5 1.75h4.19c.2 0 .39.08.53.22L8.72 3.5h4.78a.75.75 0 0 1 .75.75v8.5a.75.75 0 0 1-.75.75H2.5a.75.75 0 0 1-.75-.75Z"
      />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" className="gh-icon" aria-hidden>
      <path
        fill="currentColor"
        d="M2 1.75C2 .784 2.784 0 3.75 0h6.586c.199 0 .39.079.53.22l2.914 2.914c.141.14.22.331.22.53v10.586A1.75 1.75 0 0 1 12.25 16h-8.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25V6H9.75A1.75 1.75 0 0 1 8 4.25V1.5Zm6.906 1.442L10.5 1.646V4.25c0 .138.112.25.25.25h2.604Z"
      />
    </svg>
  );
}

function ExpandIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9.75 2.25h4v4M13.75 2.25l-4.5 4.5M6.25 13.75h-4v-4M2.25 13.75l4.5-4.5"
      />
    </svg>
  );
}

function CollapseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13.75 6.25h-4v-4M9.75 6.25l4-4M2.25 9.75h4v4M6.25 9.75l-4 4"
      />
    </svg>
  );
}

export function SourceBrowser({ slug, dict, sourceRepo, initial }: Props) {
  const labels = dict.projects;
  const [overview, setOverview] = useState<PublicSourceOverview | null>(
    initial ?? null,
  );
  const [ref, setRef] = useState(initial?.ref ?? "");
  const [tree, setTree] = useState<SourceTreeEntry[]>(initial?.tree ?? []);
  const [dir, setDir] = useState("");
  const [blob, setBlob] = useState<{ path: string; content: string } | null>(
    null,
  );
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  // README leads when present; if a repo has no README, open the file tree right away.
  const [filesOpen, setFilesOpen] = useState(
    () => !Boolean(initial?.readme?.content),
  );
  const [readmeOpen, setReadmeOpen] = useState(false);
  const [readmeOverflows, setReadmeOverflows] = useState(() =>
    Boolean(initial?.readme?.content && initial.readme.content.length > 1800),
  );
  const [expanded, setExpanded] = useState(false);
  const [expandedMounted, setExpandedMounted] = useState(false);
  const [expandedEntered, setExpandedEntered] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const skipInitialFetch = useRef(Boolean(initial));
  const readmeRef = useRef<HTMLDivElement>(null);
  const readmeCollapsedHeight = useRef(0);
  const expandBtnRef = useRef<HTMLButtonElement>(null);
  const dialogPanelRef = useRef<HTMLDivElement>(null);
  const { ref: filesRef } = useCollapseMotion<HTMLDivElement>(filesOpen);

  const hasReadme = Boolean(overview?.readme.content);

  // Measure actual rendered README height against the collapsed cap (min(70vh, 44rem))
  // so short/medium READMEs never get faded or clipped without a toggle.
  useEffect(() => {
    const el = readmeRef.current;
    if (!el || !hasReadme) return;

    const measure = () => {
      const cap = Math.min(window.innerHeight * 0.7, 704);
      const overflows = el.scrollHeight > cap + 12;
      setReadmeOverflows((prev) => (prev === overflows ? prev : overflows));
    };

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure, { passive: true });
    const frame = window.requestAnimationFrame(measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.cancelAnimationFrame(frame);
    };
  }, [hasReadme, overview?.readme.content, overview?.ref, blob, dir]);

  // Mount/animate the full-viewport expanded viewer dialog.
  useEffect(() => {
    if (expanded) {
      const frame = window.requestAnimationFrame(() => {
        setExpandedMounted(true);
        window.requestAnimationFrame(() => setExpandedEntered(true));
      });
      return () => window.cancelAnimationFrame(frame);
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hideFrame = window.requestAnimationFrame(() =>
      setExpandedEntered(false),
    );
    const timer = window.setTimeout(
      () => setExpandedMounted(false),
      reduce ? 0 : EXPAND_CLOSE_MS,
    );
    return () => {
      window.cancelAnimationFrame(hideFrame);
      window.clearTimeout(timer);
    };
  }, [expanded]);

  // Lock page scroll and handle Escape while expanded viewer is open.
  useEffect(() => {
    if (!expandedMounted) return;
    const restoreFocusTo = expandBtnRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.requestAnimationFrame(() => {
      dialogPanelRef.current?.focus();
    });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setExpanded(false);
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      restoreFocusTo?.focus?.();
    };
  }, [expandedMounted]);

  // README expands/collapses by animating its real height (measured, then
  // released), instead of jumping between a clipped and a full box.
  function toggleReadme() {
    const el = readmeRef.current;
    const next = !readmeOpen;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!el || reduce) {
      setReadmeOpen(next);
      return;
    }
    const from = el.getBoundingClientRect().height;
    if (next) readmeCollapsedHeight.current = from;
    const to = next
      ? el.scrollHeight
      : readmeCollapsedHeight.current || Math.min(window.innerHeight * 0.7, 704);
    const boxTop = el.parentElement?.getBoundingClientRect().top ?? 0;
    el.getAnimations().forEach((a) => a.cancel());
    el.style.overflow = "hidden";
    setReadmeOpen(next);
    const anim = el.animate(
      [{ maxHeight: `${from}px` }, { maxHeight: `${to}px` }],
      {
        duration: next ? 320 : 260,
        easing: "cubic-bezier(0.32, 0.72, 0, 1)",
      },
    );
    const release = () => {
      el.style.overflow = "";
    };
    anim.onfinish = release;
    anim.oncancel = release;
    // Collapsing from far down the README: bring its top back into view.
    if (!next && boxTop < 0) {
      window.scrollBy({ top: boxTop - 80, behavior: "smooth" });
    }
  }

  useEffect(() => {
    if (skipInitialFetch.current) {
      skipInitialFetch.current = false;
      return;
    }
    let cancelled = false;
    setBusy(true);
    void fetchPublicSource(slug, ref || undefined).then((data) => {
      if (cancelled) return;
      setBusy(false);
      if (!data) {
        setLoadError(true);
        return;
      }
      setLoadError(false);
      setOverview(data);
      setTree(data.tree);
      setDir("");
      setBlob(null);
      setReadmeOpen(false);
      setFilesOpen(!Boolean(data.readme.content));
      if (!ref) setRef(data.ref);
    });
    return () => {
      cancelled = true;
    };
  }, [slug, ref]);

  async function openDir(path: string, options?: { keepBlob?: boolean }) {
    if (!overview) return;
    setBusy(true);
    try {
      const next = await fetchPublicSourceTree(slug, overview.ref, path);
      setDir(path);
      setTree(next);
      if (!options?.keepBlob) {
        setBlob(null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function openFile(path: string) {
    if (!overview) return false;
    setBusy(true);
    try {
      const file = await fetchPublicSourceBlob(slug, overview.ref, path);
      if (!file) return false;
      const parent = parentPath(path);
      if (parent !== dir) {
        setTree(await fetchPublicSourceTree(slug, overview.ref, parent));
        setDir(parent);
      }
      setBlob(file);
      setMobileSidebarOpen(false);
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function openEntry(
    entry: SourceTreeEntry,
    options?: { keepBlob?: boolean },
  ) {
    if (entry.type === "dir") {
      await openDir(entry.path, options);
      return;
    }
    await openFile(entry.path);
  }

  async function openRepoPath(path: string) {
    const name = path.split("/").pop() || "";
    if (name.includes(".") && (await openFile(path))) return;
    await openDir(path);
  }

  // Stable handler so the memoised README doesn't re-render on every toggle.
  const openRepoPathRef = useRef(openRepoPath);
  useLayoutEffect(() => {
    openRepoPathRef.current = openRepoPath;
  });
  const onRepoPath = useCallback((path: string) => {
    void openRepoPathRef.current(path);
  }, []);

  if (!overview) {
    return (
      <section className="gh-repo">
        <div className="source-loading">
          <SoftLoader label={labels.sourceLoading} />
          <p className="text-sm text-[var(--text-muted)]">
            {loadError ? labels.sourceUnavailable : labels.sourceLoading}
          </p>
        </div>
      </section>
    );
  }

  const crumbs = dir.split("/").filter(Boolean);
  // Dotfiles (.DS_Store, .gitignore, .env.example…) are noise for visitors.
  const visibleTree = tree.filter((entry) => !entry.name.startsWith("."));
  const atRoot = !blob && !dir;
  const language = blob ? sourceLanguage(blob.path) : { hljs: "", label: "" };
  const githubFile = blob
    ? githubBlobUrl(sourceRepo.fullName, overview.ref, blob.path)
    : sourceRepo.htmlUrl;

  const languageTotal = Object.values(overview.languages ?? {}).reduce(
    (sum, bytes) => sum + bytes,
    0,
  );
  const languageStats = Object.entries(overview.languages ?? {})
    .sort((left, right) => right[1] - left[1])
    .slice(0, 4)
    .map(([name, bytes]) => ({
      name,
      percent: languageTotal
        ? Math.max(1, Math.round((bytes / languageTotal) * 100))
        : 0,
    }));

  function kindLabel(entry: SourceTreeEntry) {
    if (entry.type === "dir") return labels.dir;
    return sourceLanguage(entry.name).label || labels.file;
  }

  const showReadmeToggle = hasReadme && (readmeOverflows || readmeOpen);
  const readmeClipped = hasReadme && readmeOverflows && !readmeOpen;

  const renderFilesTable = (options?: { compact?: boolean; keepBlob?: boolean }) => (
    <div
      className={`gh-files${options?.compact ? " is-compact" : ""}`}
      tabIndex={0}
      role="region"
      aria-label={labels.files}
    >
      <table>
        {!options?.compact ? (
          <thead>
            <tr>
              <th>{labels.fileName}</th>
              <th className="gh-kind-col">{labels.fileKind}</th>
            </tr>
          </thead>
        ) : null}
        <tbody key={dir || "/"} className="gh-rows">
          {options?.compact && hasReadme && !dir ? (
            <tr>
              <td>
                <button
                  type="button"
                  className={`gh-file${!blob ? " is-active" : ""}`}
                  onClick={() => {
                    setBlob(null);
                    setMobileSidebarOpen(false);
                  }}
                >
                  <FileIcon dir={false} />
                  <span>{overview.readme.path || labels.readme}</span>
                </button>
              </td>
            </tr>
          ) : null}
          {dir ? (
            <tr>
              <td colSpan={options?.compact ? 1 : 2}>
                <button
                  type="button"
                  className="gh-file"
                  onClick={() =>
                    void openDir(parentPath(dir), {
                      keepBlob: options?.keepBlob,
                    })
                  }
                >
                  <span className="gh-muted">..</span>
                </button>
              </td>
            </tr>
          ) : null}
          {visibleTree
            .filter(
              (entry) =>
                !(
                  options?.compact &&
                  hasReadme &&
                  !dir &&
                  overview.readme.path &&
                  entry.path === overview.readme.path
                ),
            )
            .map((entry) => {
              const isActive = Boolean(blob && blob.path === entry.path);
              return (
                <tr key={entry.path}>
                  <td>
                    <button
                      type="button"
                      className={`gh-file${isActive ? " is-active" : ""}`}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() =>
                        void openEntry(entry, { keepBlob: options?.keepBlob })
                      }
                    >
                      <FileIcon dir={entry.type === "dir"} />
                      <span className="gh-file-name">{entry.name}</span>
                    </button>
                  </td>
                  {!options?.compact ? (
                    <td className="gh-kind-col">{kindLabel(entry)}</td>
                  ) : null}
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );

  const renderBlobView = (inExpanded: boolean) => {
    if (!blob) return null;
    return (
      <div className={`gh-box${inExpanded ? " gh-box-flush" : ""}`}>
        <div className="gh-box-bar">
          <span className="font-mono text-sm gh-box-path">{blob.path}</span>
          <div className="gh-box-actions">
            {language.label ? (
              <span className="gh-lang">{language.label}</span>
            ) : null}
            <a
              className="text-sm text-[var(--accent-link)]"
              href={githubFile}
              rel="noreferrer"
              target="_blank"
            >
              GitHub
            </a>
            {!inExpanded || hasReadme ? (
              <button
                type="button"
                className="text-sm text-[var(--accent-link)]"
                onClick={() => setBlob(null)}
              >
                {inExpanded && hasReadme ? labels.readme : labels.backToFiles}
              </button>
            ) : null}
          </div>
        </div>
        {isMarkdownPath(blob.path) ? (
          <div className="gh-box-body">
            <GithubMarkdown
              source={blob.content}
              repoFullName={sourceRepo.fullName}
              refName={overview.ref}
              baseDir={parentPath(blob.path)}
              onRepoPath={onRepoPath}
            />
          </div>
        ) : (
          <SourceCode path={blob.path} text={blob.content} />
        )}
      </div>
    );
  };

  const renderToolbar = (inExpanded: boolean) => (
    <div className="gh-toolbar">
      <label className="gh-branch">
        {labels.branch}
        <select
          className="field field-tight field-inline font-mono text-sm"
          value={overview.ref}
          onChange={(e) => setRef(e.target.value)}
        >
          {overview.branches.map((branch) => (
            <option key={branch} value={branch}>
              {branch}
            </option>
          ))}
        </select>
      </label>
      {inExpanded ? (
        <button
          type="button"
          className={`btn-ghost text-sm gh-mobile-files-btn${mobileSidebarOpen ? " is-active" : ""}`}
          aria-expanded={mobileSidebarOpen}
          onClick={() => setMobileSidebarOpen((v) => !v)}
        >
          <FileIcon dir />
          <span>{labels.files}</span>
          <span className="gh-files-count">{visibleTree.length}</span>
        </button>
      ) : null}
      <nav className="gh-crumbs" aria-label="breadcrumb">
        <button type="button" onClick={() => void openDir("")}>
          {sourceRepo.name}
        </button>
        {crumbs.map((part, index) => {
          const path = crumbs.slice(0, index + 1).join("/");
          return (
            <span key={path}>
              <span className="gh-sep">/</span>
              <button
                type="button"
                onClick={() =>
                  void openDir(path, { keepBlob: inExpanded })
                }
              >
                {part}
              </button>
            </span>
          );
        })}
      </nav>
    </div>
  );

  return (
    <>
      <section className={`gh-repo${busy ? " gh-busy" : ""}`}>
        <div className="gh-repo-header">
          <div>
            <p className="gh-repo-name">
              <a href={sourceRepo.htmlUrl} rel="noreferrer" target="_blank">
                {sourceRepo.owner}
              </a>
              <span> / </span>
              <a href={sourceRepo.htmlUrl} rel="noreferrer" target="_blank">
                {sourceRepo.name}
              </a>
            </p>
            {sourceRepo.private ? (
              <span className="status-pill">{labels.privateRepo}</span>
            ) : (
              <span className="status-pill">{labels.publicRepo}</span>
            )}
            {languageStats.length > 0 ? (
              <p className="gh-languages">
                {languageStats.map((item) => (
                  <span key={item.name}>
                    {item.name} {item.percent}%
                  </span>
                ))}
              </p>
            ) : null}
          </div>
          <div className="gh-repo-actions">
            {busy ? <SoftLoader label={labels.sourceLoading} /> : null}
            <button
              ref={expandBtnRef}
              type="button"
              className="btn-ghost text-sm gh-expand-btn"
              onClick={() => {
                setMobileSidebarOpen(false);
                setExpanded(true);
              }}
            >
              <ExpandIcon />
              <span>{labels.expandSource}</span>
            </button>
            <a
              className="btn-ghost text-sm"
              href={sourceRepo.htmlUrl}
              rel="noreferrer"
              target="_blank"
            >
              GitHub
            </a>
          </div>
        </div>

        {renderToolbar(false)}

        {atRoot && hasReadme ? (
          <div className="gh-box gh-readme">
            <div className="gh-box-bar">
              <button
                type="button"
                className="font-mono text-sm text-[var(--accent-link)]"
                onClick={() =>
                  overview.readme.path
                    ? void openFile(overview.readme.path)
                    : undefined
                }
              >
                {overview.readme.path || labels.readme}
              </button>
            </div>
            <div
              id={`readme-${slug}`}
              ref={readmeRef}
              className={`gh-box-body gh-readme-body${readmeClipped ? " is-clipped" : ""}${readmeOpen ? " is-open" : ""}`}
            >
              <GithubMarkdown
                source={overview.readme.content}
                repoFullName={sourceRepo.fullName}
                refName={overview.ref}
                onRepoPath={onRepoPath}
              />
            </div>
            {showReadmeToggle ? (
              <button
                type="button"
                className="gh-readme-toggle"
                aria-expanded={readmeOpen}
                aria-controls={`readme-${slug}`}
                onClick={toggleReadme}
              >
                {readmeOpen ? labels.readmeLess : labels.readmeMore}
              </button>
            ) : null}
          </div>
        ) : null}

        {!blob ? (
          atRoot && hasReadme ? (
            <div className={`gh-files-disclosure${filesOpen ? " is-open" : ""}`}>
              <button
                type="button"
                className="gh-files-summary"
                aria-expanded={filesOpen}
                aria-controls={`files-${slug}`}
                onClick={() => setFilesOpen((value) => !value)}
              >
                <FileIcon dir />
                <span>{labels.files}</span>
                <span className="gh-files-count">{visibleTree.length}</span>
              </button>
              <div
                id={`files-${slug}`}
                ref={filesRef}
                data-motion=""
                className={`disclosure${filesOpen ? " is-open" : ""}`}
                inert={!filesOpen}
              >
                <div className="disclosure-inner">{renderFilesTable()}</div>
              </div>
            </div>
          ) : visibleTree.length > 0 || dir ? (
            renderFilesTable()
          ) : (
            <div className="gh-box">
              <div className="gh-box-body">
                <p className="text-[var(--text-muted)]">{labels.noReadme}</p>
              </div>
            </div>
          )
        ) : (
          renderBlobView(false)
        )}
      </section>

      {expandedMounted && typeof document !== "undefined"
        ? createPortal(
            <div
              className={`gh-expanded-root${expandedEntered ? " is-open" : ""}`}
              role="presentation"
            >
              <button
                type="button"
                className="gh-expanded-scrim"
                aria-label={labels.collapseSource}
                onClick={() => setExpanded(false)}
              />
              <div
                ref={dialogPanelRef}
                className={`gh-expanded-panel${busy ? " gh-busy" : ""}`}
                role="dialog"
                aria-modal="true"
                aria-label={`${sourceRepo.owner} / ${sourceRepo.name}`}
                tabIndex={-1}
              >
                <header className="gh-expanded-header">
                  <div className="gh-expanded-title">
                    <p className="gh-repo-name">
                      <a
                        href={sourceRepo.htmlUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {sourceRepo.owner}
                      </a>
                      <span> / </span>
                      <a
                        href={sourceRepo.htmlUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {sourceRepo.name}
                      </a>
                    </p>
                    {sourceRepo.private ? (
                      <span className="status-pill">{labels.privateRepo}</span>
                    ) : (
                      <span className="status-pill">{labels.publicRepo}</span>
                    )}
                    {languageStats.length > 0 ? (
                      <p className="gh-languages">
                        {languageStats.map((item) => (
                          <span key={item.name}>
                            {item.name} {item.percent}%
                          </span>
                        ))}
                      </p>
                    ) : null}
                  </div>
                  <div className="gh-repo-actions">
                    {busy ? <SoftLoader label={labels.sourceLoading} /> : null}
                    <a
                      className="btn-ghost text-sm"
                      href={sourceRepo.htmlUrl}
                      rel="noreferrer"
                      target="_blank"
                    >
                      GitHub
                    </a>
                    <button
                      type="button"
                      className="btn-ghost text-sm gh-expand-btn"
                      onClick={() => setExpanded(false)}
                    >
                      <CollapseIcon />
                      <span>{labels.collapseSource}</span>
                    </button>
                  </div>
                </header>

                <div className="gh-expanded-subbar">{renderToolbar(true)}</div>

                <div className="gh-expanded-split">
                  <aside
                    className={`gh-expanded-sidebar${mobileSidebarOpen ? " is-open" : ""}`}
                    aria-label={labels.files}
                  >
                    {renderFilesTable({ compact: true, keepBlob: true })}
                  </aside>
                  <div className="gh-expanded-main">
                    {blob ? (
                      renderBlobView(true)
                    ) : hasReadme && !dir ? (
                      <div className="gh-box gh-box-flush gh-readme">
                        <div className="gh-box-bar">
                          <button
                            type="button"
                            className="font-mono text-sm text-[var(--accent-link)]"
                            onClick={() =>
                              overview.readme.path
                                ? void openFile(overview.readme.path)
                                : undefined
                            }
                          >
                            {overview.readme.path || labels.readme}
                          </button>
                        </div>
                        <div className="gh-box-body">
                          <GithubMarkdown
                            source={overview.readme.content}
                            repoFullName={sourceRepo.fullName}
                            refName={overview.ref}
                            onRepoPath={onRepoPath}
                          />
                        </div>
                      </div>
                    ) : visibleTree.length > 0 || dir ? (
                      renderFilesTable()
                    ) : (
                      <div className="gh-box gh-box-flush">
                        <div className="gh-box-body">
                          <p className="text-[var(--text-muted)]">
                            {labels.noReadme}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

