import { Dimension, Player, system, world } from "@minecraft/server";
import { BASE_HEIGHT, Course, CourseError, Piece, compileCourse } from "../core/course";
import { Pos, TrackKind, keyPos, posKey } from "../core/types";
import { GROUND_BLOCKS, OAK_FENCE, OAK_PLANKS, OAK_SLAB, SLAB_HALF, RAIL, RAIL_LOOP, RAIL_SLOPE, STATE_AXIS, STATE_BOOSTER, STATE_DIR, STATE_SHAPE, STATE_TILT, SUPPORT } from "./ids";
import { layoutFor, redraw } from "./layout";
import { deleteJson, loadJson, saveJson } from "./storage";
import { blockAt, centre, markProblems, resolvePermutation, tell } from "./util";

/** A built coaster, as saved in the world. */
export interface CoasterRecord {
  id: number;
  dim: string;
  station: Pos;
  segment: number;
  loop: string[];
  kinds: TrackKind[];
  /** Blocks the build replaced: [key, typeId, states]. Air is not recorded. */
  replaced: [string, string, Record<string, boolean | number | string>][];
  /** Keys of every block the build placed, so teardown only removes its own blocks. */
  placed: string[];
  /** Block type of each ground layout block (same order as loop), restored on teardown. */
  ground?: string[];
}

export interface Coaster {
  record: CoasterRecord;
  course: Course;
}

const coasters = new Map<number, Coaster>();
/** Every position that belongs to a built coaster (built pieces, ground fences, station) -> coaster id. */
const byPos = new Map<string, number>();
let loaded = false;

const dimKey = (dim: string, key: string) => `${dim}|${key}`;

function indexCoaster(c: Coaster): void {
  const { record } = c;
  for (const k of [...record.placed, ...record.loop, posKey(record.station)]) byPos.set(dimKey(record.dim, k), record.id);
}

function unindexCoaster(c: Coaster): void {
  for (const [k, id] of byPos) if (id === c.record.id) byPos.delete(k);
}

/** The built coaster that owns this block position, if any. */
export function coasterAt(dim: Dimension, p: Pos): Coaster | undefined {
  ensureLoaded();
  const id = byPos.get(dimKey(dim.id, posKey(p)));
  return id === undefined ? undefined : coasters.get(id);
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  const ids = loadJson<number[]>("rc:coasters") ?? [];
  for (const id of ids) {
    const record = loadJson<CoasterRecord>(`rc:coaster:${id}`);
    if (!record) continue;
    try {
      const c = { record, course: compileCourse(record.loop, record.kinds, record.station) };
      coasters.set(id, c);
      indexCoaster(c);
    } catch {
      // Saved layout no longer compiles (shouldn't happen); leave it out.
    }
  }
}

function saveIndex(): void {
  saveJson("rc:coasters", [...coasters.keys()]);
}

export function allCoasters(): Coaster[] {
  ensureLoaded();
  return [...coasters.values()];
}

export function coasterAtStation(dim: Dimension, p: Pos): Coaster | undefined {
  return allCoasters().find((c) => c.record.dim === dim.id && posKey(c.record.station) === posKey(p));
}

export function coasterForSegment(dim: Dimension, segment: number): Coaster | undefined {
  return allCoasters().find((c) => c.record.dim === dim.id && c.record.segment === segment);
}

function piecePermutation(piece: Piece) {
  switch (piece.type) {
    case "straight":
    case "corner":
      return resolvePermutation(RAIL, { [STATE_SHAPE]: piece.shape, [STATE_BOOSTER]: !!piece.booster });
    case "slope":
      return resolvePermutation(RAIL_SLOPE, { [STATE_DIR]: piece.shape });
    case "loop":
      return resolvePermutation(RAIL_LOOP, { [STATE_AXIS]: piece.shape, [STATE_TILT]: piece.tilt ?? 0 });
    case "support":
      if (piece.shape === "deck") return resolvePermutation(OAK_SLAB, { [SLAB_HALF]: "top" });
      return resolvePermutation(piece.shape === "cap" ? OAK_PLANKS : OAK_FENCE);
  }
}

/** Blocks that a build may replace without asking. */
const REPLACEABLE = new Set([
  "minecraft:air",
  "minecraft:short_grass",
  "minecraft:tall_grass",
  "minecraft:fern",
  "minecraft:large_fern",
  "minecraft:snow_layer",
  "minecraft:deadbush",
]);

let busy = false;
let onBuilt: ((c: Coaster) => void) | undefined;
/** Called once a build finishes (used to park a train at the Station). */
export function setOnBuilt(fn: (c: Coaster) => void): void {
  onBuilt = fn;
}

/**
 * Try to build a coaster from the closed loop the station touches.
 * Returns the problem (a message for the player and the blocks to mark), or undefined when the
 * build started.
 */
export interface BuildProblem {
  message: string;
  at: Pos[];
}

