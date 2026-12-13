import { describe, expect, it } from "vitest";
import { Layout } from "../src/core/segments";
import { posKey } from "../src/core/types";

const p = (x: number, z: number) => ({ x, y: 64, z });

describe("Layout", () => {
  it("lights a lone block as a new segment", () => {
    const l = new Layout();
    l.place(p(0, 0), "track");
    expect(l.look(posKey(p(0, 0)))).toEqual({ lit: true, color: 0, complete: false });
  });

  it("extends a segment when touching its end", () => {
    const l = new Layout();
    l.place(p(0, 0), "track");
    l.place(p(1, 0), "track");
    l.place(p(2, 0), "up");
    expect(l.segments.size).toBe(1);
    expect([...l.segments.values()][0].cells).toEqual(["0,64,0", "1,64,0", "2,64,0"]);
  });

  it("gives separate segments different colours", () => {
    const l = new Layout();
    l.place(p(0, 0), "track");
    l.place(p(10, 0), "track");
    expect(l.look("0,64,0")!.color).not.toBe(l.look("10,64,0")!.color);
  });

  it("keeps a block next to the middle of a segment dark (no branches)", () => {
    const l = new Layout();
    l.place(p(0, 0), "track");
    l.place(p(1, 0), "track");
    l.place(p(2, 0), "track");
    const change = l.place(p(1, 1), "track");
    expect(change.branch).toBe(true);
    expect(l.look("1,64,1")!.lit).toBe(false);
  });

  it("merges two segments into the older one's colour and direction", () => {
    const l = new Layout();
    l.place(p(0, 0), "track");
    l.place(p(1, 0), "track");
    l.place(p(4, 0), "track");
    l.place(p(3, 0), "track");
    const olderColor = l.look("0,64,0")!.color;
    l.place(p(2, 0), "track");
    expect(l.segments.size).toBe(1);
    const s = [...l.segments.values()][0];
    expect(s.color).toBe(olderColor);
    expect(s.cells).toEqual(["0,64,0", "1,64,0", "2,64,0", "3,64,0", "4,64,0"]);
  });

  it("closes a loop and opens it again when a block breaks", () => {
    const l = new Layout();
    const ring = [p(0, 0), p(1, 0), p(2, 0), p(2, 1), p(2, 2), p(1, 2), p(0, 2)];
    for (const q of ring) expect(l.place(q, "track").closedSegment).toBeUndefined();
    const change = l.place(p(0, 1), "track");
    expect(change.closedSegment).toBeDefined();
    expect(l.look("0,64,0")!.complete).toBe(true);
    expect([...l.segments.values()][0].cells).toHaveLength(8);

    const opened = l.remove(p(2, 1));
    expect(opened.openedSegment).toBeDefined();
    const s = [...l.segments.values()][0];
    expect(s.closed).toBe(false);
    expect(s.cells[0]).toBe("2,64,2");
    expect(s.cells[s.cells.length - 1]).toBe("2,64,0");
  });

  it("splits a segment when a middle block breaks; the start half keeps the colour", () => {
    const l = new Layout();
    for (let x = 0; x < 5; x++) l.place(p(x, 0), "track");
    const color = l.look("0,64,0")!.color;
    l.remove(p(2, 0));
    expect(l.segments.size).toBe(2);
    expect(l.look("0,64,0")!.color).toBe(color);
    expect(l.look("4,64,0")!.color).not.toBe(color);
  });

  it("round-trips through saved data", () => {
    const l = new Layout();
    for (let x = 0; x < 3; x++) l.place(p(x, 0), "booster");
    const copy = Layout.fromData(JSON.parse(JSON.stringify(l.toData())));
    expect(copy.look("1,64,0")).toEqual(l.look("1,64,0"));
    expect(copy.kindAt("1,64,0")).toBe("booster");
  });
});
