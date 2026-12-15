import { TrackKind } from "../core/types";

export const NS = "rc";

/** Ground layout blocks and what they mean. */
export const GROUND_BLOCKS: Record<string, TrackKind> = {
  "rc:track": "track",
  "rc:up": "up",
  "rc:down": "down",
  "rc:booster": "booster",
  // A vanilla powered rail in the layout also counts as a booster. It has no colour states.
  "minecraft:golden_rail": "booster",
};

export const STATION = "rc:station";
export const RAIL = "rc:rail";
export const RAIL_SLOPE = "rc:rail_slope";
export const SUPPORT = "rc:support";
/** Vanilla wood used for the built coaster: planks under the rails, fence posts below. */
export const OAK_PLANKS = "minecraft:oak_planks";
export const OAK_FENCE = "minecraft:oak_fence";
/** Top-half slab under an upper track where it crosses over another. */
export const OAK_SLAB = "minecraft:oak_slab";
export const SLAB_HALF = "minecraft:vertical_half";
export const CART = "rc:cart";

export const STATE_COLOR = "rc:color";
export const STATE_LIT = "rc:lit";
export const STATE_COMPLETE = "rc:complete";
export const STATE_SHAPE = "rc:shape";
export const STATE_BOOSTER = "rc:booster";
export const STATE_DIR = "rc:dir";

export const PROP_PITCH = "rc:pitch";
