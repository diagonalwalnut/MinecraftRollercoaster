import { describe, expect, it } from "vitest";
import { CourseError, compileCourse, sampleCourse } from "../src/core/course";
import { TrackKind, keyPos } from "../src/core/types";

/** Rectangle loop, clockwise seen from above (east along z=0, south along x=w-1, ...). */
function rect(w: number, h: number): string[] {
  const keys: string[] = [];
  for (let x = 0; x < w; x++) keys.push(`${x},64,0`);
  for (let z = 1; z < h; z++) keys.push(`${w - 1},64,${z}`);
  for (let x = w - 2; x >= 0; x--) keys.push(`${x},64,${h - 1}`);
  for (let z = h - 2; z >= 1; z--) keys.push(`0,64,${z}`);
  return keys;
}

describe("compileCourse", () => {
  const station = { x: 2, y: 64, z: -1 }; // north of the cell 2,64,0

  it("builds a flat loop with supports 3 blocks up", () => {
    const keys = rect(6, 4);
    const c = compileCourse(keys, keys.map(() => "track"), station);
    expect(c.cells[0].pos).toEqual({ x: 2, y: 64, z: 0 });
    const rails = c.pieces.filter((p) => p.type !== "support");
    expect(rails).toHaveLength(keys.length);
    expect(rails.every((p) => p.pos.y === 67)).toBe(true);
    expect(c.pieces.filter((p) => p.type === "corner").map((p) => p.shape).sort()).toEqual(["es", "ne", "sw", "wn"]);
    expect(c.pieces.filter((p) => p.type === "support")).toHaveLength(keys.length * 2);
    // Each column: an oak planks cap right under the rail, one fence post below it.
    expect(c.pieces.filter((p) => p.type === "support" && p.shape === "cap")).toHaveLength(keys.length);
    expect(c.pieces.filter((p) => p.type === "support" && p.shape === "post")).toHaveLength(keys.length);
  });

  it("raises the track one block per Up and lowers it per Down", () => {
    const keys = rect(12, 3);
    const kinds: TrackKind[] = keys.map(() => "track");
    // Along the top edge (x 3..10, z=0): up, up, up, track, down, down, down
    kinds[3] = "up";
    kinds[4] = "up";
    kinds[5] = "up";
    kinds[7] = "down";
    kinds[8] = "down";
    kinds[9] = "down";
    const c = compileCourse(keys, kinds, { x: 1, y: 64, z: -1 });
    const heights = c.cells.map((cell) => cell.hOut);
    expect(Math.max(...heights)).toBe(3);
    expect(heights[heights.length - 1]).toBe(0);
    expect(c.pieces.filter((p) => p.type === "slope")).toHaveLength(6);
  });

  it("refuses a loop whose Ups and Downs don't match", () => {
    const keys = rect(6, 4);
    const kinds: TrackKind[] = keys.map(() => "track");
    kinds[3] = "up";
    expect(() => compileCourse(keys, kinds, station)).toThrow(CourseError);
    // The extra Up block is the one marked for the player.
    const err = problemOf(() => compileCourse(keys, kinds, station));
    expect(err.message).toMatch(/1 Up block and 0 Down blocks/);
    expect(err.at).toEqual([keyPos(keys[3])]);
  });

  it("refuses a Down below the base", () => {
    const keys = rect(8, 4);
    const kinds: TrackKind[] = keys.map(() => "track");
    kinds[3] = "down";
    kinds[4] = "up";
    const err = problemOf(() => compileCourse(keys, kinds, station));
    expect(err.message).toMatch(/below the Station's level/);
    expect(err.at).toEqual([keyPos(keys[3])]);
  });

  it("refuses a station that doesn't touch the loop", () => {
    const keys = rect(6, 4);
    const far = { x: 50, y: 64, z: 50 };
    expect(problemOf(() => compileCourse(keys, keys.map(() => "track"), far)).at).toEqual([far]);
  });

  it("samples a continuous path around the loop", () => {
    const keys = rect(6, 4);
    const c = compileCourse(keys, keys.map(() => "track"), station);
    // Perimeter path of a 6x4 cell ring through cell centres, with rounded corners.
    expect(c.length).toBeGreaterThan(12);
    expect(c.length).toBeLessThan(16);
    let prev = sampleCourse(c, 0);
    for (let s = 0.1; s < c.length * 2; s += 0.1) {
      const q = sampleCourse(c, s);
      expect(Math.hypot(q.x - prev.x, q.y - prev.y, q.z - prev.z)).toBeLessThan(0.15);
      prev = q;
    }
    // Heading east at the start: yaw -90 in Minecraft terms.
    expect(sampleCourse(c, 0.2).yaw).toBeCloseTo(-90);
  });
});

function problemOf(fn: () => unknown): CourseError {
  try {
    fn();
  } catch (e) {
    if (e instanceof CourseError) return e;
    throw e;
  }
  throw new Error("expected a CourseError");
}
