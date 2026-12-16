import { cache } from "react";

const PUBLIC_API =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000";
const API_BASE =
  typeof window === "undefined"
    ? (process.env.API_INTERNAL_URL ?? PUBLIC_API)
    : (process.env.NEXT_PUBLIC_API_BASE_URL ?? "");

/** Legacy key that used to hold the raw session token (now cleared on read). */
const LEGACY_SESSION_KEY = "portfolio_session_token";
/**
 * Non-secret "signed in" hint for UI routing only. The real session lives in
 * an HttpOnly cookie set by the API, which page scripts cannot read.
 */
export const SESSION_KEY = "portfolio_session_hint";
const SESSION_HINT = "cookie";

/** Every API call carries the session cookie (needed when the API is cross-origin in dev). */
function apiFetch(input: RequestInfo | URL, init?: RequestInit) {
  return fetch(input, { credentials: "include", ...init });
}

/**
 * Owner calls still take the session hint as `token` so call sites keep their
 * "must be signed in" checks; authentication itself rides on the cookie.
 */
function ownerHeaders(token: string): Record<string, string> {
  void token;
  return {};
}

export type Localized = {
  "zh-Hant": string;
  "zh-Hans": string;
  en: string;
};

export type OwnerLink = {
  label: Localized;
  url: string;
  order: number;
};

export type OwnerNowItem = {
  label: Localized;
  text: Localized;
  note: Localized;
  order: number;
};

export type OwnerSite = {
  brand: Localized;
  heroHeadline: Localized;
  heroSupport: Localized;
  heroCtaProjects: Localized;
  heroCtaArticles: Localized;
  bio: Localized;
  skills: Localized;
  experience: Localized;
  publicEmail: string;
  avatarUrl: string;
  heroVisualUrl: string;
  heroVisualPosX: number;
  heroVisualPosY: number;
  heroVisualScale: number;
  heroVisualBlur: number;
  articlesLead: Localized;
  aboutLead: Localized;
  aboutEmpty: Localized;
  links: OwnerLink[];
  nowItems?: OwnerNowItem[];
  nowUpdatedAt?: string;
};

export type PublicLink = {
  label: string;
  url: string;
  order: number;
};

export type PublicNowItem = {
  label: string;
  text: string;
  note: string;
  order: number;
};

export type PublicNow = {
  updatedAt: string;
  items: PublicNowItem[];
};

export type HeroVisual = {
  url: string;
  posX: number;
  posY: number;
  scale: number;
  blur: number;
};

export type PublicSite = {
  brand: string;
  hero: {
    headline: string;
    support: string;
    ctaProjects: string;
    ctaArticles: string;
    visual?: HeroVisual | null;
  };
  profile: {
    bio: string;
    skills: string;
    experience: string;
    publicEmail: string;
    avatarUrl: string;
    links: PublicLink[];
  };
  now?: PublicNow;
  pages?: {
    articlesLead: string;
    aboutLead: string;
    aboutEmpty: string;
  };
};

export function emptyLocalized(): Localized {
  return { "zh-Hant": "", "zh-Hans": "", en: "" };
}

const LOCALE_FALLBACK: Record<string, readonly (keyof Localized)[]> = {
  "zh-Hans": ["zh-Hans", "zh-Hant", "en"],
  "zh-Hant": ["zh-Hant", "zh-Hans", "en"],
  en: ["en", "zh-Hant", "zh-Hans"],
};

export function localizedText(value: Localized | undefined, fallback = ""): string {
  if (!value) return fallback;
  return value["zh-Hant"] || value["zh-Hans"] || value.en || fallback;
}

export function localizedTextFor(
  value: Localized | undefined,
  locale: string,
  fallback = "",
): string {
  if (!value) return fallback;
  for (const key of LOCALE_FALLBACK[locale] ?? LOCALE_FALLBACK["zh-Hant"]) {
    const text = value[key];
    if (text?.trim()) return text;
  }
  return localizedText(value, fallback);
}

export function emptyOwnerSite(): OwnerSite {
  return {
    brand: emptyLocalized(),
    heroHeadline: emptyLocalized(),
    heroSupport: emptyLocalized(),
    heroCtaProjects: emptyLocalized(),
    heroCtaArticles: emptyLocalized(),
    bio: emptyLocalized(),
    skills: emptyLocalized(),
    experience: emptyLocalized(),
    publicEmail: "",
    avatarUrl: "",
    heroVisualUrl: "",
    heroVisualPosX: 50,
    heroVisualPosY: 50,
    heroVisualScale: 100,
    heroVisualBlur: 0,
    articlesLead: emptyLocalized(),
    aboutLead: emptyLocalized(),
    aboutEmpty: emptyLocalized(),
    links: [],
    nowItems: [],
    nowUpdatedAt: "",
  };
}

