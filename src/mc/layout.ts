import { Dimension, system } from "@minecraft/server";
import { Layout, LayoutData } from "../core/segments";
import { Pos, TrackKind, keyPos, posKey } from "../core/types";
import { GROUND_BLOCKS, STATE_COLOR, STATE_COMPLETE, STATE_LIT } from "./ids";
import { loadJson, saveJson } from "./storage";
import { blockAt, centre, withStates } from "./util";

const layouts = new Map<string, Layout>();

export function layoutFor(dim: Dimension): Layout {
  let l = layouts.get(dim.id);
  if (!l) {
    const data = loadJson<LayoutData>(`rc:layout:${dim.id}`);
    l = data ? Layout.fromData(data) : new Layout();
    layouts.set(dim.id, l);
    // Layouts saved by older versions may have joins that today's rules don't allow; settle them.
    const healed = l.heal();
    if (healed.redraw.length) {
      redraw(dim, l, healed.redraw);
      markDirty(dim);
    }
  }
  return l;
}

let dirty = new Set<string>();
function markDirty(dim: Dimension): void {
  if (dirty.size === 0) {
    // Save once at the end of the tick, however many blocks changed.
    system.run(() => {
      for (const id of dirty) {
        const l = layouts.get(id);
        if (l) saveJson(`rc:layout:${id}`, l.toData());
      }
      dirty = new Set();
    });
  }
  dirty.add(dim.id);
}

export function groundKind(typeId: string): TrackKind | undefined {
  return GROUND_BLOCKS[typeId];
}

/** Update the colour / lit / complete states of ground blocks to match the layout. */
export function redraw(dim: Dimension, layout: Layout, keys: Iterable<string>): void {
  for (const key of keys) {
    const look = layout.look(key);
    if (!look) continue;
    const block = blockAt(dim, keyPos(key));
    if (!block || block.typeId === "minecraft:golden_rail" || !groundKind(block.typeId)) continue;
    try {
      block.setPermutation(
        withStates(block.permutation, {
          [STATE_LIT]: look.lit,
          [STATE_COLOR]: look.color,
          [STATE_COMPLETE]: look.complete,
        }),
      );
    } catch {
      // Chunk unloaded or block changed under us; it will be fixed on the next change.
    }
  }
}

/** Sparkle wave in ride direction, a chime, done once when a loop closes. */
export function playLoopCompleteCue(dim: Dimension, cells: string[]): void {
  const first = keyPos(cells[0]);
  dim.playSound("random.levelup", centre(first), { volume: 1, pitch: 1.2 });
  let i = 0;
  const perTick = Math.max(1, Math.ceil(cells.length / 40)); // whole wave takes about 2 seconds
  const handle = system.runInterval(() => {
    for (let k = 0; k < perTick && i < cells.length; k++, i++) {
      const p = keyPos(cells[i]);
      try {
        dim.spawnParticle("minecraft:villager_happy", centre(p, 0.6));
        if (i % 4 === 0) dim.playSound("note.pling", centre(p), { volume: 0.4, pitch: 1 + i / cells.length });
      } catch {
        // unloaded
      }
    }
    if (i >= cells.length) system.clearRun(handle);
  }, 1);
}

export interface PlaceResult {
  closedSegment?: number;
  openedSegment?: number;
}

export function onGroundPlaced(dim: Dimension, p: Pos, kind: TrackKind): PlaceResult {
  const layout = layoutFor(dim);
  const change = layout.place(p, kind);
  redraw(dim, layout, change.redraw);
  markDirty(dim);
  if (change.branch) {
    dim.spawnParticle("minecraft:redstone_ore_dust_particle", centre(p, 0.6));
  }
  if (change.closedSegment !== undefined) {
    playLoopCompleteCue(dim, layout.segments.get(change.closedSegment)!.cells);
  }
  return { closedSegment: change.closedSegment };
}

export function onGroundBroken(dim: Dimension, p: Pos): PlaceResult {
  const layout = layoutFor(dim);
  const change = layout.remove(p);
  redraw(dim, layout, change.redraw);
  markDirty(dim);
  if (change.openedSegment !== undefined) {
    dim.playSound("note.bass", centre(p), { volume: 0.8, pitch: 0.6 });
  }
  if (change.closedSegment !== undefined) {
    // Breaking a wrongly joined block can let the rest of the track close the loop.
    playLoopCompleteCue(dim, layout.segments.get(change.closedSegment)!.cells);
  }
  return { openedSegment: change.openedSegment };
}

const COLOR_NAMES = ["red", "orange", "yellow", "lime", "cyan", "light blue", "blue", "purple", "magenta", "pink", "green", "brown", "white", "light gray", "gray", "black"];

/** Text for a player who taps a ground track block with an empty hand: what it's joined to. */
export function describeGround(dim: Dimension, p: Pos): string {
  const layout = layoutFor(dim);
  const key = posKey(p);
  const cell = layout.cells.get(key);
  if (!cell) return "This block isn't part of any track.";
  if (cell.seg === null) return "This block is dark: it touches track, but not the end of a stretch, so it isn't joined.";
  const s = layout.segments.get(cell.seg)!;
  const i = s.cells.indexOf(key);
  const joined: string[] = [];
  if (i > 0 || s.closed) joined.push(s.cells[(i - 1 + s.cells.length) % s.cells.length]);
  if (i < s.cells.length - 1 || s.closed) joined.push(s.cells[(i + 1) % s.cells.length]);
  const where = [...new Set(joined)].map((k) => k.replace(/,/g, " ")).join(" and ");
  const state = s.closed ? "a complete loop" : "an open stretch (not a loop yet)";
  return `${COLOR_NAMES[s.color]} track, ${s.cells.length} blocks, ${state}. This is block ${i + 1}; it joins ${where || "nothing yet"}.`;
}
