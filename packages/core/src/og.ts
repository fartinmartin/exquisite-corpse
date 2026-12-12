import type { DrawingData } from "@ecc/lexicons";
import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { CanvasFactory, RenderData } from "@fartinmartin/canvas-paint/render";
import * as errore from "errore";
import {
  OG_HEIGHT,
  OG_WIDTH,
  PANEL_HEIGHT,
  renderTombstone,
  stack,
  THUMB_WIDTH,
  type Panel,
} from "./compose.js";

export class OgRenderError extends errore.createTaggedError({
  name: "OgRenderError",
  message: "Rendering og image $key failed",
}) {}

/** Brand colors, copied from `:root` in the app's `lib/styles/global.scss`. */
const COLORS = {
  paper: "#ffffff",
  bg: "#deebff",
  dot: "#bdd6ff",
  border: "#fcda00",
  shadow: "#fb9200",
};

const JPEG_QUALITY = 88;

/** Breathing room between the frame and the edge of the card. */
const MARGIN = 48;

/** The panel look from the app's `components/panel.svelte`: white mat, border, hard offset shadow. */
const MAT = 18;
const BORDER = 3;
const SHADOW = 5;

/** The site background is a 4px dot tile; scaled up so it survives thumbnail downscaling. */
const DOT_GAP = 16;
const DOT_SIZE = 4;

/**
 * Cards are drawn with the caller's canvas factory, which is already needed to
 * render the drawing itself, so the artwork and the panel chrome happen in a
 * single pass instead of handing a PNG off to an image library.
 *
 * No text on the card: previews already print the title and description beside
 * the image, so the drawing gets the whole 1.91:1 area.
 */
export async function renderOg(
  drawings: DrawingData[],
  options: { key: string; createCanvas: CanvasFactory },
): Promise<Uint8Array<ArrayBuffer> | OgRenderError> {
  return renderOgPanels(
    drawings.map((drawing) => ({ kind: "drawing" as const, drawing })),
    options,
  );
}

/** A card for mixed panels (drawings and tombstones). */
export async function renderOgPanels(
  panels: Panel[],
  { key, createCanvas }: { key: string; createCanvas: CanvasFactory },
): Promise<Uint8Array<ArrayBuffer> | OgRenderError> {
  try {
    const { render } = await import("@fartinmartin/canvas-paint/render");

    const sources = panels.map((panel) =>
      panel.kind === "drawing"
        ? render(panel.drawing as unknown as RenderData, { createCanvas })
        : renderTombstone({ width: THUMB_WIDTH, height: PANEL_HEIGHT, createCanvas }),
    );
    const artwork = stack(sources, { width: THUMB_WIDTH, createCanvas });

    const canvas = createCanvas(OG_WIDTH, OG_HEIGHT);
    const ctx = canvas.getContext("2d");

    background(ctx);

    const fit = fitArtwork(artwork.width, artwork.height);
    frame(ctx, fit);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(artwork as unknown as Canvas, fit.x, fit.y, fit.width, fit.height);

    const bytes = await (canvas as unknown as Canvas).encode("jpeg", JPEG_QUALITY);
    return new Uint8Array(bytes);
  } catch (cause) {
    return new OgRenderError({ key, cause });
  }
}

type Fit = { x: number; y: number; width: number; height: number };

/**
 * Scales the artwork to fit the card (never up) and centres the whole visual
 * block — frame plus its offset shadow — so the margins around it are equal.
 * Centring the artwork alone would leave the mat's extra pixels above it, and
 * the shadow's below it, making the drawing sit high and left.
 */
function fitArtwork(width: number, height: number): Fit {
  const edge = MAT + BORDER;
  const availableWidth = OG_WIDTH - MARGIN * 2 - SHADOW;
  const availableHeight = OG_HEIGHT - MARGIN * 2 - SHADOW;

  const scale = Math.min(
    1,
    (availableWidth - edge * 2) / width,
    (availableHeight - edge * 2) / height,
  );
  const scaled = { width: Math.round(width * scale), height: Math.round(height * scale) };

  const frame = {
    width: scaled.width + edge * 2,
    height: scaled.height + edge * 2,
  };

  return {
    ...scaled,
    x: Math.round(MARGIN + (availableWidth - frame.width) / 2 + edge),
    y: Math.round(MARGIN + (availableHeight - frame.height) / 2 + edge),
  };
}

/** `html`'s dotted background, redrawn as dots on the card. */
function background(ctx: SKRSContext2D): void {
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);

  ctx.fillStyle = COLORS.dot;
  for (let y = -DOT_GAP / 2; y < OG_HEIGHT; y += DOT_GAP) {
    for (let x = -DOT_GAP / 2; x < OG_WIDTH; x += DOT_GAP) {
      ctx.fillRect(x, y, DOT_SIZE, DOT_SIZE);
      ctx.fillRect(x + DOT_GAP / 2, y + DOT_GAP / 2, DOT_SIZE, DOT_SIZE);
    }
  }
}

/** Draws the white mat, its border and the offset shadow behind the artwork. */
function frame(ctx: SKRSContext2D, fit: Fit): void {
  const edge = MAT + BORDER;
  const x = fit.x - edge;
  const y = fit.y - edge;
  const width = fit.width + edge * 2;
  const height = fit.height + edge * 2;

  ctx.fillStyle = COLORS.shadow;
  ctx.fillRect(x + SHADOW, y + SHADOW, width, height);

  ctx.fillStyle = COLORS.border;
  ctx.fillRect(x, y, width, height);

  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(x + BORDER, y + BORDER, width - BORDER * 2, height - BORDER * 2);
}
