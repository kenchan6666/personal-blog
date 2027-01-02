"use client";

import { useEffect, useRef, useState } from "react";

export function Mascot({ locale }: { locale: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(0);
  const [phase, setPhase] = useState(0);
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const node = frame.current;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting && entry.boundingClientRect.bottom <= 0) {
          setSmall(true);
        } else if (entry.intersectionRatio >= 0.1) {
          setSmall(false);
        }
      },
      { threshold: [0, 0.1] },
    );
    if (node) observer.observe(node);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer.current);
    };
  }, []);
  function resetAfter(ms: number) {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPhase(0), ms);
  }
  function tap() {
    if (phase === 3) return;
    setPhase(phase + 1);
    resetAfter(phase === 2 ? 15000 : 1350);
  }
  const label =
    locale === "en"
      ? "Tap the frog three times to make it laugh"
      : locale === "zh-Hans"
        ? "连点三下逗奶蛙笑"
        : "連點三下逗奶蛙笑";
  // Keep the portrait in the document flow. Only the corner copy moves,
  // so a scroll reversal can interrupt the transition without a layout jump.
  const portrait = (docked: boolean) => (
    <button
      type="button"
      aria-label={label}
      className={docked ? "k-pet is-small" : "k-pet"}
      inert={docked !== small}
      data-visible={docked === small}
      data-phase={phase}
      onClick={tap}
    >
      <span aria-hidden>{["", "?", "!", ""][phase]}</span>
      {/* Native WebP preserves transparency and plays once. Only load the clip on demand. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt=""
        width="360"
        height="424"
        src={phase === 3 ? "/frog-laugh.webp" : "/frog.webp"}
        onLoad={(event) => {
          if (!docked && event.currentTarget.src.endsWith("/frog-laugh.webp"))
            resetAfter(6250);
        }}
        onError={() => setPhase(0)}
      />
    </button>
  );
  return (
    <div ref={frame} className="k-art">
      <svg
        className="k-orbit"
        viewBox="0 0 440 300"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        aria-hidden
      >
        <g transform="rotate(-30 220 160)">
          <ellipse cx="220" cy="160" rx="184" ry="57" />
          <circle cx="36" cy="160" r="5" fill="currentColor" />
        </g>
        {phase !== 3 && (
          <path
            transform="translate(379.35 68)"
            d="M0 -16v32m-16-16h32m-27-11 22 22m0-22-22 22"
            strokeWidth="3"
          />
        )}
      </svg>
      {portrait(false)}
      {portrait(true)}
    </div>
  );
}
