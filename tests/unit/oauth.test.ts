import { describe, expect, it } from "vitest";
import { isInAppBrowser, oauthRedirectTo } from "@/lib/oauth";

describe("oauthRedirectTo", () => {
  it("returns through the existing auth handler, marked as Google", () => {
    expect(oauthRedirectTo("https://klikilig.vercel.app", "invite")).toBe("https://klikilig.vercel.app/auth/confirm/invite?via=google");
    expect(oauthRedirectTo("http://localhost:3000", "dashboard")).toBe("http://localhost:3000/auth/confirm/dashboard?via=google");
  });
  it("keeps an allow-listed next and drops anything else", () => {
    const room = "/room/0f8fad5b-d9cb-469f-a165-70867728950e";
    expect(new URL(oauthRedirectTo("https://k.app", "dashboard", room)).searchParams.get("next")).toBe(room);
    for (const bad of ["https://evil.example", "//evil.example", "/admin", null]) {
      expect(new URL(oauthRedirectTo("https://k.app", "dashboard", bad)).searchParams.has("next")).toBe(false);
    }
  });
});

describe("isInAppBrowser", () => {
  it("spots embedded browsers that Google blocks", () => {
    expect(isInAppBrowser("Mozilla/5.0 (iPhone) [FBAN/MessengerForiOS;FBAV/450.0]")).toBe(true);
    expect(isInAppBrowser("Mozilla/5.0 (Linux; Android 14) Instagram 300.0")).toBe(true);
    expect(isInAppBrowser("Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36")).toBe(true);
  });
  it("leaves real browsers alone", () => {
    expect(isInAppBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1")).toBe(false);
    expect(isInAppBrowser("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36")).toBe(false);
  });
});
