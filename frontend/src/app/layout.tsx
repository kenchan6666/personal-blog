import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Geist_Mono, Noto_Sans_SC, Noto_Sans_TC } from "next/font/google";
import { SiteShell } from "@/components/site-shell";
import { ThemeScript } from "@/components/theme-script";
import { getDictionary } from "@/i18n/dictionaries";
import { defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { fetchPublicResumes, fetchPublicSite } from "@/lib/api";
import { brandForShell } from "@/lib/site-content";
import "./globals.css";
import "./ken.css";

const notoSansTC = Noto_Sans_TC({
  variable: "--font-noto-sans-tc",
  weight: ["400", "700"],
  display: "swap",
  preload: false,
});

const notoSansSC = Noto_Sans_SC({
  variable: "--font-noto-sans-sc",
  weight: ["400", "700"],
  display: "swap",
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ken",
  description: "Job-seeking personal portfolio — projects, articles, journals.",
  icons: {
    icon: { url: "/ken.svg", type: "image/svg+xml" },
    apple: { url: "/mascot-apple.png", sizes: "180x180" },
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const requestHeaders = await headers();
  const raw = requestHeaders.get("x-locale") ?? defaultLocale;
  const locale: Locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);
  const [site, resumes] = await Promise.all([
    fetchPublicSite(locale).catch(() => null),
    fetchPublicResumes().catch(() => null),
  ]);
  const initialBrand = site ? brandForShell(dict, site) : undefined;
  const initialHasResume = Array.isArray(resumes) ? resumes.length > 0 : null;
  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${notoSansTC.variable} ${notoSansSC.variable} ${geistMono.variable} locale-${locale} h-full antialiased`}
    >
      <head>
        <ThemeScript nonce={requestHeaders.get("x-nonce") ?? undefined} />
      </head>
      <body className="min-h-full">
        <SiteShell
          initialLocale={locale}
          initialBrand={initialBrand}
          initialHasResume={initialHasResume}
        >
          {children}
        </SiteShell>
      </body>
    </html>
  );
}
