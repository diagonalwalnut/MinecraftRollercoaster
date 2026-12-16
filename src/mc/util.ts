import { Block, BlockPermutation, Dimension, Player, system } from "@minecraft/server";
import { Pos } from "../core/types";

type StateValue = boolean | number | string;

/** Custom block states aren't in the vanilla typings, so go through a loose signature. */
export function withStates(perm: BlockPermutation, states: Record<string, StateValue>): BlockPermutation {
  let p = perm;
  for (const [k, v] of Object.entries(states)) {
    p = (p as unknown as { withState(n: string, v: StateValue): BlockPermutation }).withState(k, v);
  }
  return p;
}

export function resolvePermutation(typeId: string, states?: Record<string, StateValue>): BlockPermutation {
  return (BlockPermutation as unknown as { resolve(t: string, s?: Record<string, StateValue>): BlockPermutation }).resolve(
    typeId,
    states,
  );
}

/** Get a block, or undefined if its chunk isn't loaded. */
export function blockAt(dim: Dimension, p: Pos): Block | undefined {
  try {
    return dim.getBlock(p);
  } catch {
    return undefined;
  }
}

export function tell(player: Player | undefined, text: string): void {
  player?.sendMessage(`§6[Coaster]§r ${text}`);
}

export const centre = (p: Pos, dy = 0.5) => ({ x: p.x + 0.5, y: p.y + dy, z: p.z + 0.5 });

/**
 * Marks problem blocks for a while: angry-villager puffs on the block and a red dust column above
 * it, so it can be found from a distance. Also plays a low note at each one.
 */
export function markProblems(dim: Dimension, at: Pos[], seconds = 15): void {
  const spots = at.slice(0, 16);
  if (spots.length === 0) return;
  for (const p of spots) {
    try {
      dim.playSound("note.bass", centre(p), { volume: 1, pitch: 0.5 });
    } catch {
      // unloaded
    }
  }
  let ticks = 0;
  const id = system.runInterval(() => {
    ticks += 10;
    if (ticks > seconds * 20) {
      system.clearRun(id);
      return;
    }
    for (const p of spots) {
      try {
        dim.spawnParticle("minecraft:villager_angry", centre(p, 1.2));
        for (let dy = 1.5; dy <= 6; dy += 0.75) dim.spawnParticle("minecraft:redstone_ore_dust_particle", centre(p, dy));
      } catch {
        // chunk unloaded; skip this spot
      }
    }
  }, 10);
}