export function buildCoaster(dim: Dimension, station: Pos, player?: Player): BuildProblem | undefined {
  ensureLoaded();
  const problem = (message: string, at: Pos[] = []): BuildProblem => ({ message, at });
  if (busy) return problem("Another coaster is still being built. Try again in a moment.");
  const layout = layoutFor(dim);

  // Which complete loop does the station touch?
  const neighbours = [
    { x: station.x, y: station.y, z: station.z - 1 },
    { x: station.x + 1, y: station.y, z: station.z },
    { x: station.x, y: station.y, z: station.z + 1 },
    { x: station.x - 1, y: station.y, z: station.z },
  ];
  const segments = neighbours.map((n) => layout.segmentAt(n)).filter((s) => s !== undefined);
  const closed = segments.find((s) => s.closed);
  if (!closed) {
    if (segments.length === 0) {
      return problem(
        "There's no track next to the Station. Place it right beside a flat Track block of a finished loop, on the same level.",
        [station],
      );
    }
    // Mark the two loose ends of the track the Station touches.
    const seg = segments[0]!;
    const ends = [seg.cells[0], seg.cells[seg.cells.length - 1]].map(keyPos);
    return problem(
      "This track isn't a closed loop yet. The marked blocks are its loose ends: keep placing track from one until it reaches the other. The whole track glows and sparkles when the loop closes. Then place the Station again.",
      ends,
    );
  }
  if (coasterForSegment(dim, closed.id)) return problem("This loop already has a Station. Each loop can have only one.", [station]);

  const kinds = closed.cells.map((k) => layout.kindAt(k)!);
  let course: Course;
  try {
    course = compileCourse(closed.cells, kinds, station);
  } catch (e) {
    if (e instanceof CourseError) return problem(e.message, e.at);
    throw e;
  }

  // Check the space first so a blocked build changes nothing.
  for (const piece of course.pieces) {
    const block = blockAt(dim, piece.pos);
    if (!block) return problem("Part of the coaster is in an unloaded area. Move closer to the track and try again.");
    if (piece.optional) continue;
    if (!REPLACEABLE.has(block.typeId)) {
      const p = piece.pos;
      const name = block.typeId.replace("minecraft:", "").replace(/_/g, " ");
      return problem(
        `A block is in the way of the coaster: ${name} at ${p.x} ${p.y} ${p.z} (marked). The coaster is built ${BASE_HEIGHT} blocks above the track, plus the height of any hills, so that space must be empty. Break the marked block and place the Station again.`,
        [p],
      );
    }
  }

  ensureLoaded();
  const id = Math.max(0, ...coasters.keys()) + 1;
  const record: CoasterRecord = {
    id,
    dim: dim.id,
    station,
    segment: closed.id,
    loop: [...closed.cells],
    kinds,
    replaced: [],
    placed: [],
    ground: closed.cells.map((k) => blockAt(dim, keyPos(k))?.typeId ?? `rc:${layout.kindAt(k)}`),
  };
  busy = true;
  system.runJob(
    (function* () {
      try {
        for (const piece of course.pieces) {
          const block = blockAt(dim, piece.pos);
          if (!block) continue;
          // Optional pieces (posts beside a loop) give way to whatever is already there.
          if (piece.optional && !REPLACEABLE.has(block.typeId)) continue;
          if (block.typeId !== "minecraft:air") {
            record.replaced.push([posKey(piece.pos), block.typeId, block.permutation.getAllStates()]);
          }
          block.setPermutation(piecePermutation(piece));
          record.placed.push(posKey(piece.pos));
          yield;
        }
        // The ground layout becomes the bottom of each fence post. It comes back on teardown.
        for (const key of record.loop) {
          const block = blockAt(dim, keyPos(key));
          if (block) block.setPermutation(resolvePermutation(OAK_FENCE));
          yield;
        }
        const built = { record, course };
        coasters.set(id, built);
        indexCoaster(built);
        saveJson(`rc:coaster:${id}`, record);
        saveIndex();
        dim.playSound("random.levelup", centre(station), { pitch: 0.8 });
        tell(player, "Coaster built! Climb into a car (use it) or use the Station to ride.");
        for (const w of course.warnings) {
          tell(player, `§e${w.message}`);
          markProblems(dim, w.at);
        }
        onBuilt?.(built);
      } finally {
        busy = false;
      }
    })(),
  );
  return undefined;
}

export function tearDownCoaster(dim: Dimension, coaster: Coaster, player?: Player): void {
  const { record } = coaster;
  if (!coasters.has(record.id)) return; // already torn down
  coasters.delete(record.id);
  unindexCoaster(coaster);
  deleteJson(`rc:coaster:${record.id}`);
  saveIndex();
  const replaced = new Map(record.replaced.map(([k, t, s]) => [k, { t, s }]));
  const ours = new Set([RAIL, RAIL_SLOPE, RAIL_LOOP, SUPPORT, OAK_PLANKS, OAK_FENCE, OAK_SLAB]);
  system.runJob(
    (function* () {
      for (const key of record.placed) {
        const [x, y, z] = key.split(",").map(Number);
        const block = blockAt(dim, { x, y, z });
        if (!block || !ours.has(block.typeId)) continue;
        const old = replaced.get(key);
        try {
          block.setPermutation(old ? resolvePermutation(old.t, old.s) : resolvePermutation("minecraft:air"));
        } catch {
          block.setPermutation(resolvePermutation("minecraft:air"));
        }
        yield;
      }
      // Put the ground layout blocks back, lit and glowing as before.
      const layout = layoutFor(dim);
      record.loop.forEach((key, i) => {
        const block = blockAt(dim, keyPos(key));
        // Only put it back where our fence still is, or where the player just broke it.
        if (!block || (block.typeId !== OAK_FENCE && block.typeId !== "minecraft:air")) return;
        const typeId = record.ground?.[i] ?? `rc:${record.kinds[i]}`;
        block.setPermutation(resolvePermutation(GROUND_BLOCKS[typeId] ? typeId : `rc:${record.kinds[i]}`));
      });
      redraw(dim, layout, record.loop);
      tell(player, "Coaster removed. The track is back on the ground, ready to build again.");
    })(),
  );
}

export function coasterById(id: number): Coaster | undefined {
  ensureLoaded();
  return coasters.get(id);
}

export function dimensionOf(c: Coaster): Dimension {
  return world.getDimension(c.record.dim);
}
