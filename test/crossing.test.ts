import { describe, expect, it } from "vitest";
import { CourseError, compileCourse } from "../src/core/course";
import { Layout } from "../src/core/segments";
import { TrackKind } from "../src/core/types";

/**
 * Figure-eight: a lower track runs south along x=5 (z 0..10) and an upper track runs west along
 * z=5 (x 10..0). They cross at (5,5), where the upper block is stacked one block up (y 65).
 */
function figureEight(ups: number): { keys: string[]; kinds: TrackKind[] } {
  const cells: [number, number, number, TrackKind][] = [];
  for (let z = 0; z <= 10; z++) cells.push([5, 64, z, "track"]);
  for (let x = 6; x <= 10; x++) cells.push([x, 64, 10, "track"]);
  for (let z = 9; z >= 5; z--) cells.push([10, 64, z, "track"]);
  for (let x = 9; x >= 0; x--) {
    const i = 9 - x; // 0 at x=9
    let kind: TrackKind = "track";
    if (i < ups) kind = "up";
    if (x >= 1 && x <= ups) kind = "down";
    cells.push([x, x === 5 ? 65 : 64, 5, kind]);
  }
  for (let z = 4; z >= 0; z--) cells.push([0, 64, z, "track"]);
  for (let x = 1; x <= 4; x++) cells.push([x, 64, 0, "track"]);
  return { keys: cells.map(([x, y, z]) => `${x},${y},${z}`), kinds: cells.map((c) => c[3]) };
}

const station = { x: 5, y: 64, z: -1 };

describe("track crossings", () => {
  it("connects a block stacked one up on top of another track", () => {
    const l = new Layout();
    for (let x = 0; x <= 4; x++) l.place({ x, y: 64, z: 2 }, "track"); // lower track
    l.place({ x: 2, y: 64, z: 0 }, "track");
    l.place({ x: 2, y: 64, z: 1 }, "track");
    l.place({ x: 2, y: 65, z: 2 }, "track"); // stacked on top of the lower track
    l.place({ x: 2, y: 64, z: 3 }, "track");
    l.place({ x: 2, y: 64, z: 4 }, "track");
    const upper = l.segmentAt({ x: 2, y: 64, z: 0 })!;
    expect(upper.cells).toEqual(["2,64,0", "2,64,1", "2,65,2", "2,64,3", "2,64,4"]);
    expect(l.segmentAt({ x: 0, y: 64, z: 2 })!.id).not.toBe(upper.id);
  });

  it("closes a figure-eight loop that crosses itself", () => {
    const { keys, kinds } = figureEight(3);
    const l = new Layout();
    let closed: number | undefined;
    keys.forEach((k, i) => {
      const [x, y, z] = k.split(",").map(Number);
      closed = l.place({ x, y, z }, kinds[i]).closedSegment ?? closed;
    });
    expect(closed).toBeDefined();
    expect(l.segments.get(closed!)!.cells).toHaveLength(keys.length);
  });

  it("closes the figure-eight whatever block you start from, in either direction", () => {
    // In the game the lower block is always there before the block stacked on top of it.
    const { keys } = figureEight(3);
    const lowerKey = "5,64,5";
    const upperKey = "5,65,5";
    let tried = 0;
    for (let start = 0; start < keys.length; start++) {
      for (const reverse of [false, true]) {
        let order = [...keys.slice(start), ...keys.slice(0, start)];
        if (reverse) order = order.reverse();
        if (order.indexOf(lowerKey) > order.indexOf(upperKey)) continue;
        tried++;
        const l = new Layout();
        for (const k of order) {
          const [x, y, z] = k.split(",").map(Number);
          l.place({ x, y, z }, "track");
        }
        const segs = [...l.segments.values()];
        expect(segs, `start ${start} reverse ${reverse}`).toHaveLength(1);
        expect(segs[0].closed, `start ${start} reverse ${reverse}`).toBe(true);
        expect(segs[0].cells).toHaveLength(keys.length);
      }
    }
    expect(tried).toBe(40);
  });

  it("closes the figure-eight whatever order the blocks go down in", () => {
    // Random orders: stretches start in the middle, join up later, and sometimes the top block
    // of the crossing goes down before the block under it.
    const { keys, kinds } = figureEight(3);
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let t = 0; t < 150; t++) {
      const order = keys.map((k, i) => [k, kinds[i]] as const);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const l = new Layout();
      for (const [k, kind] of order) {
        const [x, y, z] = k.split(",").map(Number);
        l.place({ x, y, z }, kind);
      }
      const segs = [...l.segments.values()];
      expect(segs, `order ${t}`).toHaveLength(1);
      expect(segs[0].closed, `order ${t}`).toBe(true);
      expect(segs[0].cells).toHaveLength(keys.length);
    }
  });

  it("joins two stretches through Up and Down blocks", () => {
    const l = new Layout();
    for (let x = 0; x < 3; x++) l.place({ x, y: 64, z: 0 }, "track");
    for (let x = 6; x < 9; x++) l.place({ x, y: 64, z: 0 }, "track");
    const older = l.look("0,64,0")!.color;
    l.place({ x: 3, y: 64, z: 0 }, "up");
    l.place({ x: 5, y: 64, z: 0 }, "down");
    l.place({ x: 4, y: 64, z: 0 }, "up");
    expect(l.segments.size).toBe(1);
    for (let x = 0; x < 9; x++) expect(l.look(`${x},64,0`)).toEqual({ lit: true, color: older, complete: false });
  });

  it("builds the upper track over the lower one, with one support column", () => {
    const { keys, kinds } = figureEight(3);
    const c = compileCourse(keys, kinds, station);
    const atCrossing = c.pieces.filter((p) => p.pos.x === 5 && p.pos.z === 5);
    const rails = atCrossing.filter((p) => p.type !== "support").map((p) => p.pos.y).sort();
    expect(rails).toEqual([67, 70]);
    // Lower rail's support starts above the stacked ground block (y 65): just the plank cap at 66.
    // The upper rail gets a top-half slab deck right under it at 69, leaving 68 clear for riders.
    const supports = atCrossing.filter((p) => p.type === "support");
    expect(supports.map((p) => [p.pos.y, p.shape])).toEqual(expect.arrayContaining([[66, "cap"], [69, "deck"]]));
    expect(supports).toHaveLength(2);
  });

  it("asks for more height when the upper track doesn't clear the lower one", () => {
    const { keys, kinds } = figureEight(2);
    expect(() => compileCourse(keys, kinds, station)).toThrow(CourseError);
    expect(() => compileCourse(keys, kinds, station)).toThrow(/1 block higher/);
  });
});
