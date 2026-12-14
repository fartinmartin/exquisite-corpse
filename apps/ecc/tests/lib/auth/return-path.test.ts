import { describe, expect, it } from "vite-plus/test";
import { hasOAuthCallback, safeReturn, stripOAuthParams } from "#lib/auth/return-path.ts";

describe("safeReturn", () => {
  it("keeps a plain path and its other params", () => {
    expect(safeReturn("/gallery?page=2&sort=new#top")).toBe("/gallery?page=2&sort=new#top");
  });

  it("removes the OAuth callback params", () => {
    expect(safeReturn("/?state=abc&iss=https%3A%2F%2Fpds.test&code=xyz")).toBe("/");
    expect(safeReturn("/corpse/1?error=access_denied&error_description=no&x=1")).toBe(
      "/corpse/1?x=1",
    );
  });

  it("keeps the path and other params around the removed ones", () => {
    expect(safeReturn("/draw?a=1&code=z&b=2&state=s")).toBe("/draw?a=1&b=2");
  });

  it("falls back to / for anything off-site or empty", () => {
    for (const value of [undefined, null, "", "x", "//evil.test", "/\\evil.test", "https://x.test"])
      expect(safeReturn(value)).toBe("/");
  });
});

describe("stripOAuthParams", () => {
  it("leaves a clean path alone", () => {
    expect(stripOAuthParams("/@alice")).toBe("/@alice");
  });
});

describe("hasOAuthCallback", () => {
  it("needs iss, code and state together", () => {
    expect(hasOAuthCallback(new URL("https://x.test/?state=a&iss=b&code=c"))).toBe(true);
    expect(hasOAuthCallback(new URL("https://x.test/?state=a&code=c"))).toBe(false);
  });
});
