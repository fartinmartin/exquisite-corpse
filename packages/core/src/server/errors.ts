export * as Errors from "./errors.js";

/** An error's message, or the thrown value as a string. */
export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
