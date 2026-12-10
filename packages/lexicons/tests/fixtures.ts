import type { DrawingData } from "../src/index.js";

/**
 * A representative fixture drawing: the same shape the Firestore fixtures
 * generate, including fractional coordinates (they stay in the blob, never in
 * a record field).
 */
export function fixtureDrawing(): DrawingData {
  const ink = "#231f20";
  const points = Array.from({ length: 18 }, (_, i) => {
    const t = (i / 17) * Math.PI * 2;
    return {
      x: Math.round((270 + Math.cos(t) * 74.5 + i * 0.25) * 100) / 100,
      y: Math.round((92 + Math.sin(t) * 38.75) * 100) / 100,
      color: ink,
      size: 5,
    };
  });

  return {
    width: 540,
    height: 180,
    version: "2",
    paths: [{ mode: "draw", cap: "round", join: "round", tolerance: 30, points }],
  };
}
