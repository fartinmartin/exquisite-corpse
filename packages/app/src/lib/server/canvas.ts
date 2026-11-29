import type { CanvasFactory } from "@fartinmartin/canvas-paint/render";

/**
 * The server's canvas: `@napi-rs/canvas` (Skia), loaded only when something
 * actually renders. Kept in the app because `@ecc/core` takes a canvas factory
 * rather than depending on a native module.
 */
export async function serverCanvas(): Promise<CanvasFactory> {
  const { createCanvas } = await import("@napi-rs/canvas");
  return createCanvas as unknown as CanvasFactory;
}
