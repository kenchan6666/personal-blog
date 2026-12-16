"use client";

import { useState } from "react";
import { mediaSrcSet, mediaVariant } from "@/lib/content-image";
import { mediaUrl, type HeroVisual as HeroVisualConfig } from "@/lib/api";

type Props = {
  visual?: HeroVisualConfig | null;
  alt?: string;
};

/** Mascot / photo sitting on a frosted disc with a soft warm glow behind it. */
export function HeroVisual({ visual, alt = "" }: Props) {
  const raw = visual?.url ? mediaUrl(visual.url) : "";
  const [failed, setFailed] = useState(false);
  const src = raw ? (failed ? raw : mediaVariant(raw, 768)) : "";
  const srcSet = raw && !failed ? mediaSrcSet(raw) : undefined;
  const scale = Math.min(1.25, Math.max(1, (visual?.scale || 100) / 100));
  const blur = Math.max(0, visual?.blur || 0);

  return (
    <div className="hero-stage">
      <span className="hero-stage-glow" aria-hidden />
      <span className="hero-stage-disc" aria-hidden />
      {src ? (
        <div
          className="hero-stage-figure"
          style={{
            filter: blur ? `blur(${blur}px)` : undefined,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            srcSet={srcSet}
            sizes="(min-width: 900px) 340px, 230px"
            alt={alt}
            width={340}
            height={340}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            onError={() => setFailed(true)}
            className="hero-stage-img"
            style={scale > 1 ? { transform: `scale(${scale})` } : undefined}
          />
        </div>
      ) : null}
    </div>
  );
}
