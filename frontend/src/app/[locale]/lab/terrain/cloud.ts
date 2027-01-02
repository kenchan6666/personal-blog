import { palettes, type Scene } from "./model";

const { sin, cos, exp, abs, max, min, PI } = Math;
export const clamp = (v: number, a: number, b: number) => max(a, min(b, v));
export const turn = (degrees: number) => ((degrees % 360) + 360) % 360;

// World-space points. Moving the camera never samples the terrain again.
export function cloud(seed: number, rough: number, density: number) {
  let state = seed;
  const random = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const phase = Array.from({ length: 10 }, () => random() * PI * 2);
  const count = 100 + density * 2;
  const points = new Float32Array(count * count * 4);
  let k = 0;
  for (let j = 0; j < count; j++) {
    for (let i = 0; i < count; i++) {
      const x = ((i + 0.31 * random()) / count) * 2 - 1,
        z = ((j + 0.31 * random()) / count) * 2 - 1;
      const r = x * x + z * z;
      const a = x + 0.13 * sin(z * 6 + phase[0]),
        b = z + 0.12 * sin(x * 5 + phase[1]);
      let ridges = 0;
      for (let o = 0; o < 4; o++) {
        const f = 5 * 2.13 ** o;
        const n =
          sin(f * a + phase[o * 2 + 2]) * 0.55 +
          cos(f * b + phase[o * 2 + 3]) * 0.45;
        ridges += (1 - abs(n)) ** 2 * 0.49 ** o;
      }
      const envelope = exp(-2.75 * (x * x + 1.9 * z * z));
      const y =
        (0.51 +
          rough * 0.008 * (ridges - 0.58) +
          0.22 * sin(9 * a + phase[0]) +
          0.14 * cos(b * 11 + phase[1])) *
        envelope;
      points[k++] = x;
      points[k++] = max(0, y);
      points[k++] = z;
      points[k++] = clamp((1 - r) * 1.7, 0, 1) * (0.72 + random() * 0.28);
    }
  }
  return { points, count };
}

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
export function project(
  canvas: HTMLCanvasElement,
  scene: Scene,
  geometry: ReturnType<typeof cloud>,
) {
  const { width: w, height: h } = canvas,
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !w || !h) return false;
  const [paper, ink, sun] = palettes[scene.palette];
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(w * 0.76, h * 0.15, min(w, h) * 0.043, 0, PI * 2);
  ctx.fill();
  const image = ctx.getImageData(0, 0, w, h),
    data = image.data;
  const [red, green, blue] = rgb(ink);
  const { points, count } = geometry;
  const yaw = (scene.yaw * PI) / 180,
    tilt = (scene.pitch * PI) / 180;
  const c = cos(yaw),
    s = sin(yaw),
    up = cos(tilt),
    down = sin(tilt);
  const scale = (min(w * 0.46, h * (0.78 - 0.36 * down)) * scene.zoom) / 100;
  const radius = clamp((scale / count) * 0.7, 0.63, 5);
  // Orthogonal grid traversal from the far corner to the camera. The two
  // horizontal basis directions each advance monotonically towards the eye.
  for (let j = 0; j < count; j++) {
    const row = (c < 0 ? count - j - 1 : j) * count;
    for (let i = 0; i < count; i++) {
      const k = 4 * (row + (s < 0 ? count - i - 1 : i));
      const strength = points[k + 3];
      if (!strength) continue;
      const x = points[k],
        z = points[k + 2],
        y = (points[k + 1] * scene.elevation) / 80 - 0.23;
      const forward = x * s + z * c;
      const depth = forward * up + y * down;
      const perspective = 3.8 / (3.8 - depth);
      const u = w * 0.5 + scale * (x * c - z * s) * perspective;
      const v =
        h * (0.51 - 0.08 * down) -
        scale * (up * y - down * forward) * perspective;
      const r = radius * perspective;
      if (u < r || v < r || u >= w - r || v >= h - r) continue;
      const opacity = strength * clamp(0.64 + depth * 0.33 + y * 0.25, 0.18, 1);
      const left = Math.floor(u - r),
        right = Math.ceil(u + r),
        top = Math.floor(v - r),
        bottom = Math.ceil(v + r);
      for (let py = top; py < bottom; py++) {
        const dy = py + 0.5 - v;
        for (let px = left; px < right; px++) {
          const dx = px + 0.5 - u;
          const a = opacity * clamp(1.25 - (dx * dx + dy * dy) / (r * r), 0, 1);
          if (a === 0) continue;
          const p = 4 * (py * w + px);
          data[p] += (red - data[p]) * a;
          data[p + 1] += (green - data[p + 1]) * a;
          data[p + 2] += (blue - data[p + 2]) * a;
        }
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return true;
}
