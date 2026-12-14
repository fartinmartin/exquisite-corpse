import { createContext } from "svelte";
import { Shapes } from "@ecc/core";
import type { Paint } from "@fartinmartin/canvas-paint";

/** Shared only by the tools and surface mounted for this draw page. */
export class DrawSession {
  mode = $state<"draw" | "erase" | "fill">("draw");
  #size = $state(5);
  color = $state<string>(Shapes.swatches[0]);
  colors = $state.raw<string[]>([...Shapes.swatches]);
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
    if (!this.colors.includes(value)) this.colors = [...this.colors, value];
    this.color = value;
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
