import { Suspense } from "react";
import { notFound } from "next/navigation";
import { MarkdownBody } from "@/components/markdown-body";
import { PageFrame, PagePanel } from "@/components/page-frame";
import { SoftLoader } from "@/components/page-loading";
import { ShareActions } from "@/components/share-actions";
import { CustomerDemo, ProjectShowcase } from "@/components/project-showcase";
import { fetchRepoLanguages } from "@/lib/repo-languages";
import { SourceBrowser } from "@/components/source-browser";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { isLocale, type Locale } from "@/i18n/config";
import {
  fetchPublicProject,
  fetchPublicSite,
  fetchPublicSource,
  type SourceRepo,
} from "@/lib/api";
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
  const project = await fetchPublicProject(locale, slug);
  if (!project) return {};
  return pageMetadata({
    locale,
    title: project.title,
    description: project.summary,
    path: `/projects/${project.slug}`,
    markdown: project.body,
  });
}

function SourceFallback({ label }: { label: string }) {
  return (
    <div className="source-loading">
      <SoftLoader label={label} />
      <p>{label}</p>
    </div>
  );
}

async function ProjectSource({
  slug,
  dict,
  sourceRepo,
}: {
  slug: string;
  dict: Dictionary;
  sourceRepo: SourceRepo;
}) {
  const source = await fetchPublicSource(slug);
  return (
    <PagePanel label={dict.projects.source}>
      <SourceBrowser
        slug={slug}
        dict={dict}
        sourceRepo={sourceRepo}
        initial={source}
      />
    </PagePanel>
  );
}

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: raw, slug } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw as Locale;
  const dict = getDictionary(locale);
  const copy = dict.projects;
  const [project, site] = await Promise.all([
    fetchPublicProject(locale, slug),
    fetchPublicSite(locale).catch(() => null),
  ]);
  if (!project) notFound();
  const brand = brandForShell(dict, site);
  const repo = project.sourceRepo;
  const languages = await fetchRepoLanguages(repo);

  return (
    <PageFrame
      title={project.title}
      lead={project.summary}
      back={{ href: `/${locale}/projects`, label: dict.nav.projects }}
    >
      <ShareActions
        title={project.title}
        summary={project.summary}
        kicker={dict.nav.projects}
        meta={project.sourceRepo?.fullName || ""}
        brand={brand}
        slug={project.slug}
        labels={dict.share}
      />
      {repo && !repo.private ? (
        <ProjectShowcase
          key={project.slug}
          url={repo.htmlUrl}
          about={copy.about}
          source={copy.source}
          browser={
            <Suspense
              fallback={
                <PagePanel label={copy.source}>
                  <SourceFallback label={copy.sourceLoading} />
                </PagePanel>
              }
            >
              <ProjectSource
                slug={project.slug}
                dict={dict}
                sourceRepo={repo}
              />
            </Suspense>
          }
        >
          <div className="k-overview">
            <div>
              {repo.fullName.toLowerCase() === "kenchan6666/customer" && (
                <CustomerDemo locale={locale} />
              )}
              {project.body ? (
                <MarkdownBody source={project.body} />
              ) : (
                <p>{repo.description || repo.fullName}</p>
              )}
            </div>
            <aside>
              <a href={repo.htmlUrl} target="_blank" rel="noreferrer">
                {repo.fullName} ↗
              </a>
              <p>⑂ {repo.defaultBranch}</p>
              {languages.length > 0 && (
                <>
                  <div className="project-langbar" aria-hidden="true">
                    {languages.map((l) => (
                      <span
                        key={l.name}
                        style={{ flexGrow: l.share, background: l.color }}
                      />
                    ))}
                  </div>
                  {languages.map((l) => (
                    <div className="k-language" key={l.name}>
                      <span>{l.name}</span>
                      <span>
                        {l.share < 0.01 ? "<1" : Math.round(l.share * 100)}%
                      </span>
                    </div>
                  ))}
                </>
              )}
            </aside>
          </div>
        </ProjectShowcase>
      ) : project.body ? (
        <PagePanel label={copy.about}>
          <MarkdownBody source={project.body} />
        </PagePanel>
      ) : null}
      {project.sourceRepo?.private ? (
        <PagePanel label={copy.source}>
          <p className="text-[var(--text-muted)]">{copy.privateHint}</p>
          <p className="mt-3">
            <a
              href={project.sourceRepo.htmlUrl}
              className="text-[var(--accent-link)] hover:underline"
              rel="noreferrer"
              target="_blank"
            >
              {project.sourceRepo.fullName}
            </a>
          </p>
        </PagePanel>
      ) : null}
    </PageFrame>
  );
}
