"use client";
import { useState, useRef, useEffect, useSyncExternalStore } from "react";
import type { Labels } from "../copy";
import { makeSilk } from "./silk";

const initial = { flow: 45, fold: 48, light: 77, portrait: false };
const query = "(prefers-reduced-motion: reduce)";
function listen(change: () => void) {
  const media = matchMedia(query);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
export default function Studio({ t }: { t: Labels }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [params, set] = useState(initial);
  const reduce = useSyncExternalStore(
    listen,
    () => matchMedia(query).matches,
    () => true,
  );
  const [override, play] = useState<boolean | null>(null);
  const playing = override ?? !reduce;
  const [status, say] = useState("");
  const engine = useRef<ReturnType<typeof makeSilk>>(null);
  const clock = useRef(0);
  const [revision, retry] = useState(0);
  useEffect(() => {
    const el = canvas.current!;
    const instance = makeSilk(el);
    engine.current = instance;
    const lost = (e: Event) => {
      e.preventDefault();
      engine.current = null;
      say(t.unsupported);
    };
    const restored = () => {
      retry((n) => n + 1);
      say("");
    };
    el.addEventListener("webglcontextlost", lost);
    el.addEventListener("webglcontextrestored", restored);
    const fail = instance ? 0 : requestAnimationFrame(() => say(t.unsupported));
    return () => {
      cancelAnimationFrame(fail);
      instance?.dispose();
      engine.current = null;
      el.removeEventListener("webglcontextlost", lost);
      el.removeEventListener("webglcontextrestored", restored);
    };
  }, [t.unsupported, revision]);
  useEffect(() => {
    const el = canvas.current!;
    let visible = false,
      frame = 0,
      last = 0;
    function tick(now: number) {
      if (!visible || document.hidden || !engine.current) return;
      if (!last || now - last >= 32) {
        if (last)
          clock.current += (Math.min(100, now - last) * params.flow) / 50000;
        last = now;
        const scale = Math.min(
          1.5,
          devicePixelRatio,
          1100 / Math.max(el.clientWidth, el.clientHeight),
        );
        engine.current.draw(
          Math.round(el.clientWidth * scale),
          Math.round(el.clientHeight * scale),
          clock.current,
          params.fold,
          params.light,
        );
      }
      if (playing && params.flow) frame = requestAnimationFrame(tick);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      last = 0;
      if (visible && !document.hidden) frame = requestAnimationFrame(tick);
    }
    const resize = new ResizeObserver(refresh);
    const view = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    });
    resize.observe(el);
    view.observe(el);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      view.disconnect();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [playing, params, revision]);
  function save() {
    const el = canvas.current!;
    if (!engine.current) return say(t.unsupported);
    const { width, height } = el;
    const draw = (w: number, h: number) =>
      engine.current?.draw(w, h, clock.current, params.fold, params.light);
    draw(params.portrait ? 1080 : 1920, params.portrait ? 1920 : 1080);
    el.toBlob((blob) => {
      if (!blob) return say(t.failed);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "silk.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    });
    draw(width, height);
  }
  return (
    <div className="kl-grid">
      <div className="kl-stage">
        <canvas
          aria-label={t.shader}
          ref={canvas}
          className={params.portrait ? "kl-portrait" : "kl-wide"}
        />
      </div>
      <div>
        <small>001　/　{t.shader}</small>
        {(["flow", "fold", "light"] as const).map((key) => (
          <label key={key}>
            {t[key]}
            <output>{params[key]}</output>
            <input
              type="range"
              value={params[key]}
              onChange={(e) =>
                set({ ...params, [key]: Number(e.target.value) })
              }
            />
          </label>
        ))}
        <div className="kl-bar">
          <button onClick={() => play(!playing)}>
            {playing ? t.pause : t.play}
          </button>
          <button
            onClick={() => {
              clock.current = 0;
              set({ ...initial });
              play(null);
            }}
          >
            {t.reset}
          </button>
        </div>
        <div className="kl-bar">
          <select
            aria-label={t.ratio}
            value={Number(params.portrait)}
            onChange={(e) =>
              set({ ...params, portrait: e.target.value === "1" })
            }
          >
            <option value="0">16:9</option>
            <option value="1">9:16</option>
          </select>
          <button className="kl-primary" onClick={save}>
            {t.download} ↓
          </button>
        </div>
        <p role="status">{status}</p>
      </div>
    </div>
  );
}
