import { readFileSync } from "node:fs";
import { expect, it } from "vite-plus/test";
import { css, file } from "../scripts/tokens.ts";

it("keeps the generated CSS in sync with the renderer (run node scripts/tokens.ts)", () => {
  expect(readFileSync(file, "utf8")).toBe(css);
});
