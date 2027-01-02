"use client";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { camera, type Scene } from "./model";
import { cloud, project, clamp, turn } from "./cloud";
import type { Labels } from "../copy";

type Point = { x: number; y: number };
export function Orbit({
  scene,
  t,
  update,
}: {
  scene: Scene;
  t: Labels;
  update: (change: Partial<Scene>) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, Point>());
  // Pointer events from both fingers may arrive before React paints a frame.
  // Accumulate sub-degree movements and both halves of a pinch synchronously.
  const gesture = useRef({ ...camera });
  const [active, activate] = useState(false);
  const [spin, rotate] = useState(false);
  const { seed, rough, density } = scene;
  const geometry = useMemo(
    () => cloud(seed, rough, density),
    [seed, rough, density],
  );
  const latest = useRef({ scene, update });
  useEffect(() => {
    latest.current = { scene, update };
  }, [scene, update]);
  useEffect(() => {
    const el = canvas.current!;
    function paint() {
      const d = Math.min(
        2,
        devicePixelRatio,
        1250 / Math.max(el.clientWidth, el.clientHeight),
      );
      const w = Math.round(el.clientWidth * d),
        h = Math.round(el.clientHeight * d);
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      project(el, scene, geometry);
    }
    const frame = requestAnimationFrame(paint);
    window.addEventListener("resize", paint);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", paint);
    };
  }, [geometry, scene]);
  useEffect(() => {
    const el = canvas.current!;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey) return;
      e.preventDefault();
      rotate(false);
      const { scene, update } = latest.current;
      update({ zoom: clamp(scene.zoom - Math.sign(e.deltaY) * 6, 55, 220) });
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    if (!spin) return;
    let frame = 0,
      last = 0,
      visible = false;
    function tick(now: number) {
      if (!visible || document.hidden) return;
      if (now - last >= 48) {
        const { scene, update } = latest.current;
        update({ yaw: turn(scene.yaw + 1) });
        last = now;
      }
      frame = requestAnimationFrame(tick);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      if (visible && !document.hidden) frame = requestAnimationFrame(tick);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    });
    observer.observe(canvas.current!);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [spin]);
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || pointers.current.size >= 2) return;
    if (!pointers.current.size)
      gesture.current = {
        yaw: scene.yaw,
        pitch: scene.pitch,
        zoom: scene.zoom,
      };
    rotate(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function end(e: PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(e.pointerId);
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const map = pointers.current,
      prev = map.get(e.pointerId);
    if (!prev) return;
    const current = { x: e.clientX, y: e.clientY };
    const other = [...map.values()].find((p) => p !== prev);
    if (other) {
      const distance = (p: Point) => Math.hypot(p.x - other.x, p.y - other.y);
      if (distance(prev) > 1) {
        gesture.current.zoom = clamp(
          (gesture.current.zoom * distance(current)) / distance(prev),
          55,
          220,
        );
        update({ zoom: Math.round(gesture.current.zoom) });
      }
    } else {
      const dx = ((current.x - prev.x) * 220) / e.currentTarget.clientWidth;
      const dy = ((current.y - prev.y) * 105) / e.currentTarget.clientHeight;
      const g = gesture.current;
      g.yaw = turn(g.yaw - dx);
      g.pitch = clamp(g.pitch + dy, 5, 89);
      update({ yaw: turn(Math.round(g.yaw)), pitch: Math.round(g.pitch) });
    }
    map.set(e.pointerId, current);
  }
  return (
    <div className="kl-orbit">
      <canvas
        ref={canvas}
        className={
          (scene.portrait ? "kl-portrait" : "kl-wide") +
          (active ? " is-active" : "")
        }
        tabIndex={0}
        aria-label={t.orbit}
        onPointerDown={start}
        onPointerMove={move}
        onPointerCancel={end}
        onPointerUp={end}
        onLostPointerCapture={end}
        onKeyDown={(e) => {
          const keys: Record<string, Partial<Scene>> = {
            ArrowLeft: { yaw: turn(scene.yaw - 5) },
            ArrowRight: { yaw: turn(scene.yaw + 5) },
            ArrowUp: { pitch: Math.min(89, scene.pitch + 5) },
            ArrowDown: { pitch: Math.max(5, scene.pitch - 5) },
            "+": { zoom: Math.min(220, scene.zoom + 5) },
            "-": { zoom: Math.max(55, scene.zoom - 5) },
            Home: camera,
          };
          if (keys[e.key]) {
            e.preventDefault();
            rotate(false);
            update(keys[e.key]);
          }
        }}
      />
      <div className="kl-angle">
        <small>
          {scene.yaw}°　/　{scene.pitch}°
        </small>
        <small>{scene.zoom}%</small>
      </div>
      <div className="kl-bar">
        <button
          type="button"
          className="kl-touch"
          aria-pressed={active}
          onClick={() => activate(!active)}
        >
          {active ? t.exit : t.enter}
        </button>
        <button aria-pressed={spin} onClick={() => rotate(!spin)}>
          {spin ? t.pause : t.spin}
        </button>
        <button
          onClick={() => {
            rotate(false);
            update(camera);
          }}
        >
          {t.view}
        </button>
        {[-1, 1].map((d) => (
          <button
            key={d}
            aria-label={t.zoom + (d < 0 ? " −" : " +")}
            onClick={() =>
              update({ zoom: clamp(scene.zoom + d * 10, 55, 220) })
            }
          >
            {d < 0 ? "−" : "+"}
          </button>
        ))}
      </div>
      <p>{t.orbit}</p>
    </div>
  );
}
