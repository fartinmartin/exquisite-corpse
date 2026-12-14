export * as Shapes from "./shapes.js";

/** Browser-safe measurements and colours shared by the UI and renderers. */
export const SECTION_ASPECT = 3;
export const THUMB_WIDTH = 1080;
export const CARD_WIDTH = THUMB_WIDTH / 2;
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

export const palette = {
  ink: "#231f20",
  "ink-soft": "#6d7690",
  sky: "#deebff",
  "sky-line": "#b9d0f7",
  dot: "#bdd6ff",
  blue: "#0064ff",
  "light-blue": "#81b2ff",
  yellow: "#fcda00",
  orange: "#fb9200",
  red: "#f44e3b",
  green: "#a4dd00",
  success: "#4f7a00",
  off: "#9aabd0",
  paper: "#ffffff",
} as const;

// Preserve the original paint swatches (the oranges and yellows differ from the UI).
export const swatches = [
  "#000000",
  palette.red.toUpperCase(),
  "#FE9200",
  "#FCDC00",
  palette.green.toUpperCase(),
  "#68CCCA",
  "#AEA1FF",
  "#FDA1FF",
] as const;

export const motion = {
  "ease-out": "cubic-bezier(0.23, 1, 0.32, 1)",
  "ease-in-out": "cubic-bezier(0.77, 0, 0.175, 1)",
  "duration-press": "120ms",
  "duration-fast": "150ms",
  "duration-normal": "200ms",
};
