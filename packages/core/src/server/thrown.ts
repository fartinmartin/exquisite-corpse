export * as Thrown from "./thrown.js";

/** The message of whatever was thrown: an error's message, or the value as a string. */
export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
