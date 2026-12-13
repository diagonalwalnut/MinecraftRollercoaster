import { Block, BlockPermutation, Dimension, Player } from "@minecraft/server";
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
