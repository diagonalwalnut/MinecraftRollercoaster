import { Pos, TrackKind, isLevelAdjacent, keyPos } from "./types";

/**
 * Turns a closed ground loop into a 3D course: where each built piece goes and the
 * smooth path the train follows. Pure logic, no Minecraft imports.
 */

/** Built track sits this many blocks above the ground layout (the Station's level). */
export const BASE_HEIGHT = 3;
/** Where tracks cross, the upper rail must be at least this many blocks above the lower one. */
export const CROSS_CLEARANCE = 3;

export type Dir = "n" | "e" | "s" | "w";

export const DIR_VEC: Record<Dir, { dx: number; dz: number }> = {
  n: { dx: 0, dz: -1 },
  e: { dx: 1, dz: 0 },
  s: { dx: 0, dz: 1 },
  w: { dx: -1, dz: 0 },
};

const dirBetween = (a: Pos, b: Pos): Dir => {
  if (b.z < a.z) return "n";
  if (b.x > a.x) return "e";
  if (b.z > a.z) return "s";
  return "w";
};

export interface CourseCell {
  pos: Pos;
  kind: TrackKind;
  /** Direction the train enters this cell travelling in. */
  inDir: Dir;
  /** Direction the train leaves this cell travelling in. */
  outDir: Dir;
  /** Height above base where the train enters / leaves this cell. */
  hIn: number;
  hOut: number;
}

export type PieceType = "straight" | "corner" | "slope" | "support";

export interface Piece {
  pos: Pos;
  type: PieceType;
  /** straight: axis "ns"/"ew"; corner: the two open sides e.g. "ne"; slope: rising toward. */
  shape: string;
  booster?: boolean;
}

export interface PathPoint {
  x: number;
  y: number;
  z: number;
  /** Distance along the path from the start, in blocks. */
  s: number;
  /** Index of the course cell this point belongs to. */
  cell: number;
}

export interface Course {
  cells: CourseCell[];
  pieces: Piece[];
  path: PathPoint[];
  length: number;
}

