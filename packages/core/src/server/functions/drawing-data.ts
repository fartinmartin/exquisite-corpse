import { LegacyBlob, MAX_DRAWING_BYTES, type DrawingData, type SectionType } from "@ecc/lexicons";
import { ValidationError } from "@loom-sdk/app";
import { createTaggedError } from "errore";
import { Collections } from "../collections.js";

export class DrawingTooLargeError extends createTaggedError({
  name: "DrawingTooLargeError",
  message: `that drawing is too big to save ($kb kb, limit ${Math.round(MAX_DRAWING_BYTES / 1000)} kb)`,
}) {}

export function checkType(value: string): SectionType {
  if (!Collections.isSectionType(value))
    throw new ValidationError({ message: `unknown section type: ${value}` });
  return value;
}

export function parseDrawing(
  json: string,
  { source = "editor" }: { source?: "editor" | "blob" } = {},
): DrawingData {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new ValidationError({ message: "drawing is not valid JSON" });
  }
  if (source === "blob") {
    const legacy = LegacyBlob.decode(value);
    if (legacy) return legacy;
  }
  if (typeof value !== "object" || value === null || !Array.isArray((value as DrawingData).paths)) {
    throw new ValidationError({ message: "drawing is not a canvas-paint DrawingData" });
  }
  return value as DrawingData;
}

export function drawingBytes(json: string): Uint8Array<ArrayBuffer> {
  const bytes = new TextEncoder().encode(json);
  if (bytes.byteLength > MAX_DRAWING_BYTES)
    throw new DrawingTooLargeError({ kb: Math.round(bytes.byteLength / 1000) });
  return bytes;
}
