import { describe, expect, it } from "vite-plus/test";
import { Destination } from "../../src/export/destination.js";

const roots = ["/work/exquisite-corpse"];

describe("Destination.resolveOut", () => {
  it("defaults to the home directory, named by the date", () => {
    expect(
      Destination.resolveOut(undefined, {
        now: new Date("2026-12-12T09:00:00Z"),
        home: "/home/me",
        roots,
      }),
    ).toEqual({ path: "/home/me/ecc-firestore-export-2026-12-12.json" });
  });

  it("refuses a path inside the repo, relative or absolute", () => {
    expect(Destination.resolveOut("/work/exquisite-corpse/export.json", { roots })).toHaveProperty(
      "error",
      expect.stringContaining("inside the git repo"),
    );
    expect(Destination.resolveOut("/work/exquisite-corpse", { roots })).toHaveProperty("error");
    expect(Destination.resolveOut("/work/exquisite-corpse-backups/x.json", { roots })).toEqual({
      path: "/work/exquisite-corpse-backups/x.json",
    });
  });

  it("expands ~", () => {
    expect(Destination.resolveOut("~/x.json", { home: "/home/me", roots })).toEqual({
      path: "/home/me/x.json",
    });
  });

  it("knows this repo as one of the roots", () => {
    const [root] = Destination.repoRoots();
    expect(Destination.resolveOut(`${root}/export.json`)).toHaveProperty("error");
  });
});
