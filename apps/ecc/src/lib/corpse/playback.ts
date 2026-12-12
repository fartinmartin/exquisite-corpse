import type { SectionType } from "#lib/types.ts";
import type { DrawingData } from "@ecc/lexicons";
import { TYPES } from "./types.ts";

type PanelSection = { drawing: DrawingData; date?: string };

/**
 * Playback timing for a corpse: each section redraws itself stroke by
 * stroke, one after another, in the order they were actually drawn (oldest
 * first; position order when dates are missing). Longer drawings get a
 * little longer, within limits, so nothing drags.
 */
export function playbackPlan(
  panels: Partial<Record<SectionType, PanelSection>>,
  { gap = 250 } = {},
) {
  const order = TYPES.filter((type) => panels[type]).sort((a, b) => {
    const da = panels[a]!.date ?? "";
    const db = panels[b]!.date ?? "";
    return da === db ? TYPES.indexOf(a) - TYPES.indexOf(b) : da.localeCompare(db);
  });

  const sections: Partial<Record<SectionType, { delay: number; duration: number }>> = {};
  let at = 0;
  for (const type of order) {
    const strokes = panels[type]!.drawing.paths.length;
    const duration = Math.min(2400, Math.max(900, 700 + strokes * 45));
    sections[type] = { delay: at, duration };
    at += duration + gap;
  }
  return { order, sections, total: Math.max(0, at - gap) };
}
