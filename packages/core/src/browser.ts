import type { RenderData } from "@fartinmartin/canvas-paint/render";
import type { DrawingData } from "@ecc/lexicons";
import { stack } from "./compose.js";

// canvas-paint touches `document` at module scope, so it can only be imported
// in the browser.
async function canvasPaint() {
  return import("@fartinmartin/canvas-paint/render");
}

/** Width of downloaded images (matches the old full-size thumbs). */
const DOWNLOAD_WIDTH = 1080;

/** Lexicon paths keep cap/join/tolerance optional; canvas-paint always has them. */
export function asRenderData(drawing: DrawingData): RenderData {
  return drawing as unknown as RenderData;
}

/** Full drawing shape expected by `Paint.load()`. */
export function asLoadData(drawing: DrawingData) {
  return {
    width: drawing.width,
    height: drawing.height,
    paths: asRenderData(drawing).paths,
    bgColor: drawing.bgColor ?? "#ffffff",
    margin: drawing.margin ?? 0,
    version: drawing.version,
  };
}

function dpr(): number {
  return typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
}

/**
 * Sizes a display canvas to its CSS box at device resolution and paints it
 * white. The backing store is only reallocated when the size actually changes.
 */
function prepare(canvas: HTMLCanvasElement) {
  // Layout size, not getBoundingClientRect: that one shrinks under CSS
  // transforms (e.g. mid-unfold), which would bake a blurry low-res frame.
  const width = Math.max(1, Math.round(canvas.clientWidth));
  const height = Math.max(1, Math.round(canvas.clientHeight));
  const ratio = dpr();
  const backingWidth = Math.round(width * ratio);
  const backingHeight = Math.round(height * ratio);

  if (canvas.width !== backingWidth) canvas.width = backingWidth;
  if (canvas.height !== backingHeight) canvas.height = backingHeight;

  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  return { ctx, width, height };
}

/** Renders a drawing at its own document size. */
export async function renderDrawing(drawing: DrawingData): Promise<HTMLCanvasElement> {
  const { render } = await canvasPaint();
  return render(asRenderData(drawing));
}

/**
 * Paints `paths` onto `target`, which already holds every earlier path of the
 * same drawing. This is what makes replay O(paths) instead of O(frames × paths);
 * consecutive slices give the same pixels as one `render()`.
 */
async function paintOnto(
  target: HTMLCanvasElement,
  drawing: DrawingData,
  paths: DrawingData["paths"],
) {
  const { drawPaths } = await canvasPaint();
  drawPaths(target.getContext("2d")!, asRenderData({ ...drawing, paths }));
}

/**
 * Draws a rendered drawing onto a display canvas. `pixelate` reproduces the
 * live site's blurred, half-opacity sibling preview.
 */
export function blit(
  canvas: HTMLCanvasElement,
  source: HTMLCanvasElement,
  { pixelate = false } = {},
): void {
  const { ctx, width, height } = prepare(canvas);
  ctx.imageSmoothingEnabled = false;

  if (!pixelate) {
    ctx.drawImage(source, 0, 0, width, height);
    return;
  }

  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(width / 8));
  small.height = Math.max(1, Math.round(height / 8));

  const smallCtx = small.getContext("2d")!;
  smallCtx.imageSmoothingEnabled = false;
  smallCtx.drawImage(source, 0, 0, small.width, small.height);

  ctx.globalAlpha = 0.5;
  ctx.drawImage(small, 0, 0, small.width, small.height, 0, 0, width, height);
  ctx.globalAlpha = 1;
}

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function nextFrame(): Promise<number> {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

/**
 * Replays a drawing onto a display canvas over `duration` ms, painting only
 * the paths that are new each frame. Resolves with the fully rendered drawing
 * (for cheap re-blits on resize), or `null` if aborted.
 */
export async function replay(
  canvas: HTMLCanvasElement,
  drawing: DrawingData,
  { duration = 500, signal }: { duration?: number; signal?: AbortSignal } = {},
): Promise<HTMLCanvasElement | null> {
  const total = drawing.paths.length;

  if (total === 0 || duration <= 0 || reducedMotion()) {
    const source = await renderDrawing(drawing);
    if (signal?.aborted) return null;
    blit(canvas, source);
    return source;
  }

  const source = await renderDrawing({ ...drawing, paths: [] });
  let painted = 0;
  const start = await nextFrame();

  while (painted < total) {
    const now = await nextFrame();
    if (signal?.aborted) return null;

    const upto = Math.ceil(Math.min(1, (now - start) / duration) * total);
    if (upto > painted) {
      await paintOnto(source, drawing, drawing.paths.slice(painted, upto));
      painted = upto;
      blit(canvas, source);
    }
  }

  return source;
}

function browserCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Full-size PNG of one or more stacked drawings, for the download button. */
export async function drawingsToPng(drawings: DrawingData[]): Promise<Blob | null> {
  const sources = await Promise.all(drawings.map(renderDrawing));
  const canvas = stack(sources, { width: DOWNLOAD_WIDTH, createCanvas: browserCanvas });
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}