/** A problem with the track. `at` lists the blocks to mark for the player. */
export class CourseError extends Error {
  constructor(
    message: string,
    readonly at: Pos[] = [],
  ) {
    super(message);
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * @param loop ordered closed-loop cells (ride direction). Neighbouring cells may differ by one
 *   block in Y (track following the ground, or stacked on top of another track to cross it).
 *   Built heights come only from Up/Down blocks, measured from the Station's level.
 * @param kinds kind of each cell, same order
 * @param station station block position; it must touch a flat Track or Booster cell
 */
export function compileCourse(loopKeys: string[], kinds: TrackKind[], station: Pos): Course {
  const n = loopKeys.length;
  if (n < 4) {
    throw new CourseError(
      `This loop is only ${plural(n, "block")} long. A coaster needs at least 4. Make the loop bigger and place the Station again.`,
      loopKeys.map(keyPos),
    );
  }
  const positions = loopKeys.map(keyPos);

  // Start at the cell the station touches.
  let start = -1;
  for (let i = 0; i < n; i++) {
    if (isLevelAdjacent(positions[i], station) && (kinds[i] === "track" || kinds[i] === "booster")) {
      start = i;
      break;
    }
  }
  if (start < 0) {
    throw new CourseError(
      "The Station has to sit right beside a flat Track or Booster block, on the same level. It can't go next to an Up or Down block or a corner of different height. Place it beside a plain Track block of the loop.",
      [station],
    );
  }
  const pos = [...positions.slice(start), ...positions.slice(0, start)];
  const kind = [...kinds.slice(start), ...kinds.slice(0, start)];

  // Heights.
  const ups = kind.filter((k) => k === "up").length;
  const downs = kind.filter((k) => k === "down").length;
  if (ups !== downs) {
    const diff = ups - downs;
    const extra = diff > 0 ? "up" : "down";
    throw new CourseError(
      `This loop has ${plural(ups, "Up block")} and ${plural(downs, "Down block")}. They must match so the track ends at the height it started. ` +
        (diff > 0
          ? `Add ${plural(diff, "more Down block")}, or swap ${diff === 1 ? "one" : diff} of the marked Up blocks for plain Track.`
          : `Add ${plural(-diff, "more Up block")}, or swap ${-diff === 1 ? "one" : -diff} of the marked Down blocks for plain Track.`),
      pos.filter((_, i) => kind[i] === extra),
    );
  }

  const cells: CourseCell[] = [];
  let h = 0;
  for (let i = 0; i < n; i++) {
    const prev = pos[(i - 1 + n) % n];
    const next = pos[(i + 1) % n];
    const inDir = dirBetween(prev, pos[i]);
    const outDir = dirBetween(pos[i], next);
    const hIn = h;
    if (kind[i] === "up") h += 1;
    if (kind[i] === "down") h -= 1;
    if (h < 0) {
      const p = pos[i];
      throw new CourseError(
        `The marked Down block (at ${p.x} ${p.y} ${p.z}) would take the track below the Station's level. Riding from the Station, every Down needs an Up before it. Move an Up block earlier, or swap this Down for an Up.`,
        [p],
      );
    }
    if ((kind[i] === "up" || kind[i] === "down") && inDir !== outDir) {
      const p = pos[i];
      throw new CourseError(
        `The marked ${kind[i] === "up" ? "Up" : "Down"} block (at ${p.x} ${p.y} ${p.z}) is on a corner. Hills can only go up or down on straight track. Swap it for a plain Track block, or move it to a straight part where the blocks before and after it are in a line.`,
        [p],
      );
    }
    cells.push({ pos: pos[i], kind: kind[i], inDir, outDir, hIn, hOut: h });
  }

  const base = pos[0].y;
  checkCrossings(cells, base);
  return { cells, pieces: buildPieces(cells, base), ...buildPath(cells, base) };
}

/** Bottom of the rail block for a cell. */
const railBottom = (c: CourseCell, base: number) => base + BASE_HEIGHT + Math.min(c.hIn, c.hOut);
const railTop = (c: CourseCell, base: number) => base + BASE_HEIGHT + Math.max(c.hIn, c.hOut);

/** Cells grouped by column (x, z). More than one cell in a column is a crossing. */
function columns(cells: CourseCell[]): Map<string, CourseCell[]> {
  const cols = new Map<string, CourseCell[]>();
  for (const c of cells) {
    const k = `${c.pos.x},${c.pos.z}`;
    cols.set(k, [...(cols.get(k) ?? []), c]);
  }
  return cols;
}

function checkCrossings(cells: CourseCell[], base: number): void {
  for (const col of columns(cells).values()) {
    if (col.length < 2) continue;
    const sorted = [...col].sort((a, b) => railBottom(a, base) - railBottom(b, base));
    for (let i = 1; i < sorted.length; i++) {
      const lower = sorted[i - 1];
      const upper = sorted[i];
      const gap = railBottom(upper, base) - railTop(lower, base);
      if (gap < CROSS_CLEARANCE) {
        const need = CROSS_CLEARANCE - gap;
        const p = upper.pos;
        throw new CourseError(
          `Where the tracks cross (marked, at ${p.x} ${p.z}), the top track needs to be ${plural(need, "block")} higher so riders below fit under it. Add ${plural(need, "more Up block")} on the way to the crossing, and the same number of Down blocks after it.`,
          [upper.pos, lower.pos],
        );
      }
    }
  }
}

const OPPOSITE: Record<Dir, Dir> = { n: "s", s: "n", e: "w", w: "e" };

function buildPieces(cells: CourseCell[], base: number): Piece[] {
  const pieces: Piece[] = [];
  const cols = columns(cells);
  for (const c of cells) {
    const railY = railBottom(c, base);
    const at = { x: c.pos.x, y: railY, z: c.pos.z };
    const booster = c.kind === "booster";
    if (c.kind === "up") pieces.push({ pos: at, type: "slope", shape: c.outDir });
    else if (c.kind === "down") pieces.push({ pos: at, type: "slope", shape: OPPOSITE[c.outDir] });
    else if (c.inDir === c.outDir) {
      pieces.push({ pos: at, type: "straight", shape: c.inDir === "n" || c.inDir === "s" ? "ns" : "ew", booster });
    } else {
      // Open sides: where we came from, and where we go.
      const sides = [OPPOSITE[c.inDir], c.outDir];
      pieces.push({ pos: at, type: "corner", shape: normaliseCorner(sides[0], sides[1]), booster });
    }

    // Supports. At a crossing only the lowest rail gets a post, starting above the highest ground
    // block in that column. The upper track gets a "deck" (a top-half slab) right under it, which
    // bridges the posts on either side and leaves headroom for riders on the lower track.
    const col = cols.get(`${c.pos.x},${c.pos.z}`)!;
    if (col.some((o) => railBottom(o, base) < railY)) {
      pieces.push({ pos: { x: c.pos.x, y: railY - 1, z: c.pos.z }, type: "support", shape: "deck" });
      continue;
    }
    const groundTop = Math.max(...col.map((o) => o.pos.y));
    for (let y = groundTop + 1; y < railY; y++) {
      // The block right under the rail is an oak plank block ("cap"); posts below it are oak fences.
      pieces.push({ pos: { x: c.pos.x, y, z: c.pos.z }, type: "support", shape: y === railY - 1 ? "cap" : "post" });
    }
  }
  return pieces;
}

/** Corners are named by their two open sides in clockwise order: ne, es, sw, wn. */
function normaliseCorner(a: Dir, b: Dir): string {
  const set = new Set([a, b]);
  if (set.has("n") && set.has("e")) return "ne";
  if (set.has("e") && set.has("s")) return "es";
  if (set.has("s") && set.has("w")) return "sw";
  return "wn";
}

/** Rail surface sits this far above the bottom of the rail block. */
export const RAIL_SURFACE = 0.125;
const ARC_STEPS = 6;

function buildPath(cells: CourseCell[], base: number): { path: PathPoint[]; length: number } {
  const pts: { x: number; y: number; z: number; cell: number }[] = [];
  cells.forEach((c, i) => {
    const cx = c.pos.x + 0.5;
    const cz = c.pos.z + 0.5;
    const baseY = base + BASE_HEIGHT + RAIL_SURFACE;
    const vin = DIR_VEC[c.inDir];
    const vout = DIR_VEC[c.outDir];
    // Entry point: middle of the edge we came in through.
    const ex = cx - vin.dx * 0.5;
    const ez = cz - vin.dz * 0.5;
    if (c.inDir === c.outDir) {
      const steps = c.hIn === c.hOut ? 1 : 4;
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        pts.push({ x: ex + vin.dx * t, y: baseY + c.hIn + (c.hOut - c.hIn) * t, z: ez + vin.dz * t, cell: i });
      }
    } else {
      // Quarter circle of radius 0.5 around the inner corner of the cell.
      const ox = cx - vin.dx * 0.5 + vout.dx * 0.5;
      const oz = cz - vin.dz * 0.5 + vout.dz * 0.5;
      // Start vector from arc centre to entry point is -vout*0.5; end vector is +vin*0.5.
      for (let k = 0; k < ARC_STEPS; k++) {
        const a = (k / ARC_STEPS) * (Math.PI / 2);
        const sx = -vout.dx * 0.5 * Math.cos(a) + vin.dx * 0.5 * Math.sin(a);
        const sz = -vout.dz * 0.5 * Math.cos(a) + vin.dz * 0.5 * Math.sin(a);
        pts.push({ x: ox + sx, y: baseY + c.hIn, z: oz + sz, cell: i });
      }
    }
  });
  // Close the loop back to the first point.
  const path: PathPoint[] = [];
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) s += dist(pts[i - 1], pts[i]);
    path.push({ ...pts[i], s });
  }
  const length = s + dist(pts[pts.length - 1], pts[0]);
  return { path, length };
}

const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export interface PathSample {
  x: number;
  y: number;
  z: number;
  /** Degrees, Minecraft convention: 0 = south (+z), 90 = west (-x). */
  yaw: number;
  /** Degrees, positive = nose down (Minecraft convention). */
  pitch: number;
  cell: number;
}

/** Position and facing at distance s along the course (wraps around the loop). */
export function sampleCourse(course: Course, s: number): PathSample {
  const { path, length } = course;
  s = ((s % length) + length) % length;
  // Binary search for the segment containing s.
  let lo = 0;
  let hi = path.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (path[mid].s <= s) lo = mid;
    else hi = mid - 1;
  }
  const a = path[lo];
  const b = lo + 1 < path.length ? path[lo + 1] : { ...path[0], s: length };
  const span = b.s - a.s;
  const t = span > 0 ? (s - a.s) / span : 0;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const horiz = Math.hypot(dx, dz);
  return {
    x: a.x + dx * t,
    y: a.y + dy * t,
    z: a.z + dz * t,
    yaw: (Math.atan2(-dx, dz) * 180) / Math.PI,
    pitch: (-Math.atan2(dy, horiz) * 180) / Math.PI,
    cell: a.cell,
  };
}
