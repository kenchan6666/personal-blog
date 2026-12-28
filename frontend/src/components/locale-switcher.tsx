"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  localeLabels,
  locales,
  stripLocalePrefix,
  type Locale,
} from "@/i18n/config";

type Props = {
  locale: Locale;
  tabIndex?: number;
  onSelect?: () => void;
};

export function LocaleSwitcher({ locale, tabIndex, onSelect }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const rest = stripLocalePrefix(pathname);
  const [pending, setPending] = useState<{ from: string; to: Locale } | null>(
    null,
  );
  const activeLocale =
    pending && pending.from === pathname ? pending.to : locale;

  useEffect(() => {
    for (const item of locales) {
      if (item === locale) continue;
      router.prefetch(`/${item}${rest}`);
    }
  }, [locale, rest, router]);

  return (
    <div className="locale-switch" role="group">
      {locales.map((item) => {
        const href = `/${item}${rest}`;
        const active = activeLocale === item;
        return (
          <Link
            key={item}
            href={href}
            prefetch
            scroll={false}
            tabIndex={tabIndex}
            className={`locale-chip ${active ? "locale-chip-active" : ""}`}
            aria-current={item === locale ? "page" : undefined}
            onClick={() => {
              if (item !== locale) setPending({ from: pathname, to: item });
              onSelect?.();
            }}
          >
            {localeLabels[item]}
          </Link>
        );
      })}
    </div>
  );
}
