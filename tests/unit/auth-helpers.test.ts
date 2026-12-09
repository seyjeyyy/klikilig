import { describe, expect, it } from "vitest";
import { decodeContinuation, encodeContinuation, isInviteToken } from "@/lib/continuation";
import { intentPath, parseIntent, safeNext } from "@/lib/safe-next";

describe("safeNext", () => {
  it("allows known same-site destinations", () => {
    expect(safeNext("/dashboard")).toBe("/dashboard");
    expect(safeNext("/invite?verified=1")).toBe("/invite?verified=1");
    expect(safeNext("/room/0f8fad5b-d9cb-469f-a165-70867728950e")).toBe("/room/0f8fad5b-d9cb-469f-a165-70867728950e");
  });
  it("rejects open redirects and unknown paths", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/admin", "/room/../../x", "/room/not-a-uuid", "", null]) {
      expect(safeNext(bad as string, "/dashboard")).toBe("/dashboard");
    }
  });
  it("parses intents", () => {
    expect(parseIntent("invite")).toBe("invite");
    expect(parseIntent("create")).toBe("create");
    expect(parseIntent("evil")).toBe("dashboard");
    expect(intentPath("invite")).toBe("/invite");
  });
});

describe("continuation", () => {
  const token = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJ0123456";
  it("round-trips an invite continuation", () => {
    const c = decodeContinuation(encodeContinuation({ kind: "invite", token, exp: Date.now() + 1000 }));
    expect(c).toMatchObject({ kind: "invite", token });
  });
  it("expires", () => {
    expect(decodeContinuation(encodeContinuation({ kind: "invite", token, exp: Date.now() - 1 }))).toBeNull();
  });
  it("rejects malformed values", () => {
    expect(decodeContinuation("not-base64-json")).toBeNull();
    expect(decodeContinuation(encodeContinuation({ kind: "invite", token: "short", exp: Date.now() + 1000 }))).toBeNull();
    expect(decodeContinuation(encodeContinuation({ kind: "create", draft: { title: "x", layout: "bogus", mode: "standard", idempotencyKey: "0f8fad5b-d9cb-469f-a165-70867728950e" }, exp: Date.now() + 1000 }))).toBeNull();
  });
  it("validates create drafts", () => {
    const draft = { title: "Our photo date", layout: "strip3", mode: "standard" as const, idempotencyKey: "0f8fad5b-d9cb-469f-a165-70867728950e" };
    expect(decodeContinuation(encodeContinuation({ kind: "create", draft, exp: Date.now() + 1000 }))).toMatchObject({ kind: "create", draft });
  });
  it("recognises invite token shape", () => {
    expect(isInviteToken(token)).toBe(true);
    expect(isInviteToken("has spaces in it which are not allowed")).toBe(false);
  });
});
