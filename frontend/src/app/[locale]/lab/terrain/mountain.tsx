"use client";
import { useEffect, useRef } from "react";
import { defaults, render, type Scene } from "./model";

export function Mountain({ scene }: { scene?: Scene }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const draw = () => {
      const d = Math.min(devicePixelRatio, 2);
      canvas.width = canvas.clientWidth * d;
      canvas.height = canvas.clientHeight * d;
      render(canvas, scene ?? defaults, !scene);
    };
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => {
      resize.disconnect();
      theme.disconnect();
    };
  }, [scene]);
  return (
    <canvas
      aria-hidden
      ref={ref}
      className={
        !scene ? "kl-cover" : scene.portrait ? "kl-portrait" : "kl-wide"
      }
    />
  );
}
