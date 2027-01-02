"use client";
import { useEffect, useRef, useState } from "react";
import { identify, downloadFirst } from "@/components/lab-media/media";
import Device from "./device";
import type { labels } from "./labels";

export default function Downloader({
  t,
  locale,
}: {
  locale: keyof typeof labels;
  t: typeof labels.en;
}) {
  const [raw, setRaw] = useState("");
  const [msg, say] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    file: File;
    url: string;
    share: boolean;
  } | null>(null);
  const current = useRef<AbortController | null>(null);
  const input = identify(raw);
  useEffect(() => () => current.current?.abort(), []);
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result.url);
    },
    [result],
  );
  function change(value: string) {
    current.current?.abort();
    current.current = null;
    setBusy(false);
    setResult(null);
    say("");
    setRaw(value);
  }
  async function readPage(file: File, ready: string, missing: string) {
    change("");
    const ctrl = (current.current = new AbortController());
    try {
      if (file.size > 2 * 1024 * 1024) throw Error();
      const text = await file.text();
      if (ctrl.signal.aborted) return;
      // Template contents stay inert and never enter the rendered document.
      const template = document.createElement("template");
      template.innerHTML = text;
      const urls = new Set<string>();
      for (const tag of template.content.querySelectorAll(
        'meta[name="og:video"],meta[property="og:video"]',
      )) {
        const url = tag.getAttribute("content") ?? "";
        const found = identify(url);
        if (
          url.length <= 8192 &&
          found?.kind === "direct" &&
          found.href === url
        )
          urls.add(url);
      }
      if (urls.size !== 1) throw Error();
      setRaw([...urls][0]);
      say(ready);
    } catch {
      if (!ctrl.signal.aborted) say(missing);
    }
  }
  async function check() {
    if (!input) return say(t.bad);
    const ctrl = (current.current = new AbortController());
    const timeout = setTimeout(() => ctrl.abort(), 90000);
    setBusy(true);
    try {
      const src = input.href;
      let sources = [src];
      if (input.kind !== "direct") {
        say(t.busy);
        const r = await fetch("/api/lab/media", {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: src,
          signal: ctrl.signal,
          credentials: "omit",
          cache: "no-store",
        });
        if (r.status === 429) throw Error("rate");
        if (r.status === 422 && (await r.json()).detail === "login_required")
          throw Error("login");
        if (!r.ok) throw Error("note");
        const { url, alternates = [] } = await r.json();
        sources = [url, ...alternates];
      }
      if (current.current !== ctrl) return;
      say(t.loading);
      const blob = await downloadFirst(sources, ctrl.signal);
      if (current.current !== ctrl) return;
      const file = new File([blob], "K-Lab-video.mp4", { type: "video/mp4" });
      setResult({
        file,
        url: URL.createObjectURL(file),
        share: !!navigator.canShare?.({ files: [file] }),
      });
      say("MP4 · " + (file.size / 1048576).toFixed(2) + " MiB");
    } catch (e) {
      if (current.current === ctrl)
        say(
          e instanceof Error && e.message === "limit"
            ? t.limit
            : e instanceof Error && e.message === "rate"
              ? t.rate
              : e instanceof Error && e.message === "login"
                ? t.login
                : t.fail,
        );
    } finally {
      clearTimeout(timeout);
      if (current.current === ctrl) setBusy(false);
    }
  }
  return (
    <section className="kl-media">
      <small>
        04　/　
        {input
          ? {
              note: "RedNote",
              douyin: "Douyin",
              tiktok: "TikTok",
              direct: "MP4",
            }[input.kind]
          : "Media"}
        　·　MP4 ≤ 50 MiB
      </small>
      <label>
        {t.name}
        <textarea
          style={{ height: "9rem" }}
          value={raw}
          maxLength={8192}
          autoCapitalize="off"
          spellCheck={false}
          placeholder={t.hint}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      <div className="kl-bar">
        {result ? (
          <>
            <a
              className="kl-save"
              href={result.url}
              download={result.file.name}
            >
              {t.save} ↓
            </a>
            {result.share && (
              <button
                onClick={async () => {
                  try {
                    await navigator.share({ files: [result.file] });
                  } catch (e) {
                    if (!(e instanceof Error && e.name === "AbortError"))
                      say(t.fallback);
                  }
                }}
              >
                {t.share} ↗
              </button>
            )}
          </>
        ) : (
          <button
            className="kl-primary"
            disabled={busy || !raw.trim()}
            onClick={check}
          >
            {t.check} ↗
          </button>
        )}
        <button onClick={() => change("")}>{t.clear}</button>
        {input && input.kind !== "direct" && (
          <a href={input.href} target="_blank" rel="noopener noreferrer">
            {t.open} ↗
          </a>
        )}
      </div>
      <div role="status" aria-live="polite" aria-busy={busy}>
        {msg}
      </div>
      {(!input || input.kind === "note") && (
        <Device locale={locale} readPage={readPage} />
      )}
      <p>{t.info}</p>
    </section>
  );
}
