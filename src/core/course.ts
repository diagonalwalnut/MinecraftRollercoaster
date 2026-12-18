import { MIN_LOOP_BLOCKS, loopCells, loopHeight, loopPath, loopRadius } from "./loop";
import { Pos, RAIL_SURFACE, TrackKind, isLevelAdjacent, keyPos } from "./types";

export { RAIL_SURFACE };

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

export type PieceType = "straight" | "corner" | "slope" | "support" | "loop";

export interface Piece {
  pos: Pos;
  type: PieceType;
  /**
   * straight: axis "ns"/"ew"; corner: the two open sides e.g. "ne"; slope: rising toward;
   * loop: the axis the loop runs along, "ns"/"ew".
   */
  shape: string;
  booster?: boolean;
  /** loop: plate tilt in 22.5 degree steps (0..7), rising toward the south (ns) or east (ew) end. */
  tilt?: number;
  /** Left out (instead of refusing the build) when something is already there. */
  optional?: boolean;
}

export interface PathPoint {
  x: number;
  y: number;
  z: number;
  /** Distance along the path from the start, in blocks. */
  s: number;
  /** Index of the course cell this point belongs to. */
  cell: number;
  /** On the circle of loop number `loop` (index into Course.loops). */
  loop?: number;
  /** Inside a loop: height in the loop / loop height (0 bottom, 1 top). */
  lift?: number;
}

/** A built loop-de-loop. */
export interface LoopInfo {
  /** First course cell of the Loop block row, and how many blocks it has. */
  start: number;
  len: number;
  dir: Dir;
  /** The side the loop steps over to (the rider's right). */
  right: Dir;
  radius: number;
  /** Middle of the circle, in world coordinates. */
  centre: { x: number; y: number; z: number };
}

/** Something that built, but not quite as laid out. */
export interface CourseWarning {
  message: string;
  at: Pos[];
}

export interface Course {
  cells: CourseCell[];
  pieces: Piece[];
  path: PathPoint[];
  length: number;
  loops: LoopInfo[];
  warnings: CourseWarning[];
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
  const warnings: CourseWarning[] = [];
  const loops = findLoops(cells, base, warnings);
  checkCrossings(cells, base);
  const pieces = buildPieces(cells, base, loops);
  return { cells, pieces, ...buildPath(cells, base, loops), loops, warnings };
}

const RIGHT_OF: Record<Dir, Dir> = { n: "e", e: "s", s: "w", w: "n" };

/**
 * Rows of Loop blocks become loops. A row shorter than MIN_LOOP_BLOCKS is built as plain track
 * with a warning. Loop blocks must run in a straight line.
 */
