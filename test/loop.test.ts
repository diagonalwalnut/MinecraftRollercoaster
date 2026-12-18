import { describe, expect, it } from "vitest";
import { CourseError, compileCourse, sampleCourse } from "../src/core/course";
import { MIN_LOOP_BLOCKS, loopCells, loopHeight, loopPath } from "../src/core/loop";
import { TrackKind } from "../src/core/types";

/** Rectangle loop, clockwise seen from above: east along z=0 first. */
function rect(w: number, h: number): string[] {
  const keys: string[] = [];
  for (let x = 0; x < w; x++) keys.push(`${x},64,0`);
  for (let z = 1; z < h; z++) keys.push(`${w - 1},64,${z}`);
  for (let x = w - 2; x >= 0; x--) keys.push(`${x},64,${h - 1}`);
  for (let z = h - 2; z >= 1; z--) keys.push(`0,64,${z}`);
  return keys;
}

const station = { x: 1, y: 64, z: -1 };

/** Loop blocks on the top edge from x=from, `count` of them. */
function withLoop(keys: string[], from: number, count: number): TrackKind[] {
  return keys.map((k, i) => (i >= from && i < from + count ? "loop" : "track"));
}

function problemOf(fn: () => unknown): CourseError {
  try {
    fn();
  } catch (e) {
    if (e instanceof CourseError) return e;
    throw e;
  }
  throw new Error("expected a CourseError");
}

describe("loop geometry", () => {
  it("is a closed ride path from the entry edge back into line", () => {
    for (const n of [8, 9, 12, 20]) {
      const pts = loopPath(n);
      expect(pts[0]).toMatchObject({ u: 0, w: 0, y: 0 });
      // Ends just before the far edge, back in lane 0.
      const last = pts[pts.length - 1];
      expect(last.u).toBeGreaterThan(n - 0.2);
      expect(last.w).toBeLessThan(0.2);
      // Top of the loop is 2R above the bottom.
      expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(n - 2, 1);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        expect(Math.hypot(a.u - b.u, a.w - b.w, a.y - b.y)).toBeLessThan(1.01);
      }
    }
  });

  it("keeps the way in and the way out in different lanes", () => {
    const cells = loopCells(MIN_LOOP_BLOCKS);
    const key = (c: { u: number; lane: number; row: number }) => `${c.u},${c.lane},${c.row}`;
    expect(new Set(cells.map(key)).size).toBe(cells.length);
    // Row 0, lane 0: flat track up to the middle. Lane 1: the way out, then the S-bend.
    const row0 = (lane: number) => cells.filter((c) => c.row === 0 && c.lane === lane).sort((a, b) => a.u - b.u);
    expect(row0(0).slice(0, 4).every((c) => c.kind === "flat")).toBe(true);
    expect(row0(1).filter((c) => c.u >= 4 && c.u <= 6).every((c) => c.kind === "flat")).toBe(true);
    expect(cells.find((c) => c.u === 7 && c.lane === 1)?.kind).toBe("jogOut");
    expect(cells.find((c) => c.u === 7 && c.lane === 0 && c.row === 0)?.kind).toBe("jogIn");
    // The top is level and upside down track sits in the top row.
    const top = Math.max(...cells.map((c) => c.row));
    expect(top).toBe(loopHeight(MIN_LOOP_BLOCKS));
    expect(cells.filter((c) => c.row === top).some((c) => c.tilt === 0)).toBe(true);
  });
});

describe("compileCourse with loops", () => {
  it("builds a loop from 8 Loop blocks in a row", () => {
    const keys = rect(14, 4);
    const c = compileCourse(keys, withLoop(keys, 3, 8), station);
    expect(c.loops).toHaveLength(1);
    expect(c.warnings).toHaveLength(0);
    const loop = c.loops[0];
    expect(loop.dir).toBe("e");
    expect(loop.right).toBe("s");
    const plates = c.pieces.filter((p) => p.type === "loop");
    expect(plates.length).toBeGreaterThan(20);
    expect(plates.every((p) => p.shape === "ew")).toBe(true);
    // Rails reach the top of the loop, 6 blocks above the 3-block base.
    expect(Math.max(...plates.map((p) => p.pos.y))).toBe(67 + loopHeight(8));
    // The way out runs one block to the right (south, z=1), with posts under it.
    const side = c.pieces.filter((p) => p.pos.z === 1 && p.pos.x >= 3 && p.pos.x <= 10);
    expect(side.some((p) => p.type === "straight" && p.pos.y === 67)).toBe(true);
    expect(side.some((p) => p.type === "support" && p.optional)).toBe(true);
    // Nothing is built twice in one block.
    const at = c.pieces.map((p) => `${p.pos.x},${p.pos.y},${p.pos.z}`);
    expect(new Set(at).size).toBe(at.length);
  });

  it("rides once round the loop, upside down at the top, facing along the row", () => {
    const keys = rect(14, 4);
    const c = compileCourse(keys, withLoop(keys, 3, 8), station);
    let prev = sampleCourse(c, 0);
    let upsideDown = false;
    let maxLift = 0;
    for (let s = 0.05; s < c.length; s += 0.05) {
      const q = sampleCourse(c, s);
      expect(Math.hypot(q.x - prev.x, q.y - prev.y, q.z - prev.z)).toBeLessThan(0.08);
      if (q.loop !== undefined) {
        expect(q.yaw).toBeCloseTo(-90); // east
        if (Math.abs(q.pitch) > 170) upsideDown = true;
        maxLift = Math.max(maxLift, q.lift);
      }
      prev = q;
    }
    expect(upsideDown).toBe(true);
    expect(maxLift).toBeGreaterThan(0.99);
  });

  it("builds a short row as plain track and says so", () => {
    const keys = rect(14, 4);
    const c = compileCourse(keys, withLoop(keys, 3, 5), station);
    expect(c.loops).toHaveLength(0);
    expect(c.pieces.some((p) => p.type === "loop")).toBe(false);
    expect(c.warnings).toHaveLength(1);
    expect(c.warnings[0].message).toMatch(/too short/);
    expect(c.warnings[0].at).toHaveLength(5);
  });

  it("refuses a row of Loop blocks that turns a corner", () => {
    const keys = rect(10, 6);
    // Top edge x 0..9 then down the east side: indexes 5..12 include the corner at x=9.
    const err = problemOf(() => compileCourse(keys, withLoop(keys, 5, 8), station));
    expect(err.message).toMatch(/straight line/);
  });

  it("refuses a loop with other track in the way beside it", () => {
    // Only two rows: the return track runs right where the loop's way out goes.
    const keys = rect(14, 2);
    const err = problemOf(() => compileCourse(keys, withLoop(keys, 3, 8), station));
    expect(err.message).toMatch(/doesn't have room/);
  });

  it("keeps two loops apart with a block between them", () => {
    const keys = rect(22, 6);
    const kinds: TrackKind[] = keys.map((_, i) => ((i >= 2 && i < 10) || (i >= 11 && i < 19) ? "loop" : "track"));
    const c = compileCourse(keys, kinds, station);
    expect(c.loops.map((l) => l.len)).toEqual([8, 8]);
    // Back-to-back with no gap is one bigger loop.
    const joined: TrackKind[] = keys.map((_, i) => (i >= 2 && i < 18 ? "loop" : "track"));
    expect(compileCourse(keys, joined, station).loops.map((l) => l.len)).toEqual([16]);
  });
});
