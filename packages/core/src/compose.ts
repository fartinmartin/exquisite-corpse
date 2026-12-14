export * as Compose from "./compose.js";

import type { CanvasFactory } from "@fartinmartin/canvas-paint/render";
import type { DrawingData } from "@ecc/lexicons";
import { Shapes } from "./shapes.js";

/** Anything with a size that `drawImage` accepts: a browser canvas or a server (napi) canvas. */
type Source = { width: number; height: number };

/** An image plus the size previews need to reserve space for it (`og:image:*`). */
export interface OgImage {
  url: string;
  width: number;
  height: number;
}

/** One section of a corpse for image rendering: a drawing, or a tombstone. */
export type Panel =
  | { readonly kind: "drawing"; readonly drawing: DrawingData }
  | { readonly kind: "tombstone" };

/**
 * Stacks rendered drawings top to bottom, each scaled to `width`, on white.
 * Shared by the browser (download button) and the server (`/thumbs`), so both
 * produce the same layout.
 */
export function stack<T extends Source>(
  sources: T[],
  { width, createCanvas }: { width: number; createCanvas: CanvasFactory },
): HTMLCanvasElement {
  const heights = sources.map((source) => Math.round((source.height * width) / source.width));

  const canvas = createCanvas(
    width,
    heights.reduce((sum, height) => sum + height, 0),
  );
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = Shapes.palette.paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";

  let y = 0;
  sources.forEach((source, index) => {
    ctx.drawImage(source as unknown as CanvasImageSource, 0, y, width, heights[index]);
    y += heights[index];
  });

  return canvas;
}

/** A panel's height at thumb width: the site's 3:1 section. */
export const PANEL_HEIGHT = Math.round(Shapes.THUMB_WIDTH / Shapes.SECTION_ASPECT);

/**
 * The tombstone section for thumbs and OG cards: white paper, a dashed margin and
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

  ctx.fillStyle = Shapes.palette.paper;
  ctx.fillRect(0, 0, width, height);

  const margin = Math.round(Math.min(width, height) * 0.1);
  ctx.strokeStyle = Shapes.palette["sky-line"];
  ctx.lineWidth = Math.max(2, Math.round(width / 540));
  ctx.setLineDash([10, 7]);
  ctx.strokeRect(margin, margin, width - margin * 2, height - margin * 2);
  ctx.setLineDash([]);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const main = Math.round(height * 0.19);
  const small = Math.round(height * 0.12);
  const middle = height / 2;

  ctx.fillStyle = Shapes.palette["ink-soft"];
  ctx.font = `${small}px sans-serif`;
  ctx.fillText("this section", width / 2, middle - main * 0.65);

  ctx.fillStyle = Shapes.palette.ink;
  ctx.font = `600 ${main}px sans-serif`;
  ctx.fillText("is gone", width / 2, middle + main * 0.35);

  return canvas;
}
