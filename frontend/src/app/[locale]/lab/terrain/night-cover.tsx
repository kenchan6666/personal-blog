"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cloud, project, turn } from "./cloud";
import { defaults } from "./model";
import type { Labels } from "../copy";

const motion = "(prefers-reduced-motion: reduce)";
function subscribe(change: () => void) {
  const query = matchMedia(motion);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}
export default function NightCover({ href, t }: { href: string; t: Labels }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const yaw = useRef(defaults.yaw);
  const reduce = useSyncExternalStore(
    subscribe,
    () => matchMedia(motion).matches,
    () => true,
  );
  const [override, setOverride] = useState<boolean | null>(null);
  const playing = override ?? !reduce;
  useEffect(() => {
    const el = canvas.current!;
    const scene = { ...defaults, palette: 2, density: 27 };
    const geometry = cloud(scene.seed, scene.rough, scene.density);
    let visible = false,
      frame = 0,
      last = 0;
    function tick(now: number) {
      if (!visible || document.hidden) return;
      if (!last || now - last >= 60) {
        if (last)
          yaw.current = turn(yaw.current + Math.min(now - last, 150) * 0.007);
        last = now;
        scene.yaw = yaw.current;
        project(el, scene, geometry);
      }
      if (playing) frame = requestAnimationFrame(tick);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      last = 0;
      if (!visible || document.hidden) return;
      const width = Math.round(
        Math.min(880, el.clientWidth * devicePixelRatio),
      );
      if (el.width !== width) {
        el.width = width;
        el.height = Math.round((width * 9) / 16);
      }
      frame = requestAnimationFrame(tick);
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
  }, [playing]);
  return (
    <div className="kl-night">
      <Link prefetch={false} href={href} aria-label={t.terrain}>
        <canvas ref={canvas} width={640} height={360} aria-hidden />
      </Link>
      <button
        type="button"
        onClick={() => setOverride(!playing)}
        aria-label={playing ? t.pause : t.play}
      >
        {playing ? "Ⅱ" : "▶"}
      </button>
    </div>
  );
}
