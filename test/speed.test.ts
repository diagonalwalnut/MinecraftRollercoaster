import { describe, expect, it } from "vitest";
import { nextMultiplier } from "../src/core/speed";

describe("speed multiplier", () => {
  it("adds 0.25x per Down up to 2x", () => {
    let m = 1;
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) seen.push((m = nextMultiplier(m, "down")));
    expect(seen).toEqual([1.25, 1.5, 1.75, 2, 2, 2]);
  });
  it("takes 0.25x per Up down to 0.5x", () => {
    let m = 1;
    for (let i = 0; i < 6; i++) m = nextMultiplier(m, "up");
    expect(m).toBe(0.5);
  });
  it("eases back toward 1x on flat track", () => {
    let m = 2;
    for (let i = 0; i < 30; i++) m = nextMultiplier(m, "track");
    expect(m).toBe(1);
  });
});
