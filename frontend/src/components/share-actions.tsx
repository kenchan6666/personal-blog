"use client";

import { useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { renderShareCardBlob } from "@/lib/share-card";

type Props = {
  title: string;
  summary?: string;
  kicker: string;
  meta?: string;
  brand: string;
  slug: string;
  labels: Dictionary["share"];
};

export function ShareActions({
  title,
  summary = "",
  kicker,
  meta = "",
  brand,
  slug,
  labels,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [rendering, setRendering] = useState(false);

  async function onCopyLink() {
    const href = window.location.href;
    try {
      await navigator.clipboard.writeText(href);
    } catch {
      const helper = document.createElement("textarea");
      helper.value = href;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      document.execCommand("copy");
      helper.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  async function onShareCard() {
    if (rendering) return;
    setRendering(true);
    try {
      const dark =
        document.documentElement.getAttribute("data-theme") === "dark";
      const blob = await renderShareCardBlob({
        brand,
        kicker,
        title,
        summary,
        meta,
        domain: window.location.host || "kenchan0522.blog",
        dark,
      });
      const safeName = `${slug.replace(/[^a-zA-Z0-9_-]+/g, "-") || "share"}-card.png`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = safeName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } finally {
      setRendering(false);
    }
  }

  return (
    <div className="share-actions" role="group" aria-label={labels.card}>
      <button
        type="button"
        className={`share-action-btn${copied ? " is-done" : ""}`}
        onClick={() => void onCopyLink()}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {copied ? (
            <path d="M20 6 9 17l-5-5" />
          ) : (
            <>
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </>
          )}
        </svg>
        <span>{copied ? labels.copied : labels.copyLink}</span>
      </button>
      <button
        type="button"
        className="share-action-btn"
        disabled={rendering}
        onClick={() => void onShareCard()}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M7 9h10" />
          <path d="M7 13h6" />
        </svg>
        <span>{rendering ? labels.generating : labels.card}</span>
      </button>
    </div>
  );
}