function findLoops(cells: CourseCell[], base: number, warnings: CourseWarning[]): LoopInfo[] {
  const loops: LoopInfo[] = [];
  const n = cells.length;
  for (let i = 0; i < n; i++) {
    if (cells[i].kind !== "loop" || (i > 0 && cells[i - 1].kind === "loop")) continue;
    let j = i;
    while (j < n && cells[j].kind === "loop") j++;
    const run = cells.slice(i, j);
    const len = run.length;
    if (len < MIN_LOOP_BLOCKS) {
      for (const c of run) c.kind = "track";
      warnings.push({
        message: `The marked row of ${plural(len, "Loop block")} is too short for a loop, so it was built as plain track. A loop needs at least ${MIN_LOOP_BLOCKS} Loop blocks in a straight line. Add ${plural(MIN_LOOP_BLOCKS - len, "more")} and rebuild to get the loop.`,
        at: run.map((c) => c.pos),
      });
      continue;
    }
    const dir = run[0].inDir;
    const bent = run.find((c) => c.inDir !== dir || c.outDir !== dir);
    if (bent) {
      const p = bent.pos;
      throw new CourseError(
        `The marked Loop block (at ${p.x} ${p.y} ${p.z}) is on a corner or the row bends there. All the Loop blocks of one loop must be in a straight line, and the track has to carry on straight after the last one. Straighten the row, or swap the marked block for plain Track.`,
        [p],
      );
    }
    const right = RIGHT_OF[dir];
    const d = DIR_VEC[dir];
    const r = DIR_VEC[right];
    const R = loopRadius(len);
    const surface = base + BASE_HEIGHT + RAIL_SURFACE + run[0].hIn;
    const ex = run[0].pos.x + 0.5 - d.dx * 0.5;
    const ez = run[0].pos.z + 0.5 - d.dz * 0.5;
    loops.push({
      start: i,
      len,
      dir,
      right,
      radius: R,
      centre: { x: ex + d.dx * (len / 2) + r.dx * 0.5, y: surface + R, z: ez + d.dz * (len / 2) + r.dz * 0.5 },
    });
    i = j - 1;
  }
  return loops;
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

function buildPieces(cells: CourseCell[], base: number, loops: LoopInfo[]): Piece[] {
  const pieces: Piece[] = [];
  const cols = columns(cells);
  for (const c of cells) {
    const railY = railBottom(c, base);
    const at = { x: c.pos.x, y: railY, z: c.pos.z };
    const booster = c.kind === "booster";
    if (c.kind === "loop") {
      // The loop's own rails are added below; this cell only gets its supports here.
    } else if (c.kind === "up") pieces.push({ pos: at, type: "slope", shape: c.outDir });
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
  for (const loop of loops) pieces.push(...loopPieces(cells, base, loop));
  return dedupe(pieces, cells);
}

const AXIS: Record<Dir, string> = { n: "ns", s: "ns", e: "ew", w: "ew" };

/** Which loop built a piece, for error messages. */
const loopOf = new WeakMap<Piece, LoopInfo>();

function loopPieces(cells: CourseCell[], base: number, loop: LoopInfo): Piece[] {
  const pieces: Piece[] = [];
  const r = DIR_VEC[loop.right];
  const positive = loop.dir === "s" || loop.dir === "e";
  for (const lc of loopCells(loop.len)) {
    const cell = cells[loop.start + lc.u];
    const railY = railBottom(cell, base);
    const pos = { x: cell.pos.x + r.dx * lc.lane, y: railY + lc.row, z: cell.pos.z + r.dz * lc.lane };
    switch (lc.kind) {
      case "flat":
        pieces.push({ pos, type: "straight", shape: AXIS[loop.dir] });
        break;
      case "jogOut":
        // Came in from behind, leaves toward the row (the rider's left).
        pieces.push({ pos, type: "corner", shape: normaliseCorner(OPPOSITE[loop.dir], OPPOSITE[loop.right]) });
        break;
      case "jogIn":
        // Came in from the right-hand lane, leaves straight ahead.
        pieces.push({ pos, type: "corner", shape: normaliseCorner(loop.right, loop.dir) });
        break;
      case "plate": {
        const tilt = positive ? lc.tilt! : (8 - lc.tilt!) % 8;
        pieces.push({ pos, type: "loop", shape: AXIS[loop.dir], tilt });
        break;
      }
    }
    // Posts under the side lane's bottom rails, from the ground up (the row's own posts are
    // already there). Left out where something is in the way.
    if (lc.lane === 1 && lc.row === 0) {
      for (let y = cell.pos.y + 1; y < railY; y++) {
        pieces.push({
          pos: { x: pos.x, y, z: pos.z },
          type: "support",
          shape: y === railY - 1 ? "cap" : "post",
          optional: true,
        });
      }
    }
  }
  for (const piece of pieces) loopOf.set(piece, loop);
  return pieces;
}

/** Two pieces in one block: an optional one gives way, otherwise the layout can't be built. */
function dedupe(pieces: Piece[], cells: CourseCell[]): Piece[] {
  const at = new Map<string, Piece>();
  const k = (p: Pos) => `${p.x},${p.y},${p.z}`;
  for (const piece of pieces) {
    const key = k(piece.pos);
    const other = at.get(key);
    if (!other) {
      at.set(key, piece);
      continue;
    }
    if (piece.optional) continue;
    if (other.optional) {
      at.set(key, piece);
      continue;
    }
    // Point the player at the loop that wants this space.
    const loop = loopOf.get(piece) ?? loopOf.get(other);
    if (loop) {
      const first = cells[loop.start].pos;
      throw new CourseError(
        `The loop that starts at ${first.x} ${first.y} ${first.z} doesn't have room. A loop of ${loop.len} blocks needs the space above its row and one block to the right of it (seen riding in), up to ${loopHeight(loop.len) + 1} blocks above the track, and another part of this track is in the way at ${piece.pos.x} ${piece.pos.y} ${piece.pos.z} (marked). Move the loop or the other track.`,
        [first, piece.pos],
      );
    }
    throw new CourseError(`Two parts of the track would be built in the same place, at ${piece.pos.x} ${piece.pos.y} ${piece.pos.z} (marked).`, [piece.pos]);
  }
  return [...at.values()];
}

/** Corners are named by their two open sides in clockwise order: ne, es, sw, wn. */
function normaliseCorner(a: Dir, b: Dir): string {
  const set = new Set([a, b]);
  if (set.has("n") && set.has("e")) return "ne";
  if (set.has("e") && set.has("s")) return "es";
  if (set.has("s") && set.has("w")) return "sw";
  return "wn";
}

const ARC_STEPS = 6;

function buildPath(cells: CourseCell[], base: number, loops: LoopInfo[]): { path: PathPoint[]; length: number } {
  const pts: { x: number; y: number; z: number; cell: number; loop?: number; lift?: number }[] = [];
  const loopAt = new Map(loops.map((l, li) => [l.start, li]));
  let skipUntil = -1;
  cells.forEach((c, i) => {
    if (i < skipUntil) return;
    const li = loopAt.get(i);
    if (li !== undefined) {
      const loop = loops[li];
      skipUntil = i + loop.len;
      const d = DIR_VEC[loop.dir];
      const r = DIR_VEC[loop.right];
      const ex = c.pos.x + 0.5 - d.dx * 0.5;
      const ez = c.pos.z + 0.5 - d.dz * 0.5;
      const y0 = base + BASE_HEIGHT + RAIL_SURFACE + c.hIn;
      for (const p of loopPath(loop.len)) {
        pts.push({
          x: ex + d.dx * p.u + r.dx * p.w,
          y: y0 + p.y,
          z: ez + d.dz * p.u + r.dz * p.w,
          cell: i + Math.min(loop.len - 1, Math.max(0, Math.floor(p.u))),
          ...(p.circle ? { loop: li, lift: p.y / (2 * loop.radius) } : {}),
        });
      }
      return;
    }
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
  /** Degrees, positive = nose down (Minecraft convention). In a loop it goes all the way round (-180..180). */
  pitch: number;
  cell: number;
  /** Index into Course.loops while on a loop's circle. */
  loop?: number;
  /** Inside a loop: height in the loop / loop height (0 bottom, 1 top). Otherwise 0. */
  lift: number;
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
  const x = a.x + dx * t;
  const y = a.y + dy * t;
  const z = a.z + dz * t;
  if (a.loop !== undefined) {
    // On a loop the cart keeps facing along the row and its pitch goes all the way round, so at
    // the top it is upside down rather than turned around.
    const v = DIR_VEC[course.loops[a.loop].dir];
    const along = dx * v.dx + dz * v.dz;
    const lift = (a.lift ?? 0) + ((b.loop !== undefined ? (b.lift ?? 0) : 0) - (a.lift ?? 0)) * t;
    return {
      x,
      y,
      z,
      yaw: (Math.atan2(-v.dx, v.dz) * 180) / Math.PI,
      pitch: (-Math.atan2(dy, along) * 180) / Math.PI,
      cell: a.cell,
      loop: a.loop,
      lift,
    };
  }
  const horiz = Math.hypot(dx, dz);
  return {
    x,
    y,
    z,
    yaw: (Math.atan2(-dx, dz) * 180) / Math.PI,
    pitch: (-Math.atan2(dy, horiz) * 180) / Math.PI,
    cell: a.cell,
    lift: 0,
  };
}
