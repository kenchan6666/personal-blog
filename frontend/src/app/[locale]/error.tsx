"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { getDictionary } from "@/i18n/dictionaries";
import { defaultLocale, isLocale } from "@/i18n/config";

export default function LocaleError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const params = useParams<{ locale?: string }>();
  const raw = params.locale ?? "";
  const locale = isLocale(raw) ? raw : defaultLocale;
  const dict = getDictionary(locale);

  return (
    <div className="page-frame">
      <div className="page-frame-inner is-narrow page-status">
        <h1 className="page-title display-font">{dict.errorPage}</h1>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" className="btn-cta" onClick={() => reset()}>
            {dict.retry}
          </button>
          <Link href={`/${locale}`} className="btn-ghost">
            {dict.nav.home}
          </Link>
        </div>
      </div>
    </div>
  );
}
