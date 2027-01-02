"use client";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/i18n/config";
const api = "/api/owner/lab/media";
type Stats = {
  configured: boolean;
  managed: boolean;
  day: number;
  month: number;
  dayLimit: number;
  monthLimit: number;
  resolved: number;
};
const messages = {
  "zh-Hant": [
    "今日",
    "本月",
    "解析成功",
    "已設定",
    "未設定",
    "儲存",
    "移除",
    "更新失敗，請重試。",
    "由伺服器管理",
    "移除 TikHub 金鑰？",
    "以香港時間計算請求次數，實際費用以 TikHub 帳單為準。",
  ],
  "zh-Hans": [
    "今日",
    "本月",
    "解析成功",
    "已设置",
    "未设置",
    "保存",
    "移除",
    "更新失败，请重试。",
    "由服务器管理",
    "移除 TikHub 密钥？",
    "按香港时间统计请求次数，实际费用以 TikHub 账单为准。",
  ],
  en: [
    "Today",
    "Month",
    "Resolved",
    "Configured",
    "Not configured",
    "Save",
    "Remove",
    "Request failed. Try again.",
    "Server managed",
    "Remove TikHub key?",
    "Requests counted in Hong Kong time. Check TikHub for actual charges.",
  ],
};
async function request(method: string, body?: string) {
  const r = await fetch(api, {
    method,
    body,
    credentials: "same-origin",
    cache: "no-store",
    headers: body ? { "Content-Type": "text/plain" } : {},
  });
  if (!r.ok) throw Error();
  return (await r.json()) as Stats;
}
export function MediaSettings({
  locale,
  expanded,
}: {
  locale: Locale;
  expanded: boolean;
}) {
  const [
    today,
    month,
    ok,
    on,
    off,
    save,
    remove,
    error,
    managed,
    confirmRemove,
    help,
  ] = messages[locale];
  const [stats, setStats] = useState<Stats | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    request("GET")
      .then((data) => {
        if (active) setStats(data);
      })
      .catch(() => {
        if (active) setStatus(error);
      });
    return () => {
      active = false;
    };
  }, [error]);
  async function update(method: string) {
    if (busy) return;
    if (method === "DELETE" && !window.confirm(confirmRemove)) return;
    setBusy(true);
    setStatus("");
    try {
      const data = await request(
        method,
        method === "PUT" ? input.current?.value.trim() : undefined,
      );
      if (input.current) input.current.value = "";
      setStats(data);
      setStatus(data.configured ? on : off);
    } catch {
      setStatus(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="lg:col-span-2 glass p-5 rounded-xl" open={expanded}>
      <summary className="cursor-pointer font-semibold">
        K.Lab · TikHub　{stats ? (stats.configured ? on : off) : "…"}
      </summary>
      {stats && (
        <>
          <p className="my-3 text-sm">
            {today} {stats.day}/{stats.dayLimit}　{month} {stats.month}/
            {stats.monthLimit}　{ok} {stats.resolved}
          </p>
          <p className="mb-3 text-sm">{help}</p>
          {stats.managed ? (
            <p>{managed}</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void update("PUT");
              }}
            >
              <input
                ref={input}
                type="password"
                className="field"
                aria-label="TikHub API Key"
                placeholder="TikHub API Key"
                autoComplete="new-password"
                minLength={20}
                maxLength={512}
                required
              />
              <div className="mt-3 flex gap-4">
                <button className="btn-cta" type="submit" disabled={busy}>
                  {busy ? "…" : save}
                </button>
                {stats.configured && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void update("DELETE")}
                  >
                    {remove}
                  </button>
                )}
              </div>
            </form>
          )}
        </>
      )}
      <div role="status">{status}</div>
    </details>
  );
}
