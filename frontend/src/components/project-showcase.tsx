"use client";

import { useState, type ReactNode } from "react";
import type { Locale } from "@/i18n/config";

const scenarios = {
  "zh-Hant": {
    label: "模擬對話",
    options: [
      [
        "營業時間",
        "你哋星期六開唔開？",
        "知識庫 · 自動回覆",
        "星期六上午十點至下午六點營業，星期日休息。",
      ],
      [
        "上門報價",
        "可以安排上門報價嗎？",
        "需要跟進 · 轉交客服",
        "已轉交客服，同事會跟你確認地址和可預約的時間。",
      ],
    ],
  },
  "zh-Hans": {
    label: "模拟对话",
    options: [
      [
        "营业时间",
        "周六营业吗？",
        "知识库 · 自动回复",
        "周六上午十点至下午六点营业，周日休息。",
      ],
      [
        "上门报价",
        "可以安排上门报价吗？",
        "需要跟进 · 转交客服",
        "已转交客服，同事会跟你确认地址和可预约的时间。",
      ],
    ],
  },
  en: {
    label: "Simulated chat",
    options: [
      [
        "Opening hours",
        "Are you open on Saturdays?",
        "Knowledge base · Automatic reply",
        "We're open 10 am to 6 pm on Saturdays and closed on Sundays.",
      ],
      [
        "On-site quote",
        "Can someone visit to give me a quote?",
        "Follow-up · Human handoff",
        "A colleague will confirm the address and available times with you.",
      ],
    ],
  },
};

export function CustomerDemo({ locale }: { locale: Locale }) {
  const [index, setIndex] = useState(0);
  const { label, options } = scenarios[locale];
  const [, question, mode, reply] = options[index];
  return (
    <section className="k-demo" aria-label={label}>
      <small>
        WhatsApp · {label} / 0{index + 1}
      </small>
      <div aria-live="polite">
        <div className="k-thread" key={index}>
          <p>{question}</p>
          <small>{mode}</small>
          <p>{reply}</p>
        </div>
      </div>
      <div className="k-choices">
        {options.map(([name], i) => (
          <button
            type="button"
            key={name}
            aria-pressed={index === i}
            onClick={() => setIndex(i)}
          >
            {name}
          </button>
        ))}
      </div>
    </section>
  );
}

export function ProjectShowcase({
  about,
  source,
  url,
  children,
  browser,
}: {
  about: string;
  source: string;
  url: string;
  children: ReactNode;
  browser: ReactNode;
}) {
  const [code, setCode] = useState(false);
  return (
    <div className="k-showcase">
      <div className="k-switch">
        <button
          type="button"
          aria-pressed={!code}
          onClick={() => setCode(false)}
        >
          {about}
        </button>
        <button type="button" aria-pressed={code} onClick={() => setCode(true)}>
          {source}
        </button>
        <a href={url} target="_blank" rel="noreferrer">
          GitHub ↗
        </a>
      </div>
      <div className="k-pane" hidden={code}>
        {children}
      </div>
      <div className="k-pane" hidden={!code}>
        {browser}
      </div>
    </div>
  );
}
