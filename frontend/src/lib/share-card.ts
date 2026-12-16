export type ShareCardInput = {
  brand: string;
  kicker: string;
  title: string;
  summary: string;
  meta: string;
  domain: string;
  dark: boolean;
};

/** Wrap mixed CJK + Latin text cleanly against a width measurement function. */
export function wrapCardLines(
  text: string,
  maxWidth: number,
  maxLines: number,
  measure: (sample: string) => number,
): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned || maxLines <= 0) return [];

  const tokens = cleaned.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]|[^\s\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+|\s+/g) ?? [
    cleaned,
  ];
  const lines: string[] = [];
  let current = "";

  for (const token of tokens) {
    if (!current && /^\s+$/.test(token)) continue;
    const next = current + token;
    if (measure(next) <= maxWidth || !current) {
      current = next;
      continue;
    }
    lines.push(current.trimEnd());
    if (lines.length === maxLines) {
      const last = lines[maxLines - 1];
      let trimmed = last;
      while (trimmed.length > 1 && measure(`${trimmed}…`) > maxWidth) {
        trimmed = trimmed.slice(0, -1).trimEnd();
      }
      lines[maxLines - 1] = `${trimmed}…`;
      return lines;
    }
    current = /^\s+$/.test(token) ? "" : token;
  }

  if (current.trim()) {
    lines.push(current.trimEnd());
  }
  return lines.slice(0, maxLines);
}

/** Render a crisp 1200x630 editorial Apple-style PNG share card in the browser. */
export async function renderShareCardBlob(
  input: ShareCardInput,
): Promise<Blob> {
  const width = 1200;
  const height = 630;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");

  const bg = input.dark ? "#000000" : "#f5f5f7";
  const surface = input.dark ? "#1c1c1e" : "#ffffff";
  const ink = input.dark ? "#f5f5f7" : "#1d1d1f";
  const muted = input.dark ? "#a1a1a6" : "#6e6e73";
  const hairline = input.dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.09)";
  const taiko = input.dark ? "#ff6961" : "#d9342b";
  const fontSans =
    '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Noto Sans TC", "PingFang TC", sans-serif';
  const fontMono = 'ui-monospace, "SFMono-Regular", Menlo, monospace';

  // Canvas backdrop
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle full-bleed editorial sheet inset
  const pad = 56;
  const cardX = pad;
  const cardY = pad;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  ctx.fillStyle = surface;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 24);
  ctx.fill();
  ctx.strokeStyle = hairline;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const innerX = cardX + 64;
  const innerRight = cardX + cardW - 64;
  const contentW = innerRight - innerX;

  // Top header row: Taiko red dot + kicker left, meta right
  const headerY = cardY + 72;
  ctx.fillStyle = taiko;
  ctx.beginPath();
  ctx.arc(innerX + 6, headerY - 6, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = muted;
  ctx.font = `600 20px ${fontSans}`;
  ctx.fillText(input.kicker.toUpperCase(), innerX + 24, headerY);

  if (input.meta) {
    ctx.font = `500 18px ${fontMono}`;
    const metaW = ctx.measureText(input.meta).width;
    ctx.fillText(input.meta, innerRight - metaW, headerY);
  }

  // Top hairline divider
  ctx.strokeStyle = hairline;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerX, headerY + 26);
  ctx.lineTo(innerRight, headerY + 26);
  ctx.stroke();

  // Title
  ctx.fillStyle = ink;
  ctx.font = `700 50px ${fontSans}`;
  const titleLines = wrapCardLines(input.title, contentW, 3, (s) =>
    ctx.measureText(s).width,
  );
  let cursorY = headerY + 106;
  for (const line of titleLines) {
    ctx.fillText(line, innerX, cursorY);
    cursorY += 66;
  }

  // Summary
  if (input.summary) {
    ctx.fillStyle = muted;
    ctx.font = `400 25px ${fontSans}`;
    const summaryLines = wrapCardLines(input.summary, contentW, 2, (s) =>
      ctx.measureText(s).width,
    );
    cursorY += 12;
    for (const line of summaryLines) {
      ctx.fillText(line, innerX, cursorY);
      cursorY += 38;
    }
  }

  // Bottom footer row: hairline + brand left + domain right
  const footerY = cardY + cardH - 54;
  ctx.strokeStyle = hairline;
  ctx.beginPath();
  ctx.moveTo(innerX, footerY - 38);
  ctx.lineTo(innerRight, footerY - 38);
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.font = `600 22px ${fontSans}`;
  ctx.fillText(input.brand, innerX, footerY);

  ctx.fillStyle = muted;
  ctx.font = `500 19px ${fontMono}`;
  const domainW = ctx.measureText(input.domain).width;
  ctx.fillText(input.domain, innerRight - domainW, footerY);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("blob_failed"));
    }, "image/png");
  });
}
