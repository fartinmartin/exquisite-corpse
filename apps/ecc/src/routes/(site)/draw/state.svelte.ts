import { createContext } from "svelte";
import { browser } from "$app/env";
import { Shapes } from "@ecc/core";
import type { Paint } from "@fartinmartin/canvas-paint";

/** Keep added colors across draw visits in this tab, never across SSR requests. */
const customSwatches: string[] | undefined = browser ? [] : undefined;

/** Shared only by the tools and surface mounted for this draw page. */
export class DrawSession {
  mode = $state<"draw" | "erase" | "fill">("draw");
  #size = $state(5);
  color = $state<string>(Shapes.swatches[0]);
  colors = $state.raw<string[]>([...Shapes.swatches, ...(customSwatches ?? [])]);
  empty = $state(true);
  canUndo = $state(false);
  canRedo = $state(false);
  paint = $state.raw<Paint | null>(null);

  get size() {
    return this.#size;
  }
  set size(value: number) {
    this.#size = Math.min(10, Math.max(1, Math.round(value)));
  }

  addColor(value: string) {
    // Native color inputs can return lowercase hex for an existing swatch.
    const existing = this.colors.find((color) => color.toLowerCase() === value.toLowerCase());
    if (existing === undefined) {
      customSwatches?.push(value);
      this.colors = [...this.colors, value];
    }
    this.color = existing ?? value;
  }

  attach(paint: Paint | null) {
    this.paint = paint;
    this.refresh();
  }

  refresh() {
    const history = this.paint?.history;
    this.empty = !history || history.state.length === 0 || history.state.at(-1)?.mode === "clear";
    this.canUndo = history?.canUndo ?? false;
    this.canRedo = history?.canRedo ?? false;
  }

  undo() {
    this.paint?.undo();
    this.refresh();
  }
  redo() {
    this.paint?.redo();
    this.refresh();
  }
  clear() {
    this.paint?.clear();
    this.refresh();
  }
  reset() {
    this.mode = "draw";
    this.size = 5;
    this.color = Shapes.swatches[0];
    this.attach(null);
  }
}

export const [getDrawSession, setDrawSession] = createContext<DrawSession>();
