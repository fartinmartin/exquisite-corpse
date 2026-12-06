import type { DrawingData } from "@ecc/lexicons";
import type { CanvasFactory, RenderData } from "@fartinmartin/canvas-paint/render";
import * as errore from "errore";
import { stack, THUMB_WIDTH } from "./compose.js";

const WEBP_QUALITY = 85;

export class RenderError extends errore.createTaggedError({
  name: "RenderError",
  message: "Rendering thumb $key failed",
}) {}

/**
 * Renders drawings (top to bottom) to a WebP thumbnail.
 *
 * `createCanvas` is supplied by the caller: this layer has no native dependency,
 * and the server passes `@napi-rs/canvas` (see the app's `lib/server/canvas.ts`).
 */
export async function renderThumb(
  drawings: DrawingData[],
  { key, createCanvas }: { key: string; createCanvas: CanvasFactory }
): Promise<Uint8Array<ArrayBuffer> | RenderError> {
  try {
    const { render } = await import("@fartinmartin/canvas-paint/render");

    const sources = drawings.map((drawing) =>
      render(drawing as unknown as RenderData, { createCanvas })
    );
    const canvas = stack(sources, { width: THUMB_WIDTH, createCanvas });
    const bytes = await (canvas as unknown as import("@napi-rs/canvas").Canvas).encode("webp", WEBP_QUALITY);
    return new Uint8Array(bytes);
  } catch (cause) {
    return new RenderError({ key, cause });
  }
}
