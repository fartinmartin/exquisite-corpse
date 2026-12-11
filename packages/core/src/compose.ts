import type { CanvasFactory } from "@fartinmartin/canvas-paint/render";

/** Anything with a size that `drawImage` accepts: a browser canvas or a server (napi) canvas. */
type Source = { width: number; height: number };

/** Gallery/link-preview thumbnails are rendered this wide; the Image CDN serves smaller sizes. */
export const THUMB_WIDTH = 1080;

/** Link preview cards: 1200×630 is 1.91:1, the ratio X, Bluesky, Slack and Discord crop to. */
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

/** An image plus the size previews need to reserve space for it (`og:image:*`). */
export interface OgImage {
  url: string;
  width: number;
  height: number;
}

/**
 * Stacks rendered drawings top to bottom, each scaled to `width`, on white.
 * Shared by the browser (download button) and the server (`/thumbs`), so both
 * produce the same layout.
 */
export function stack<T extends Source>(
  sources: T[],
  { width, createCanvas }: { width: number; createCanvas: CanvasFactory }
): HTMLCanvasElement {
  const heights = sources.map((source) => Math.round((source.height * width) / source.width));

  const canvas = createCanvas(width, heights.reduce((sum, height) => sum + height, 0));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";

  let y = 0;
  sources.forEach((source, index) => {
    ctx.drawImage(source as unknown as CanvasImageSource, 0, y, width, heights[index]);
    y += heights[index];
  });

  return canvas;
}

/** One third of a corpse for image rendering: a drawing, or a taken-back tombstone. */
export type Panel = { readonly kind: "drawing"; readonly drawing: import("@ecc/lexicons").DrawingData } | { readonly kind: "tombstone" };

/** A panel's height at thumb width: the site's 3:1 third. */
export const PANEL_HEIGHT = Math.round(THUMB_WIDTH / 3);

/**
 * The tombstone third for thumbs and OG cards: white paper, a dashed margin and
 * the same words the corpse page uses. No site font is available on the server,
 * so this stays in a generic sans and the owner can review it with the page look.
 */
export function renderTombstone({
  width,
  height = PANEL_HEIGHT,
  createCanvas,
}: {
  width: number;
  height?: number;
  createCanvas: CanvasFactory;
}): HTMLCanvasElement {
  const canvas = createCanvas(width, height) as unknown as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as unknown as CanvasRenderingContext2D;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const margin = Math.round(Math.min(width, height) * 0.1);
  ctx.strokeStyle = "#b9d0f7";
  ctx.lineWidth = Math.max(2, Math.round(width / 540));
  ctx.setLineDash([10, 7]);
  ctx.strokeRect(margin, margin, width - margin * 2, height - margin * 2);
  ctx.setLineDash([]);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const main = Math.round(height * 0.19);
  const small = Math.round(height * 0.12);
  const middle = height / 2;

  ctx.fillStyle = "#6d7690";
  ctx.font = `${small}px sans-serif`;
  ctx.fillText("this third", width / 2, middle - main * 0.95);

  ctx.fillStyle = "#231f20";
  ctx.font = `600 ${main}px sans-serif`;
  ctx.fillText("was taken back", width / 2, middle);

  ctx.fillStyle = "#6d7690";
  ctx.font = `${small}px sans-serif`;
  ctx.fillText("by its artist", width / 2, middle + main * 0.95);

  return canvas;
}
