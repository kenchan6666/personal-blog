import type { Locale } from "@/i18n/config";
import type { PublicNow } from "@/lib/api";

type Props = {
  now: PublicNow | undefined;
  eyebrow: string;
  locale: Locale;
  compact?: boolean;
};

function formatNowDate(raw: string, locale: Locale): string {
  const value = raw.trim();
  if (!value) return "";
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(value);
  if (!match) return value;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (locale === "en") {
    const date = new Date(Date.UTC(year, month - 1, 1));
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  }
  return `${match[1]}.${match[2]}`;
}

export function NowLedger({ now, eyebrow, locale, compact = false }: Props) {
  const items = now?.items ?? [];
  if (items.length === 0) return null;

  const updated = formatNowDate(now?.updatedAt ?? "", locale);

  return (
    <section
      className={compact ? "now-ledger is-compact" : "home-section now-ledger-section"}
      aria-label={eyebrow}
    >
      <div className={compact ? "now-ledger-inner" : "home-wrap now-ledger-inner"}>
        <div className="now-ledger-head">
          <div className="now-ledger-title">
            <span className="now-ledger-dot" aria-hidden="true" />
            <span className="now-ledger-eyebrow">{eyebrow}</span>
          </div>
          {updated ? (
            <time className="now-ledger-date" dateTime={now?.updatedAt || undefined}>
              {updated}
            </time>
          ) : null}
        </div>
        <dl className="now-ledger-list">
          {items.map((item, idx) => (
            <div key={`${item.label}-${idx}`} className="now-ledger-row">
              {item.label ? <dt className="now-ledger-key">{item.label}</dt> : null}
              <dd className="now-ledger-value">{item.text}</dd>
              {item.note ? <span className="now-ledger-note">{item.note}</span> : null}
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
