export * as LegacyBlob from "./legacy-blob.js";

import * as v from "valibot";
import { PathModeSchema, type DrawingData } from "./schemas/drawing.js";

// Version 1 stores one tuple per 2020 command, including repeated dots and
// clears. Joining adjacent segments would change canvas-paint's curve fitting.
const encoding = "ecc-legacy-v1";
const point = v.strictTuple([v.number(), v.number(), v.string(), v.number()]);
const schema = v.strictObject({
  encoding: v.literal(encoding),
  width: v.number(),
  height: v.number(),
  commands: v.array(v.strictTuple([PathModeSchema, v.array(point)])),
});

export function decode(value: unknown): DrawingData | undefined {
  if (typeof value !== "object" || !value || !("encoding" in value) || value.encoding !== encoding)
    return undefined;
  const { width, height, commands } = v.parse(schema, value);
  return {
    width,
    height,
    version: "legacy",
    bgColor: "#ffffff",
    paths: commands.map(([mode, points]) => ({
      mode,
      points: points.map(([x, y, color, size]) => ({ x, y, color, size })),
      cap: "round",
      join: "round",
      tolerance: mode === "fill" ? 50 : 30,
    })),
  };
}

export function encode(data: DrawingData): string {
  const blob = {
    encoding,
    width: data.width,
    height: data.height,
    commands: data.paths.map(({ mode, points }) => [
      mode,
      points.map(({ x, y, color, size }) => [x, y, color, size]),
    ]),
  };
  // Refuse to discard anything if the legacy converter ever changes its defaults.
  if (JSON.stringify(decode(blob)) !== JSON.stringify(data))
    throw new Error("legacy drawing did not round-trip exactly");
  return JSON.stringify(blob);
}
