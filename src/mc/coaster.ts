import { Dimension, Player, system, world } from "@minecraft/server";
import { Course, CourseError, Piece, compileCourse } from "../core/course";
import { Pos, TrackKind, posKey } from "../core/types";
import { OAK_FENCE, OAK_PLANKS, RAIL, RAIL_SLOPE, STATE_BOOSTER, STATE_DIR, STATE_SHAPE, SUPPORT } from "./ids";
import { layoutFor } from "./layout";
import { deleteJson, loadJson, saveJson } from "./storage";
import { blockAt, centre, resolvePermutation, tell } from "./util";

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
}

export interface Coaster {
  record: CoasterRecord;
  course: Course;
}

const coasters = new Map<number, Coaster>();
let loaded = false;

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  const ids = loadJson<number[]>("rc:coasters") ?? [];
  for (const id of ids) {
    const record = loadJson<CoasterRecord>(`rc:coaster:${id}`);
    if (!record) continue;
    try {
      coasters.set(id, { record, course: compileCourse(record.loop, record.kinds, record.station) });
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
    case "support":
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

/**
 * Try to build a coaster from the closed loop the station touches.
 * Returns an error message for the player, or undefined when the build started.
 */
export function buildCoaster(dim: Dimension, station: Pos, player?: Player): string | undefined {
  ensureLoaded();
  if (busy) return "Another coaster is still being built. Try again in a moment.";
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
    return segments.length > 0
      ? "This loop isn't closed yet. Finish the track until it glows, then place the Station."
      : "Place the Station right next to a finished (glowing) track loop.";
  }
  if (coasterForSegment(dim, closed.id)) return "This loop already has a Station.";

  const kinds = closed.cells.map((k) => layout.kindAt(k)!);
  let course: Course;
  try {
    course = compileCourse(closed.cells, kinds, station);
  } catch (e) {
    if (e instanceof CourseError) return e.message;
    throw e;
  }

  // Check the space first so a blocked build changes nothing.
  for (const piece of course.pieces) {
    const block = blockAt(dim, piece.pos);
    if (!block) return "Part of the coaster is in an unloaded area. Move closer and try again.";
    if (!REPLACEABLE.has(block.typeId)) {
      const p = piece.pos;
      return `Something is in the way at ${p.x} ${p.y} ${p.z} (${block.typeId.replace("minecraft:", "")}). Clear the space above the track.`;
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
  };
  busy = true;
  system.runJob(
    (function* () {
      try {
        for (const piece of course.pieces) {
          const block = blockAt(dim, piece.pos);
          if (!block) continue;
          if (block.typeId !== "minecraft:air") {
            record.replaced.push([posKey(piece.pos), block.typeId, block.permutation.getAllStates()]);
          }
          block.setPermutation(piecePermutation(piece));
          record.placed.push(posKey(piece.pos));
          yield;
        }
        coasters.set(id, { record, course });
        saveJson(`rc:coaster:${id}`, record);
        saveIndex();
        dim.playSound("random.levelup", centre(station), { pitch: 0.8 });
        tell(player, "Coaster built! Use the Station to board and launch.");
      } finally {
        busy = false;
      }
    })(),
  );
  return undefined;
}

export function tearDownCoaster(dim: Dimension, coaster: Coaster, player?: Player): void {
  const { record } = coaster;
  coasters.delete(record.id);
  deleteJson(`rc:coaster:${record.id}`);
  saveIndex();
  const replaced = new Map(record.replaced.map(([k, t, s]) => [k, { t, s }]));
  const ours = new Set([RAIL, RAIL_SLOPE, SUPPORT, OAK_PLANKS, OAK_FENCE]);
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
      tell(player, "Coaster removed. The ground track is still there.");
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
