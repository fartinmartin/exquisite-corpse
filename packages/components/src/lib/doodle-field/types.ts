export type Press = { x: number; y: number; at: number };
export type Release = { x: number; y: number; strength: number; count: number };

export interface DoodleState {
  readonly scattered: boolean;
  readonly held: Press | null;
  readonly released: Release | null;
}
