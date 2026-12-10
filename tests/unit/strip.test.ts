import { describe, expect, it } from "vitest";
import { commitShot, emptyStrip, mergeRetake, nextShotIndex, NO_RETAKE, sanitizeRetake, type Strip } from "@/lib/booth/strip";

const full: Strip<string> = { shots: ["a", "b", "c"], people: 2, epoch: 0 };

describe("strip", () => {
  it("walks through the photos, then finishes", () => {
    let s = emptyStrip<string>();
    for (const i of [0, 1, 2]) { expect(nextShotIndex(s, 3, 2, null)).toBe(i); s = commitShot(s, 2, i, `p${i}`); }
    expect(nextShotIndex(s, 3, 2, null)).toBeNull();
  });
  it("stays finished when someone leaves or joins, and ignores a retake the old group can't take", () => {
    for (const present of [1, 3]) {
      expect(nextShotIndex(full, 3, present, null)).toBeNull();
      expect(nextShotIndex(full, 3, present, 1)).toBeNull();
    }
  });
  it("a retake replaces only that photo", () => {
    expect(nextShotIndex(full, 3, 2, 1)).toBe(1);
    expect(commitShot(full, 2, 1, "B")).toEqual({ shots: ["a", "B", "c"], people: 2, epoch: 0 });
  });
  it("an unfinished strip keeps its photos until the new group takes one", () => {
    const s: Strip<string> = { shots: ["a", "b"], people: 3, epoch: 0 };
    expect(nextShotIndex(s, 3, 3, null)).toBe(2); // they came back
    expect(nextShotIndex(s, 3, 2, null)).toBe(0);
    expect(commitShot(s, 2, 0, "new")).toEqual({ shots: ["new"], people: 2, epoch: 1 });
  });
});

describe("retake requests", () => {
  it("settles on the same photo whatever the arrival order", () => {
    const a = { shot: 0, rev: 1, author: 0 }, b = { shot: 2, rev: 1, author: 1 };
    expect(mergeRetake(mergeRetake(NO_RETAKE, a), b)).toEqual(a);
    // Device B set its own request first, then heard from A.
    expect(mergeRetake(b, a)).toEqual(a);
    expect(mergeRetake(a, { shot: null, rev: 2, author: 1 }).shot).toBeNull();
  });
  it("a late copy can't restart a finished retake", () => {
    expect(mergeRetake({ shot: null, rev: 3, author: 1 }, { shot: 1, rev: 3, author: 1 }).shot).toBeNull();
  });
  it("rejects malformed requests", () => {
    for (const bad of [{}, { shot: 3, rev: 1, author: 0 }, { shot: -1, rev: 1, author: 0 }, { shot: 1.5, rev: 1, author: 0 }, { shot: 1, rev: 0, author: 0 }, { shot: "1", rev: 1, author: 0 }, { shot: 1, rev: Infinity, author: 0 }]) {
      expect(sanitizeRetake(bad, 3)).toBeNull();
    }
    expect(sanitizeRetake({ t: "retake", shot: 2, rev: 4, author: 1 }, 3)).toEqual({ shot: 2, rev: 4, author: 1 });
  });
});
