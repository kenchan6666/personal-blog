"use client";
import Link from "next/link";
import { useState } from "react";
import type { ProjectTileData } from "./project-tile";
export function MiniGithub({
  items,
  all,
}: {
  items: ProjectTileData[];
  all: string;
}) {
  const [language, select] = useState("");
  const filters = Array.from(
    new Set(
      items.flatMap((p) =>
        p.languages.filter((l) => l.share >= 0.1).map((l) => l.name),
      ),
    ),
  ).slice(0, 4);
  const active = filters.includes(language) ? language : "";
  return (
    <>
      {filters.length > 0 && (
        <div className="k-filters">
          {["", ...filters].map((f) => (
            <button
              type="button"
              key={f}
              aria-pressed={active === f}
              onClick={() => select(f)}
            >
              {f || all}
            </button>
          ))}
        </div>
      )}
      <ul key={active} className="k-repos">
        {items
          .filter((p) => !active || p.languages.some((l) => l.name === active))
          .map((p) => {
            const lang =
              p.languages.find((l) => l.name === active) ?? p.languages[0];
            return (
              <li key={p.href}>
                <Link href={p.href}>
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 20 20"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    fill="none"
                    aria-hidden
                  >
                    <path d="M3 16V4q0-2 2-2h11v16H5a2 2 0 0 1 0-4h11M6 5v5" />
                  </svg>
                  <span>{p.title}</span>
                  {lang && (
                    <small>
                      <i style={{ background: lang.color }} />
                      {lang.name}
                    </small>
                  )}
                  <span aria-hidden>→</span>
                </Link>
              </li>
            );
          })}
      </ul>
    </>
  );
}
