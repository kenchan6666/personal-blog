import type { Locale } from "@/i18n/config";

export type ShellBrandState = {
  byLocale: Partial<Record<Locale, string>>;
  lastResolved: string | null;
};

export function initialShellBrandState(
  locale: Locale,
  initialBrand: string | undefined,
): ShellBrandState {
  const trimmed = initialBrand?.trim();
  if (!trimmed) {
    return { byLocale: {}, lastResolved: null };
  }
  return {
    byLocale: { [locale]: trimmed },
    lastResolved: trimmed,
  };
}

export function withResolvedBrand(
  state: ShellBrandState,
  locale: Locale,
  brand: string,
): ShellBrandState {
  const trimmed = brand.trim();
  if (!trimmed) return state;
  return {
    byLocale: { ...state.byLocale, [locale]: trimmed },
    lastResolved: trimmed,
  };
}

export function resolveDisplayedBrand(
  state: ShellBrandState,
  locale: Locale,
  fallback: string,
): string {
  return state.byLocale[locale] ?? state.lastResolved ?? fallback;
}

export function needShellRefresh(
  state: ShellBrandState,
  locale: Locale,
  returnedFromAdmin: boolean,
): boolean {
  return returnedFromAdmin || !state.byLocale[locale];
}