export function mediaUrl(path: string): string {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${PUBLIC_API}${path}`;
}

export function getSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  // Drop any raw token left over from the old localStorage session scheme.
  if (window.localStorage.getItem(LEGACY_SESSION_KEY) !== null) {
    window.localStorage.removeItem(LEGACY_SESSION_KEY);
  }
  return window.localStorage.getItem(SESSION_KEY);
}

export function setSessionToken() {
  window.localStorage.removeItem(LEGACY_SESSION_KEY);
  window.localStorage.setItem(SESSION_KEY, SESSION_HINT);
}

export function clearSessionToken() {
  window.localStorage.removeItem(LEGACY_SESSION_KEY);
  window.localStorage.removeItem(SESSION_KEY);
}

export async function logoutOwner() {
  try {
    await apiFetch(`${API_BASE}/api/auth/logout`, { method: "POST" });
  } finally {
    clearSessionToken();
  }
}

export class PublicApiError extends Error {
  status: number;
  constructor(status: number, message = "public_api_error") {
    super(message);
    this.status = status;
  }
}

const PUBLIC_FETCH_MS = 8_000;

function publicFetch(url: string, init?: RequestInit) {
  return apiFetch(url, {
    ...init,
    signal: AbortSignal.timeout(PUBLIC_FETCH_MS),
  });
}

async function publicJson<T>(url: string): Promise<T> {
  const res = await publicFetch(url, { cache: "no-store" });
  if (!res.ok) throw new PublicApiError(res.status);
  return (await res.json()) as T;
}

async function publicJsonOrNull<T>(url: string): Promise<T | null> {
  const res = await publicFetch(url, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new PublicApiError(res.status);
  return (await res.json()) as T;
}

async function publicJsonLive<T>(url: string): Promise<T> {
  const res = await publicFetch(url, { cache: "no-store" });
  if (!res.ok) throw new PublicApiError(res.status);
  return (await res.json()) as T;
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
  } catch {
    /* ignore */
  }
  return `http_${res.status}`;
}

export async function requestOtp(email: string) {
  let res: Response;
  try {
    res = await apiFetch(`${API_BASE}/api/auth/otp/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
  } catch {
    throw new Error("Failed to fetch");
  }
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function verifyOtp(email: string, code: string) {
  const res = await apiFetch(`${API_BASE}/api/auth/otp/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, code }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json() as Promise<{ status: string }>;
}

export async function fetchMe(token: string) {
  const res = await apiFetch(`${API_BASE}/api/auth/me`, {
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json() as Promise<{ email: string; role: string }>;
}

export const fetchPublicSite = cache(async function fetchPublicSite(
  locale: string,
): Promise<PublicSite> {
  return publicJson<PublicSite>(
    `${API_BASE}/api/public/site?locale=${encodeURIComponent(locale)}`,
  );
});

export type PublicGuideMessage = {
  role: "user" | "assistant";
  content: string;
};

const PUBLIC_GUIDE_VISITOR_KEY = "portfolio_public_guide_visitor";

function publicGuideVisitorId(): string {
  if (typeof window === "undefined") return "";
  let value = window.localStorage.getItem(PUBLIC_GUIDE_VISITOR_KEY);
  if (!value) {
    value = window.crypto.randomUUID();
    window.localStorage.setItem(PUBLIC_GUIDE_VISITOR_KEY, value);
  }
  return value;
}

export async function streamPublicGuide(
  locale: string,
  question: string,
  history: PublicGuideMessage[],
  onDelta: (text: string) => void,
  options?: { pagePath?: string; signal?: AbortSignal },
): Promise<string> {
  const response = await apiFetch(`${API_BASE}/api/public/guide/chat`, {
    method: "POST",
    signal: options?.signal,
    headers: {
      "Content-Type": "application/json",
      "X-Visitor-ID": publicGuideVisitorId(),
    },
    body: JSON.stringify({
      locale,
      question,
      history: history.slice(-6),
      ...(options?.pagePath ? { pagePath: options.pagePath } : {}),
    }),
  });
  if (!response.ok || !response.body) {
    throw new Error(await parseError(response));
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let complete = "";
  let streamError = "";

  function consume(block: string) {
    const lines = block.split(/\r?\n/);
    const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
    const data = lines
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data || data === "[DONE]") return;
    try {
      const payload = JSON.parse(data);
      if (event === "error") {
        streamError = payload.message || "public_agent_unavailable";
        return;
      }
      const delta = payload.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        complete += delta;
        onDelta(delta);
      }
    } catch {
      /* Ignore incomplete upstream metadata. */
    }
  }

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? "";
    for (const block of blocks) consume(block);
    if (done) break;
  }
  if (buffer.trim()) consume(buffer);
  if (streamError) throw new Error(streamError);
  return complete;
}

export async function fetchOwnerSite(token: string): Promise<OwnerSite> {
  const res = await apiFetch(`${API_BASE}/api/owner/site`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerSite;
}

export async function saveOwnerSite(
  token: string,
  body: OwnerSite,
): Promise<OwnerSite> {
  const res = await apiFetch(`${API_BASE}/api/owner/site`, {
    method: "PUT",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerSite;
}

export async function uploadOwnerAvatar(
  token: string,
  file: File,
): Promise<{ avatarUrl: string }> {
  const form = new FormData();
  form.append("file", file);
  const res = await apiFetch(`${API_BASE}/api/owner/avatar`, {
    method: "POST",
    headers: ownerHeaders(token),
    body: form,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { avatarUrl: string };
}

export async function uploadOwnerHeroVisual(
  token: string,
  file: File,
): Promise<OwnerSite> {
  const form = new FormData();
  form.append("file", file);
  const res = await apiFetch(`${API_BASE}/api/owner/hero-visual`, {
    method: "POST",
    headers: ownerHeaders(token),
    body: form,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerSite;
}

export async function clearOwnerHeroVisual(token: string): Promise<OwnerSite> {
  const res = await apiFetch(`${API_BASE}/api/owner/hero-visual`, {
    method: "DELETE",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerSite;
}

export async function uploadOwnerMedia(
  token: string,
  file: File,
): Promise<{ url: string }> {
  const form = new FormData();
  form.append("file", file);
  const res = await apiFetch(`${API_BASE}/api/owner/media`, {
    method: "POST",
    headers: ownerHeaders(token),
    body: form,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { url: string };
}

export type TranslateResult = Localized & {
  source: string;
  warnings: string[];
  engine?: "ai" | "fallback" | "machine" | "script";
};

export async function translateOwnerLocalized(
  token: string,
  value: Localized,
): Promise<TranslateResult> {
  const res = await apiFetch(`${API_BASE}/api/owner/translate`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...value, overwrite: true }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as TranslateResult;
}

export type SourceRepo = {
  fullName: string;
  owner: string;
  name: string;
  private: boolean;
  htmlUrl: string;
  defaultBranch: string;
  description?: string;
};

export type OwnerProject = {
  id: string;
  slug: string;
  title: Localized;
  summary: Localized;
  body: Localized;
  status: "draft" | "published";
  order: number;
  sourceRepo: SourceRepo | null;
};

export type PublicProject = {
  slug: string;
  title: string;
  summary: string;
  body: string;
  order: number;
  sourceRepo: SourceRepo | null;
};

export function emptyOwnerProject(): OwnerProject {
  return {
    id: "",
    slug: "",
    title: emptyLocalized(),
    summary: emptyLocalized(),
    body: emptyLocalized(),
    status: "draft",
    order: 0,
    sourceRepo: null,
  };
}

export async function fetchPublicProjects(
  locale: string,
): Promise<PublicProject[]> {
  return publicJson<PublicProject[]>(
    `${API_BASE}/api/public/projects?locale=${encodeURIComponent(locale)}`,
  );
}

export async function fetchPublicProject(
  locale: string,
  slug: string,
): Promise<PublicProject | null> {
  return publicJsonOrNull<PublicProject>(
    `${API_BASE}/api/public/projects/${encodeURIComponent(slug)}?locale=${encodeURIComponent(locale)}`,
  );
}

export type SourceTreeEntry = {
  name: string;
  path: string;
  type: "file" | "dir";
};

export type PublicSourceOverview = {
  /** GitHub language bytes, e.g. { TypeScript: 51234 }. */
  languages?: Record<string, number>;
  defaultBranch: string;
  ref: string;
  branches: string[];
  readme: { path: string; content: string };
  tree: SourceTreeEntry[];
};

export async function fetchPublicSource(
  slug: string,
  ref?: string,
): Promise<PublicSourceOverview | null> {
  const params = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  try {
    const res = await apiFetch(
      `${API_BASE}/api/public/projects/${encodeURIComponent(slug)}/source${params}`,
      { cache: "no-store" },
    );
    if (!res.ok) return null;
    return (await res.json()) as PublicSourceOverview;
  } catch {
    return null;
  }
}

export async function fetchPublicSourceTree(
  slug: string,
  ref: string,
  path: string,
): Promise<SourceTreeEntry[]> {
  const params = new URLSearchParams({ ref, path });
  const res = await apiFetch(
    `${API_BASE}/api/public/projects/${encodeURIComponent(slug)}/source/tree?${params}`,
    { cache: "no-store" },
  );
  if (!res.ok) return [];
  const data = (await res.json()) as { tree: SourceTreeEntry[] };
  return data.tree;
}

export async function fetchPublicSourceBlob(
  slug: string,
  ref: string,
  path: string,
): Promise<{ path: string; content: string } | null> {
  const params = new URLSearchParams({ ref, path });
  const res = await apiFetch(
    `${API_BASE}/api/public/projects/${encodeURIComponent(slug)}/source/blob?${params}`,
    { cache: "no-store" },
  );
  if (!res.ok) return null;
  return (await res.json()) as { path: string; content: string };
}

export async function fetchOwnerProjects(
  token: string,
): Promise<OwnerProject[]> {
  const res = await apiFetch(`${API_BASE}/api/owner/projects`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerProject[];
}

export async function createOwnerProject(
  token: string,
  body: Omit<OwnerProject, "id" | "sourceRepo">,
): Promise<OwnerProject> {
  const res = await apiFetch(`${API_BASE}/api/owner/projects`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerProject;
}

export async function saveOwnerProject(
  token: string,
  id: string,
  body: Omit<OwnerProject, "id" | "sourceRepo">,
): Promise<OwnerProject> {
  const res = await apiFetch(`${API_BASE}/api/owner/projects/${id}`, {
    method: "PUT",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerProject;
}

export async function startGitHubOAuth(
  token: string,
): Promise<{ authorizationUrl: string }> {
  const res = await apiFetch(`${API_BASE}/api/owner/github/oauth/start`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { authorizationUrl: string };
}

export type CvRepo = SourceRepo & {
  files: { name: string; path: string; type: string }[];
  created: boolean;
};

export type GitHubAccount = {
  connected: boolean;
  login?: string;
  name?: string;
  htmlUrl?: string;
  avatarUrl?: string;
  repoCount?: number;
  cvRepo?: CvRepo | null;
};

export type ResumeGithubPush = {
  created: boolean;
  repo: CvRepo;
  files: { path: string; htmlUrl: string }[];
  resume: OwnerResume;
};

export async function fetchOwnerGitHubRepos(
  token: string,
): Promise<SourceRepo[] | null> {
  const res = await apiFetch(`${API_BASE}/api/owner/github/repos`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (res.status === 409) return null;
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as SourceRepo[];
}

export async function fetchOwnerGitHubAccount(
  token: string,
): Promise<GitHubAccount> {
  const res = await apiFetch(`${API_BASE}/api/owner/github/account`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as GitHubAccount;
}

export async function ensureOwnerCvRepo(token: string): Promise<CvRepo> {
  const res = await apiFetch(`${API_BASE}/api/owner/github/cv-repo`, {
    method: "POST",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as CvRepo;
}

export async function attachOwnerSourceRepo(
  token: string,
  projectId: string,
  fullName: string,
): Promise<OwnerProject> {
  const res = await apiFetch(
    `${API_BASE}/api/owner/projects/${projectId}/source-repo`,
    {
      method: "PUT",
      headers: {
        ...ownerHeaders(token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ fullName }),
    },
  );
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerProject;
}

export type RelatedProject = {
  slug: string;
  title: string;
};

export type OwnerArticle = {
  id: string;
  slug: string;
  title: Localized;
  summary: Localized;
  body: Localized;
  status: "draft" | "published";
  order: number;
  relatedProjectSlug: string;
  categorySlug: string;
};

export type PublicArticle = {
  slug: string;
  title: string;
  summary: string;
  body: string;
  order: number;
  relatedProject: RelatedProject | null;
  categorySlug: string;
  categoryTitle: string;
  publishedAt: string;
  wordCount: number;
  readingMinutes: number;
};

export type OwnerArticleCategory = {
  id: string;
  slug: string;
  title: Localized;
  order: number;
  protected: boolean;
};

export type PublicArticleCategory = {
  slug: string;
  title: string;
  order: number;
};

export function emptyOwnerArticle(): OwnerArticle {
  return {
    id: "",
    slug: "",
    title: emptyLocalized(),
    summary: emptyLocalized(),
    body: emptyLocalized(),
    status: "draft",
    order: 0,
    relatedProjectSlug: "",
    categorySlug: "",
  };
}

function pathSegment(value: string): string {
  return value.trim().replace(/^\/+|\/+$/g, "");
}

export function articleHref(
  locale: string,
  article: { categorySlug: string; slug: string },
): string {
  const slug = pathSegment(article.slug);
  const category = pathSegment(article.categorySlug || "");
  if (!category) return `/${locale}/articles/${slug}`;
  return `/${locale}/articles/${category}/${slug}`;
}

export type PublicSearchHit = {
  kind: "article" | "journal" | "project" | "about";
  slug: string;
  title: string;
  summary: string;
  categorySlug: string;
  categoryTitle: string;
};

export async function searchPublic(
  locale: string,
  query: string,
  signal?: AbortSignal,
): Promise<PublicSearchHit[]> {
  const res = await fetch(
    `${API_BASE}/api/public/search?locale=${encodeURIComponent(locale)}&q=${encodeURIComponent(query)}`,
    { signal, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`search ${res.status}`);
  return (await res.json()) as PublicSearchHit[];
}

export type MediaMeta = { width: number; height: number };

/** Intrinsic sizes for site-hosted images, keyed by their original src. */
export async function fetchMediaMeta(
  srcs: string[],
): Promise<Record<string, MediaMeta>> {
  const out: Record<string, MediaMeta> = {};
  await Promise.all(
    [...new Set(srcs)].map(async (src) => {
      const path = src.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
      if (!path.startsWith("/api/public/media/")) return;
      try {
        const res = await fetch(`${API_BASE}${path}/meta`, {
          next: { revalidate: 3600 },
        });
        if (!res.ok) return;
        const meta = (await res.json()) as MediaMeta;
        if (meta.width > 0 && meta.height > 0) out[src] = meta;
      } catch {
        /* sizes are an optimisation only */
      }
    }),
  );
  return out;
}

export async function fetchPublicArticles(
  locale: string,
): Promise<PublicArticle[]> {
  return publicJson<PublicArticle[]>(
    `${API_BASE}/api/public/articles?locale=${encodeURIComponent(locale)}`,
  );
}

export async function fetchPublicArticle(
  locale: string,
  slug: string,
): Promise<PublicArticle | null> {
  return publicJsonOrNull<PublicArticle>(
    `${API_BASE}/api/public/articles/${encodeURIComponent(slug)}?locale=${encodeURIComponent(locale)}`,
  );
}

export async function fetchPublicArticleCategories(
  locale: string,
): Promise<PublicArticleCategory[]> {
  return publicJson<PublicArticleCategory[]>(
    `${API_BASE}/api/public/article-categories?locale=${encodeURIComponent(locale)}`,
  );
}

export async function fetchOwnerArticleCategories(
  token: string,
): Promise<OwnerArticleCategory[]> {
  const res = await apiFetch(`${API_BASE}/api/owner/article-categories`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerArticleCategory[];
}

export async function createOwnerArticleCategory(
  token: string,
  body: { slug: string; title: Localized; order: number },
): Promise<OwnerArticleCategory> {
  const res = await apiFetch(`${API_BASE}/api/owner/article-categories`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerArticleCategory;
}

export async function saveOwnerArticleCategory(
  token: string,
  id: string,
  body: { slug: string; title: Localized; order: number },
): Promise<OwnerArticleCategory> {
  const res = await apiFetch(`${API_BASE}/api/owner/article-categories/${id}`, {
    method: "PUT",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerArticleCategory;
}

export async function deleteOwnerArticleCategory(
  token: string,
  id: string,
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/owner/article-categories/${id}`, {
    method: "DELETE",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function fetchOwnerArticles(
  token: string,
): Promise<OwnerArticle[]> {
  const res = await apiFetch(`${API_BASE}/api/owner/articles`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerArticle[];
}

export async function createOwnerArticle(
  token: string,
  body: Omit<OwnerArticle, "id">,
): Promise<OwnerArticle> {
  const res = await apiFetch(`${API_BASE}/api/owner/articles`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerArticle;
}

export async function saveOwnerArticle(
  token: string,
  id: string,
  body: Omit<OwnerArticle, "id">,
): Promise<OwnerArticle> {
  const res = await apiFetch(`${API_BASE}/api/owner/articles/${id}`, {
    method: "PUT",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerArticle;
}

export async function deleteOwnerArticle(
  token: string,
  id: string,
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/owner/articles/${id}`, {
    method: "DELETE",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export type OwnerJournal = {
  id: string;
  slug: string;
  title: Localized;
  summary: Localized;
  body: Localized;
  status: "draft" | "published";
  order: number;
};

export type PublicJournal = {
  slug: string;
  title: string;
  summary: string;
  body: string;
  order: number;
  publishedAt: string;
  wordCount: number;
  readingMinutes: number;
};

export function emptyOwnerJournal(): OwnerJournal {
  return {
    id: "",
    slug: "",
    title: emptyLocalized(),
    summary: emptyLocalized(),
    body: emptyLocalized(),
    status: "draft",
    order: 0,
  };
}

export async function fetchPublicJournals(
  locale: string,
): Promise<PublicJournal[]> {
  return publicJson<PublicJournal[]>(
    `${API_BASE}/api/public/journals?locale=${encodeURIComponent(locale)}`,
  );
}

export async function fetchPublicJournal(
  locale: string,
  slug: string,
): Promise<PublicJournal | null> {
  return publicJsonOrNull<PublicJournal>(
    `${API_BASE}/api/public/journals/${encodeURIComponent(slug)}?locale=${encodeURIComponent(locale)}`,
  );
}

export async function fetchOwnerJournals(
  token: string,
): Promise<OwnerJournal[]> {
  const res = await apiFetch(`${API_BASE}/api/owner/journals`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerJournal[];
}

export async function createOwnerJournal(
  token: string,
  body: Omit<OwnerJournal, "id">,
): Promise<OwnerJournal> {
  const res = await apiFetch(`${API_BASE}/api/owner/journals`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerJournal;
}

export async function saveOwnerJournal(
  token: string,
  id: string,
  body: Omit<OwnerJournal, "id">,
): Promise<OwnerJournal> {
  const res = await apiFetch(`${API_BASE}/api/owner/journals/${id}`, {
    method: "PUT",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerJournal;
}

export async function deleteOwnerJournal(
  token: string,
  id: string,
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/owner/journals/${id}`, {
    method: "DELETE",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export type PublicComment = {
  id: string;
  displayName: string;
  body: string;
  ownerReply: string;
};

export type OwnerComment = PublicComment & {
  email: string;
  status: "pending" | "approved" | "rejected";
  targetType: "article" | "journal";
  targetSlug: string;
};

export async function fetchPublicComments(
  kind: "articles" | "journals",
  slug: string,
): Promise<PublicComment[]> {
  return publicJsonLive<PublicComment[]>(
    `${API_BASE}/api/public/${kind}/${encodeURIComponent(slug)}/comments`,
  );
}

export async function submitPublicComment(
  kind: "articles" | "journals",
  slug: string,
  body: { displayName: string; email: string; body: string },
): Promise<void> {
  const res = await apiFetch(
    `${API_BASE}/api/public/${kind}/${encodeURIComponent(slug)}/comments`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) throw new Error(await parseError(res));
}

export async function fetchOwnerComments(
  token: string,
): Promise<OwnerComment[]> {
  const res = await apiFetch(`${API_BASE}/api/owner/comments`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerComment[];
}

export async function moderateOwnerComment(
  token: string,
  id: string,
  action: "approve" | "reject",
): Promise<OwnerComment> {
  const res = await apiFetch(`${API_BASE}/api/owner/comments/${id}/${action}`, {
    method: "POST",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerComment;
}

export async function replyOwnerComment(
  token: string,
  id: string,
  body: string,
): Promise<OwnerComment> {
  const res = await apiFetch(`${API_BASE}/api/owner/comments/${id}/reply`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerComment;
}

export type AboutKind =
  | "summary"
  | "education"
  | "achievement"
  | "experience"
  | "custom";

export type OwnerAboutModule = {
  id: string;
  slug: string;
  kind: AboutKind;
  title: Localized;
  body: Localized;
  status: "draft" | "published";
  order: number;
};

export type PublicAboutModule = {
  slug: string;
  kind: AboutKind;
  title: string;
  body: string;
  order: number;
};

export function emptyOwnerAboutModule(): OwnerAboutModule {
  return {
    id: "",
    slug: "",
    kind: "custom",
    title: emptyLocalized(),
    body: emptyLocalized(),
    status: "draft",
    order: 0,
  };
}

export async function fetchPublicAbout(
  locale: string,
): Promise<PublicAboutModule[]> {
  return publicJson<PublicAboutModule[]>(
    `${API_BASE}/api/public/about?locale=${encodeURIComponent(locale)}`,
  );
}

export async function fetchOwnerAboutModules(
  token: string,
): Promise<OwnerAboutModule[]> {
  const res = await apiFetch(`${API_BASE}/api/owner/about-modules`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerAboutModule[];
}

export async function createOwnerAboutModule(
  token: string,
  body: Omit<OwnerAboutModule, "id">,
): Promise<OwnerAboutModule> {
  const res = await apiFetch(`${API_BASE}/api/owner/about-modules`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerAboutModule;
}

export async function saveOwnerAboutModule(
  token: string,
  id: string,
  body: Omit<OwnerAboutModule, "id">,
): Promise<OwnerAboutModule> {
  const res = await apiFetch(`${API_BASE}/api/owner/about-modules/${id}`, {
    method: "PUT",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerAboutModule;
}

export async function deleteOwnerAboutModule(
  token: string,
  id: string,
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/owner/about-modules/${id}`, {
    method: "DELETE",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export type ResumeSectionId =
  | "summary"
  | "education"
  | "internship"
  | "work"
  | "projects"
  | "activities"
  | "skillsOthers";

export type ResumeExtraDef = {
  slug: string;
  title: string;
};

export type ResumeExtra = {
  slug: string;
  title: string;
  lines: string[];
  entries: ResumeExperience[];
};

export type OwnerResumeTemplate = {
  id: string;
  slug: string;
  name: Localized;
  sections: string[];
  extras: ResumeExtraDef[];
  builtin: boolean;
  githubPath?: string;
};

export type ResumeHeader = {
  name: string;
  phone: string;
  email: string;
  city: string;
  links: string[];
};

export type ResumeEducation = {
  institution: string;
  field: string;
  degree: string;
  start: string;
  end: string;
  city: string;
  honor: string;
  related_courses: string[];
};

export type ResumeExperience = {
  organization: string;
  role: string;
  start: string;
  end: string;
  city: string;
  description: string[];
};

export type ResumeDescriptionStyle = "bullets" | "paragraph";

export type ResumeProject = {
  name: string;
  start: string;
  end: string;
  tech_stack: string[];
  description: string[];
  description_style?: ResumeDescriptionStyle;
};

export type ResumeLanguage = {
  name: string;
  level: string;
};

export type OwnerResume = {
  id: string;
  slug: string;
  title: string;
  templateSlug: string;
  locale: "zh-Hant" | "zh-Hans" | "en";
  status: "draft" | "published";
  header: ResumeHeader;
  summary: string[];
  education: ResumeEducation[];
  internships: ResumeExperience[];
  workExperiences: ResumeExperience[];
  projects: ResumeProject[];
  activities: ResumeExperience[];
  skills: string[];
  languages: ResumeLanguage[];
  extras: ResumeExtra[];
  pdfUrl: string;
  sections?: string[];
  githubRepo?: string;
  githubJsonPath?: string;
  githubPdfPath?: string;
  updatedAt?: string;
};

export type PublicResumeCard = {
  slug: string;
  title: string;
  locale: string;
  pdfUrl: string;
  /** False when the PDF file is missing on the server (link would 404). */
  pdfAvailable?: boolean;
};

export type PublicResume = Omit<OwnerResume, "id" | "status"> & {
  pdfAvailable?: boolean;
};

export function emptyOwnerResume(): OwnerResume {
  return {
    id: "",
    slug: "",
    title: "",
    templateSlug: "classic-a4",
    locale: "en",
    status: "draft",
    header: { name: "", phone: "", email: "", city: "", links: [] },
    summary: [],
    education: [],
    internships: [],
    workExperiences: [],
    projects: [],
    activities: [],
    skills: [],
    languages: [],
    extras: [],
    pdfUrl: "",
  };
}

export function emptyOwnerResumeTemplate(): OwnerResumeTemplate {
  return {
    id: "",
    slug: "",
    name: emptyLocalized(),
    sections: [
      "summary",
      "education",
      "internship",
      "work",
      "projects",
      "activities",
      "skillsOthers",
    ],
    extras: [],
    builtin: false,
    githubPath: "",
  };
}

export const fetchPublicResumes = cache(async function fetchPublicResumes(): Promise<
  PublicResumeCard[]
> {
  return publicJson<PublicResumeCard[]>(`${API_BASE}/api/public/resumes`);
});

export async function fetchPublicResume(slug: string): Promise<PublicResume> {
  return publicJson<PublicResume>(
    `${API_BASE}/api/public/resumes/${encodeURIComponent(slug)}`,
  );
}

export async function fetchOwnerResumeTemplates(
  token: string,
): Promise<OwnerResumeTemplate[]> {
  const res = await apiFetch(`${API_BASE}/api/owner/resume-templates`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResumeTemplate[];
}

export async function createOwnerResumeTemplate(
  token: string,
  body: Omit<OwnerResumeTemplate, "id" | "builtin">,
): Promise<OwnerResumeTemplate> {
  const res = await apiFetch(`${API_BASE}/api/owner/resume-templates`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResumeTemplate;
}

export async function saveOwnerResumeTemplate(
  token: string,
  id: string,
  body: Omit<OwnerResumeTemplate, "id" | "builtin">,
): Promise<OwnerResumeTemplate> {
  const res = await apiFetch(`${API_BASE}/api/owner/resume-templates/${id}`, {
    method: "PUT",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResumeTemplate;
}

export async function deleteOwnerResumeTemplate(
  token: string,
  id: string,
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/owner/resume-templates/${id}`, {
    method: "DELETE",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function fetchOwnerResumes(token: string): Promise<OwnerResume[]> {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes`, {
    headers: ownerHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResume[];
}

function resumePayload(
  resume: OwnerResume,
): Omit<
  OwnerResume,
  | "id"
  | "pdfUrl"
  | "githubRepo"
  | "githubJsonPath"
  | "githubPdfPath"
  | "updatedAt"
> {
  const {
    id: _id,
    pdfUrl: _pdf,
    githubRepo: _repo,
    githubJsonPath: _json,
    githubPdfPath: _pdfPath,
    updatedAt: _updated,
    ...rest
  } = resume;
  return rest;
}

export async function createOwnerResume(
  token: string,
  body: OwnerResume,
): Promise<OwnerResume> {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(resumePayload(body)),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResume;
}

export async function saveOwnerResume(
  token: string,
  id: string,
  body: OwnerResume,
): Promise<OwnerResume> {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes/${id}`, {
    method: "PUT",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(resumePayload(body)),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResume;
}

export async function deleteOwnerResume(
  token: string,
  id: string,
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes/${id}`, {
    method: "DELETE",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function generateOwnerResume(
  token: string,
  id: string,
): Promise<OwnerResume> {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes/${id}/generate`, {
    method: "POST",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResume;
}

export function publicResumePdfPath(slug: string) {
  return `/api/public/resumes/${encodeURIComponent(slug)}/pdf`;
}

export async function downloadOwnerResumePdf(
  token: string,
  id: string,
  filename: string,
) {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes/${id}/pdf`, {
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function publishOwnerResume(
  token: string,
  id: string,
): Promise<OwnerResume> {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes/${id}/publish`, {
    method: "POST",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResume;
}

export async function unpublishOwnerResume(
  token: string,
  id: string,
): Promise<OwnerResume> {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes/${id}/unpublish`, {
    method: "POST",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResume;
}

export async function pushOwnerResumeToGithub(
  token: string,
  id: string,
): Promise<ResumeGithubPush> {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes/${id}/push-github`, {
    method: "POST",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as ResumeGithubPush;
}

export async function analyzeOwnerResumeGithubProject(
  token: string,
  body: { fullName: string; locale: string },
): Promise<{ name: string; tech_stack: string[]; description: string[] }> {
  const res = await apiFetch(
    `${API_BASE}/api/owner/resumes/analyze-github-project`,
    {
      method: "POST",
      headers: {
        ...ownerHeaders(token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as {
    name: string;
    tech_stack: string[];
    description: string[];
  };
}

export async function importOwnerResumeFromGithub(
  token: string,
  body: { fullName: string; path: string; ref?: string; slug?: string },
): Promise<OwnerResume> {
  const res = await apiFetch(`${API_BASE}/api/owner/resumes/import-github`, {
    method: "POST",
    headers: {
      ...ownerHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as OwnerResume;
}

export type AgentMessage = {
  role: "user" | "assistant";
  content: string;
  files: string[];
  createdAt: string;
};

export type AgentConversationSummary = {
  id: string;
  title: string;
  preview: string;
  messageCount: number;
  thinking?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AgentConversation = AgentConversationSummary & {
  messages: AgentMessage[];
};

export type AgentKnowledge = {
  id: string;
  title: string;
  category: string;
  content: string;
  tags: string[];
  order: number;
  vectorSynced: boolean;
  vectorSyncError: string;
  createdAt: string;
  updatedAt: string;
};

export type AgentKnowledgeInput = {
  title: string;
  category: string;
  content: string;
  tags: string[];
  order: number;
};

export type AgentStreamEvent =
  | {
      type: "knowledge_updated";
      changedIds: string[];
      items: AgentKnowledge[];
    }
  | {
      type: "tool_activity";
      label: string;
    };

async function ownerAgentJson<T>(
  token: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await apiFetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...ownerHeaders(token),
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) throw new Error(await parseError(response));
  return (await response.json()) as T;
}

export function listAgentConversations(token: string) {
  return ownerAgentJson<AgentConversationSummary[]>(
    token,
    "/api/owner/agent/conversations",
  );
}

export function createAgentConversation(token: string, title = "新对话") {
  return ownerAgentJson<AgentConversation>(
    token,
    "/api/owner/agent/conversations",
    { method: "POST", body: JSON.stringify({ title }) },
  );
}

export function getAgentConversation(token: string, id: string) {
  return ownerAgentJson<AgentConversation>(
    token,
    `/api/owner/agent/conversations/${id}`,
  );
}

export function renameAgentConversation(
  token: string,
  id: string,
  title: string,
) {
  return ownerAgentJson<AgentConversationSummary>(
    token,
    `/api/owner/agent/conversations/${id}`,
    { method: "PATCH", body: JSON.stringify({ title }) },
  );
}

export async function deleteAgentConversation(token: string, id: string) {
  await ownerAgentJson<{ ok: boolean }>(
    token,
    `/api/owner/agent/conversations/${id}`,
    { method: "DELETE" },
  );
}

export function stopOwnerAgentTurn(token: string, id: string) {
  return ownerAgentJson<AgentConversation>(
    token,
    `/api/owner/agent/conversations/${id}/stop`,
    { method: "POST" },
  );
}

export function rewindOwnerAgentConversation(
  token: string,
  id: string,
  index: number,
  content: string,
) {
  return ownerAgentJson<AgentConversation>(
    token,
    `/api/owner/agent/conversations/${id}/rewind`,
    { method: "POST", body: JSON.stringify({ index, content }) },
  );
}

export function listAgentKnowledge(token: string) {
  return ownerAgentJson<AgentKnowledge[]>(
    token,
    "/api/owner/agent/knowledge",
  );
}

export function createAgentKnowledge(
  token: string,
  input: AgentKnowledgeInput,
) {
  return ownerAgentJson<AgentKnowledge>(
    token,
    "/api/owner/agent/knowledge",
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function updateAgentKnowledge(
  token: string,
  id: string,
  input: AgentKnowledgeInput,
) {
  return ownerAgentJson<AgentKnowledge>(
    token,
    `/api/owner/agent/knowledge/${id}`,
    { method: "PUT", body: JSON.stringify(input) },
  );
}

export async function deleteAgentKnowledge(token: string, id: string) {
  await ownerAgentJson<{ ok: boolean }>(
    token,
    `/api/owner/agent/knowledge/${id}`,
    { method: "DELETE" },
  );
}

export function syncAgentKnowledge(token: string, id: string) {
  return ownerAgentJson<AgentKnowledge>(
    token,
    `/api/owner/agent/knowledge/${id}/sync`,
    { method: "POST" },
  );
}

export function syncAllAgentKnowledge(token: string) {
  return ownerAgentJson<AgentKnowledge[]>(
    token,
    "/api/owner/agent/knowledge/sync",
    { method: "POST" },
  );
}

export async function streamOwnerAgent(
  token: string,
  conversationId: string,
  message: string,
  context: string,
  files: File[],
  onDelta: (text: string) => void,
  onEvent?: (event: AgentStreamEvent) => void,
  signal?: AbortSignal,
): Promise<string> {
  let body: BodyInit;
  let headers: HeadersInit = ownerHeaders(token);
  if (files.length) {
    const form = new FormData();
    form.append("message", message);
    form.append("conversation_id", conversationId);
    if (context) form.append("context", context);
    for (const file of files) form.append("files", file);
    body = form;
  } else {
    headers = { ...headers, "Content-Type": "application/json" };
    body = JSON.stringify({
      message,
      context,
      conversation_id: conversationId,
    });
  }

  const response = await apiFetch(`${API_BASE}/api/owner/agent/chat`, {
    method: "POST",
    headers,
    body,
    signal,
  });
  if (!response.ok || !response.body) throw new Error(await parseError(response));

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let complete = "";
  let streamError = "";

  function consume(block: string) {
    const lines = block.split(/\r?\n/);
    const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
    const data = lines
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data || data === "[DONE]") return;
    try {
      const payload = JSON.parse(data);
      if (event === "error") {
        streamError = payload.message || "agent_error";
        return;
      }
      if (event === "knowledge_updated") {
        onEvent?.({
          type: "knowledge_updated",
          changedIds: Array.isArray(payload.changedIds)
            ? payload.changedIds.filter(
                (value: unknown): value is string => typeof value === "string",
              )
            : [],
          items: Array.isArray(payload.items)
            ? (payload.items as AgentKnowledge[])
            : [],
        });
        return;
      }
      if (event === "tool_activity") {
        const label =
          typeof payload.label === "string" ? payload.label.trim() : "";
        if (label) {
          onEvent?.({ type: "tool_activity", label });
        }
        return;
      }
      const delta = payload.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        complete += delta;
        onDelta(delta);
      }
    } catch {
      /* Ignore incomplete or non-JSON SSE metadata. */
    }
  }

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? "";
    for (const block of blocks) consume(block);
    if (done) break;
  }
  if (buffer.trim()) consume(buffer);
  if (streamError) throw new Error(streamError);
  return complete;
}

export async function deleteOwnerProject(
  token: string,
  id: string,
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/owner/projects/${id}`, {
    method: "DELETE",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function deleteOwnerComment(
  token: string,
  id: string,
): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/owner/comments/${id}`, {
    method: "DELETE",
    headers: ownerHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
}
