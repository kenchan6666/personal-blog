export const camera = { yaw: 333, pitch: 23, zoom: 100 };
export const defaults = {
  ...camera,
  seed: 522,
  elevation: 62,
  rough: 45,
  density: 75,
  portrait: 0,
  palette: 0,
  version: 3,
};
export type Scene = typeof defaults;
export const controls = ["elevation", "rough", "density"] as const;
export function sceneFrom(
  params: Record<string, string | string[] | undefined>,
): Scene {
  const scene = { ...defaults };
  if (params.v !== "1" && params.v !== "2" && params.v !== "3") return scene;
  scene.version = Number(params.v);
  for (const key of Object.keys(scene) as (keyof Scene)[]) {
    if (key === "version" || (scene.version === 1 && key === "palette"))
      continue;
    const raw = params[key];
    if (typeof raw !== "string" || !/^\d{1,4}$/.test(raw)) continue;
    if (key === "yaw" || key === "pitch" || key === "zoom") {
      if (
        scene.version === 3 &&
        +raw >= (key === "zoom" ? 55 : key === "pitch" ? 5 : 0) &&
        +raw <= (key === "zoom" ? 220 : key === "pitch" ? 89 : 359)
      )
        scene[key] = +raw;
      continue;
    }
    const min = key === "elevation" || key === "density" ? 20 : 0;
    const max =
      key === "palette"
        ? 2
        : key === "seed"
          ? 9999
          : key === "portrait"
            ? 1
            : key === "elevation"
              ? 90
              : 100;
    if (+raw >= min && +raw <= max) scene[key] = +raw;
  }
  return scene;
}
function legacy(canvas: HTMLCanvasElement, scene: Scene, cover = false) {
  const { seed, elevation, rough, density } = scene;
  const w = canvas.width,
    h = canvas.height,
    g = canvas.getContext("2d");
  if (!g) return false;
  g.clearRect(0, 0, w, h);
  if (!cover) {
    g.fillStyle = "#eff3ff";
    g.fillRect(0, 0, w, h);
  }
  let n = seed + 1;
  const random = () =>
    (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
  const m = 65 + density * 2,
    r = Math.min(w, h) * 0.004;
  const { sin } = Math;
  g.fillStyle = cover ? getComputedStyle(canvas).color : "#1b41e3";
  for (let j = 0; j < 125; j++) {
    const t = j / 125;
    g.globalAlpha = 0.16 + 0.72 * t;
    for (let i = 0; i < m; i++) {
      const x = (i + random() * 0.7) / m,
        a = x * 8 + t * 2 + seed * 0.17;
      const height =
        0.44 +
        0.22 * sin(a) +
        0.16 * sin(1.8 * a + t * 3) +
        (rough / 100) *
          (0.17 * sin(4 * a - t * 4) +
            0.06 * sin(9 * a + t * 7) +
            0.035 * sin(17 * a));
      const y =
        0.56 +
        0.42 * t -
        (elevation / 100) *
          height *
          (cover ? sin(Math.PI * x) ** 0.65 : 1) *
          (0.65 + 0.35 * sin(t * 3)) +
        0.008 * random();
      g.fillRect(x * w, y * h, r, r);
    }
  }
  return true;
}

// Paper, mineral pigment and a contrasting sun. Keep v1 links reproducible.
export const palettes = [
  ["#f7f6ef", "#163dc5", "#f65b36"],
  ["#f3efe3", "#10514b", "#cd5233"],
  ["#101934", "#aacfff", "#ffe2a3"],
];
export function render(canvas: HTMLCanvasElement, scene: Scene, cover = false) {
  if (scene.version === 1) return legacy(canvas, scene, cover);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  const { seed, density, elevation, rough } = scene;
  const w = canvas.width,
    h = canvas.height;
  if (!w || !h) return false;
  const [paper, pigment, sun] = palettes[scene.palette];
  const ink = cover ? getComputedStyle(canvas).color : pigment;
  const bg = cover
    ? getComputedStyle(canvas).getPropertyValue("--paper").trim()
    : paper;
  ctx.globalAlpha = 1;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const { sin, cos, PI, exp } = Math;
  let state = seed;
  const random = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const radius = Math.min(w, h) * 0.044;
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(0.73 * w, 0.145 * h, radius, 0, 2 * PI);
  ctx.fill();
  const count = Math.round(5500 + density * 100);
  const size = Math.min(w, h) * 0.0035;
  for (let layer = 0; layer < 5; layer++) {
    // Independent ridge phases prevent changes to density from shifting the peaks.
    const phase = seed * 0.217 + layer * 4.6;
    const summit = [0.64, 0.36, 0.57, 0.18, 0.89][layer] + 0.09 * sin(phase);
    const base = 0.48 + layer * 0.121;
    const ridge = (x: number) => {
      const a = x * 9 + phase;
      const detail =
        0.08 * sin(a * 3.7) +
        0.042 * cos(a * 8) +
        0.018 * sin(a * 18) +
        0.01 * sin(a * 37);
      const peak = exp(-((x - summit) ** 2) * 15);
      return (
        base -
        ((0.08 +
          0.32 * peak +
          0.072 * sin(a) +
          0.04 * sin(2.3 * a) +
          rough * 0.012 * detail) *
          elevation) /
          80
      );
    };
    // Erase the previous slope under the new ridge, leaving mist in the valleys.
    const cols = 800;
    const profile = Array.from({ length: cols + 1 }, (_, i) => ridge(i / cols));
    ctx.beginPath();
    ctx.moveTo(0, h);
    profile.forEach((y, i) => ctx.lineTo((i * w) / cols, y * h));
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = bg;
    ctx.globalAlpha = 1;
    ctx.fill();
    ctx.fillStyle = ink;
    for (let i = 0; i < count; i++) {
      const x = random(),
        u = x * cols,
        j = Math.floor(u);
      const top = profile[j] + (profile[j + 1] - profile[j]) * (u - j);
      const depth = random() ** 1.65;
      const y = top + depth * (base + 0.1 - top) + 0.004 * (random() - 0.5);
      const slope = sin(45 * x + 13 * y + phase + 1.4 * sin(16 * x + phase));
      const fade = cover
        ? Math.min(1, Math.min(x, 1 - x) * 12) * Math.min(1, (1 - y) * 10)
        : 1;
      if (fade <= 0) continue;
      ctx.globalAlpha =
        (0.19 + layer * 0.18) *
        (1 - depth) ** 1.6 *
        (0.76 + 0.24 * slope) *
        fade;
      const r = size * (0.6 + random() * 0.8);
      ctx.fillRect(x * w, y * h, r, r);
    }
  }
  ctx.globalAlpha = 1;
  return true;
}
