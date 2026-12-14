export * as Thumb from "./thumb.js";

import type { DrawingData } from "@ecc/lexicons";
import type { CanvasFactory, RenderData } from "@fartinmartin/canvas-paint/render";
import { createTaggedError } from "errore";
import { Compose } from "./compose.js";
import { Shapes } from "./shapes.js";

export interface Options {
  key: string;
  createCanvas: CanvasFactory;
}

export class RenderError extends createTaggedError({
  name: "RenderError",
  message: "Rendering thumb $key failed",
}) {}

/**
 * Renders drawings (top to bottom) to a WebP thumbnail.
 *
 * `createCanvas` is supplied by the caller: this layer has no native dependency,
 * and the server passes `@napi-rs/canvas` (see the app's `lib/server/canvas.ts`).
 */
export async function render(
  drawings: DrawingData[],
  options: Options,
): Promise<Uint8Array<ArrayBuffer> | RenderError> {
  return renderPanels(
    drawings.map((drawing) => ({ kind: "drawing" as const, drawing })),
    options,
  );
}

/** Renders mixed panels (drawings and tombstones) top to bottom. */
export async function renderPanels(
  panels: Compose.Panel[],
  { key, createCanvas }: Options,
): Promise<Uint8Array<ArrayBuffer> | RenderError> {
  try {
    const { render } = await import("@fartinmartin/canvas-paint/render");

    const sources = panels.map((panel) =>
      panel.kind === "drawing"
        ? render(panel.drawing as unknown as RenderData, { createCanvas })
        : Compose.renderTombstone({ width: Shapes.THUMB_WIDTH, createCanvas }),
    );
    const canvas = Compose.stack(sources, { width: Shapes.THUMB_WIDTH, createCanvas });
    const bytes = await (canvas as unknown as import("@napi-rs/canvas").Canvas).encode(
      "webp",
      WEBP_QUALITY,
    );
    return new Uint8Array(bytes);
  } catch (cause) {
    return new RenderError({ key, cause });
  }
}

const WEBP_QUALITY = 85;
