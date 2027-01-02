"use client";
import { useState } from "react";
import type { Labels } from "../copy";
import { Orbit } from "./orbit";
import { cloud, project } from "./cloud";
import { Mountain } from "./mountain";
import { defaults, controls, render, type Scene } from "./model";

export default function Terrain({ t, initial }: { t: Labels; initial: Scene }) {
  const [scene, set] = useState(initial);
  const [message, say] = useState("");
  function update(change: Partial<Scene>) {
    say("");
    set({ ...scene, ...change });
  }
  async function share() {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set("v", String(scene.version));
    Object.entries(scene)
      .filter(([k]) => k !== "version")
      .forEach(([k, v]) => url.searchParams.set(k, String(v)));
    try {
      await navigator.clipboard.writeText(url.href);
      say(t.done);
    } catch {
      say(url.href);
    }
  }
  function save() {
    const c = document.createElement("canvas");
    c.width = scene.portrait ? 1080 : 1920;
    c.height = scene.portrait ? 1920 : 1080;
    if (
      !(scene.version === 3
        ? project(c, scene, cloud(scene.seed, scene.rough, scene.density))
        : render(c, scene))
    )
      return say(t.failed);
    c.toBlob((blob) => {
      if (!blob) return say(t.failed);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "terrain-" + scene.seed + ".png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    });
  }
  return (
    <div className="kl-grid">
      <div className="kl-stage">
        {scene.version === 3 ? (
          <Orbit scene={scene} t={t} update={update} />
        ) : (
          <Mountain scene={scene} />
        )}
      </div>
      <div>
        <small>SEED　{String(scene.seed).padStart(4, "0")}</small>
        {controls.map((key) => (
          <label key={key}>
            {t[key]}
            <output>{scene[key]}</output>
            <input
              type="range"
              min={key === "rough" ? 0 : 20}
              max={key === "elevation" ? 90 : 100}
              value={scene[key]}
              onChange={(e) => update({ [key]: Number(e.target.value) })}
            />
          </label>
        ))}
        {scene.version >= 2 && (
          <div className="kl-bar">
            {t.colors.map((name, index) => (
              <button
                className="kl-swatch"
                key={name}
                aria-pressed={index === scene.palette}
                onClick={() => update({ palette: index })}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <div className="kl-bar">
          <button
            onClick={() => update({ seed: Math.floor(Math.random() * 10000) })}
          >
            {t.shuffle}
          </button>
          <button onClick={() => update(defaults)}>{t.reset}</button>
        </div>
        <div className="kl-bar">
          <select
            aria-label={t.ratio}
            value={scene.portrait}
            onChange={(e) => update({ portrait: Number(e.target.value) })}
          >
            <option value="0">16:9</option>
            <option value="1">9:16</option>
          </select>
          <button className="kl-primary" onClick={save}>
            {t.download} ↓
          </button>
        </div>
        <button className="kl-share" onClick={share}>
          {t.share}
        </button>
        <p role="status">{message}</p>
      </div>
    </div>
  );
}
