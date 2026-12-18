import { RAIL_SURFACE } from "./types";

/**
 * Loop-de-loop geometry, in the loop's own frame. Pure logic, no Minecraft imports.
 *
 * A row of n Loop blocks (straight, n >= 8) becomes one vertical loop:
 *
 *   - u runs along the row, 0 at the entry edge of the first block and n at the far edge of the last.
 *   - w is the sideways lane: 0 is the row itself, 1 is one block to the rider's right.
 *   - y is height above the rail surface at the bottom of the loop.
 *
 * The train rides straight to the middle of the row, goes once round a vertical circle of radius
 * R = (n - 2) / 2, and comes out of the bottom one lane to the right. That sidestep is what real
 * coasters do too: without it, the way out would run straight through the way in. Over the top
 * of the loop the track slides across one lane, the exit runs along lane 1, and a short S-bend in
 * the last block brings the track back into line with the row.
 */

export const MIN_LOOP_BLOCKS = 8;

export const loopRadius = (n: number): number => (n - 2) / 2;

/** Half-width (radians) of the stretch over the top where the track slides across one lane. */
const SHIFT_HALF = 0.7;

/** Sideways lane offset at loop angle phi (0 at the bottom going in, PI at the top). */
export function laneAt(phi: number): number {
  const t = Math.min(1, Math.max(0, (phi - (Math.PI - SHIFT_HALF)) / (2 * SHIFT_HALF)));
  return t * t * (3 - 2 * t);
}

export interface LoopPoint {
  u: number;
  w: number;
  y: number;
  /** True on the circle itself (the cart's pitch goes all the way round here). */
  circle: boolean;
}

const JOG_STEPS = 6;

/** The ride path through a loop row of n blocks, from the entry edge to just before the far edge. */
export function loopPath(n: number): LoopPoint[] {
  const R = loopRadius(n);
  const uc = n / 2;
  const pts: LoopPoint[] = [];
  for (let u = 0; u < uc; u += 1) pts.push({ u, w: 0, y: 0, circle: false });
  const steps = Math.max(48, Math.ceil((2 * Math.PI * R) / 0.2));
  for (let k = 0; k < steps; k++) {
    const phi = (2 * Math.PI * k) / steps;
    pts.push({ u: uc + R * Math.sin(phi), w: laneAt(phi), y: R * (1 - Math.cos(phi)), circle: true });
  }
  for (let u = uc; u < n - 1; u += 1) pts.push({ u, w: 1, y: 0, circle: false });
  // S-bend in the last block: two quarter circles of radius 0.5, lane 1 back to lane 0.
  for (let k = 0; k < JOG_STEPS; k++) {
    const a = (k / JOG_STEPS) * (Math.PI / 2);
    pts.push({ u: n - 1 + 0.5 * Math.sin(a), w: 0.5 + 0.5 * Math.cos(a), y: 0, circle: false });
  }
  for (let k = 0; k < JOG_STEPS; k++) {
    const a = (k / JOG_STEPS) * (Math.PI / 2);
    pts.push({ u: n - 0.5 * Math.cos(a), w: 0.5 - 0.5 * Math.sin(a), y: 0, circle: false });
  }
  return pts;
}

/**
 * One built block of a loop.
 * - flat: an ordinary straight rail along the row.
 * - jogOut / jogIn: the two corner rails of the S-bend (lane 1 then lane 0 of the last block).
 * - plate: a rail plate through the middle of the block, tilted by `tilt` steps of 22.5 degrees,
 *   rising toward +u (0 = flat, 4 = upright, 7 = 157.5 degrees).
 */
export interface LoopCell {
  u: number;
  lane: 0 | 1;
  row: number;
  kind: "flat" | "jogOut" | "jogIn" | "plate";
  tilt?: number;
}

/** Rail plates sit this far outside the path circle (half the plate thickness). */
const PLATE_OUT = 1 / 16;

export function loopCells(n: number): LoopCell[] {
  const R = loopRadius(n);
  const uc = n / 2;
  const cells = new Map<string, LoopCell>();
  const key = (u: number, lane: number, row: number) => `${u},${lane},${row}`;
  const put = (c: LoopCell) => cells.set(key(c.u, c.lane, c.row), c);

  for (let u = 0; u < Math.ceil(uc); u++) put({ u, lane: 0, row: 0, kind: "flat" });
  for (let u = Math.floor(uc); u <= n - 2; u++) put({ u, lane: 1, row: 0, kind: "flat" });
  put({ u: n - 1, lane: 1, row: 0, kind: "jogOut" });
  put({ u: n - 1, lane: 0, row: 0, kind: "jogIn" });

  // Walk the rail around the circle and note every block it passes through.
  interface Acc {
    u: number;
    lane: 0 | 1;
    row: number;
    cx: number;
    cy: number;
    ymin: number;
    ymax: number;
  }
  const acc = new Map<string, Acc>();
  const Rr = R + PLATE_OUT;
  const steps = Math.ceil((2 * Math.PI * Rr) / 0.05);
  for (let k = 0; k < steps; k++) {
    const phi = (2 * Math.PI * k) / steps;
    const pu = uc + Rr * Math.sin(phi);
    const py = R - Rr * Math.cos(phi);
    const lane = (Math.round(laneAt(phi)) === 1 ? 1 : 0) as 0 | 1;
    const u = Math.floor(pu);
    const row = Math.floor(py + RAIL_SURFACE);
    const k2 = key(u, lane, row);
    if (cells.has(k2)) continue;
    let a = acc.get(k2);
    if (!a) {
      a = { u, lane, row, cx: 0, cy: 0, ymin: py, ymax: py };
      acc.set(k2, a);
    }
    // Average the tangent's line angle (mod 180) using doubled angles.
    a.cx += Math.cos(2 * phi);
    a.cy += Math.sin(2 * phi);
    a.ymin = Math.min(a.ymin, py);
    a.ymax = Math.max(a.ymax, py);
  }
  for (const a of acc.values()) {
    if (a.row === 0 && a.ymax < 0.45) {
      put({ u: a.u, lane: a.lane, row: 0, kind: "flat" });
      continue;
    }
    let angle = Math.atan2(a.cy, a.cx) / 2; // -90..90 degrees, in radians
    if (angle < 0) angle += Math.PI;
    const tilt = Math.round(angle / (Math.PI / 8)) % 8;
    put({ u: a.u, lane: a.lane, row: a.row, kind: tilt === 0 && a.row === 0 ? "flat" : "plate", tilt });
  }
  return [...cells.values()];
}

/** How many blocks the loop's top rail sits above its bottom rail. */
export const loopHeight = (n: number): number => Math.floor(2 * loopRadius(n) + PLATE_OUT + RAIL_SURFACE);
