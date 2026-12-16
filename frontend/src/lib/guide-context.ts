import { isLocale } from "@/i18n/config";

export type GuidePageContext =
  | "home"
  | "project"
  | "projects"
  | "article"
  | "articles"
  | "journal"
  | "resume"
  | "about"
  | "other";

export type GuidePromptCatalog = {
  prompts: readonly string[];
  contextPrompts?: {
    project: readonly string[];
    article: readonly string[];
    resume: readonly string[];
    about: readonly string[];
  };
};

export function guideContextFromPath(pathname: string): GuidePageContext {
  const clean = pathname.split(/[?#]/, 1)[0] ?? "";
  const rawSegments = clean.split("/").filter(Boolean);
  const segments =
    rawSegments.length > 0 && isLocale(rawSegments[0])
      ? rawSegments.slice(1)
      : rawSegments;
  if (segments.length === 0) return "home";
  const [section, ...rest] = segments;
  if (section === "projects") return rest.length > 0 ? "project" : "projects";
  if (section === "articles") return rest.length > 0 ? "article" : "articles";
  if (section === "journals") return rest.length > 0 ? "journal" : "other";
  if (section === "resume") return "resume";
  if (section === "about") return "about";
  return "other";
}

export function guidePromptsForPath(
  pathname: string,
  catalog: GuidePromptCatalog,
): string[] {
  const ctx = guideContextFromPath(pathname);
  const specific =
    ctx === "project"
      ? catalog.contextPrompts?.project
      : ctx === "article" || ctx === "journal"
        ? catalog.contextPrompts?.article
        : ctx === "resume"
          ? catalog.contextPrompts?.resume
          : ctx === "about"
            ? catalog.contextPrompts?.about
            : undefined;
  if (!specific || specific.length === 0) {
    return [...catalog.prompts];
  }
  const merged: string[] = [];
  for (const item of [...specific, ...catalog.prompts]) {
    if (!merged.includes(item)) merged.push(item);
    if (merged.length >= 4) break;
  }
  return merged;
}

export function resolveInternalGuideHref(
  href: string | null | undefined,
  origin: string,
): string | null {
  const value = href?.trim();
  if (!value || value.startsWith("#")) return null;
  if (/^(mailto:|tel:|javascript:)/i.test(value)) return null;
  try {
    const parsed = new URL(value, origin);
    if (parsed.origin !== origin) return null;
    if (parsed.pathname.startsWith("/api/")) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
