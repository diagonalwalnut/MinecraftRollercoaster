import { TrackKind } from "./types";

/**
 * Ride speed rules (from the plan):
 * - A speed multiplier starts at 1x.
 * - Each Down block adds 0.25x, up to 2x. Each Up block takes away 0.25x, down to 0.5x.
 * - Boosters (always on) add 0.25x per block, up to 2x.
 * - On flat track the multiplier slowly eases back toward 1x.
 * Actual speed eases toward the target so changes feel smooth.
 */
export const CRUISE_SPEED = 0.35; // blocks per tick (7 blocks/second)
export const STEP = 0.25;
export const MAX_MULT = 2;
export const MIN_MULT = 0.5;
/** How much the multiplier moves back toward 1x per flat block. */
export const FLAT_EASE = 0.05;
/** Fraction of the gap between current and target speed closed each tick. */
export const SPEED_EASE = 0.15;

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** New multiplier after the lead car enters a cell of this kind. */
export function nextMultiplier(mult: number, kind: TrackKind): number {
  switch (kind) {
    case "down":
    case "booster":
      return clamp(mult + STEP, MIN_MULT, MAX_MULT);
    case "up":
      return clamp(mult - STEP, MIN_MULT, MAX_MULT);
    case "loop":
      // A loop keeps the speed it was entered with (the train slows near the top on its own).
      return mult;
    default:
      if (Math.abs(mult - 1) <= FLAT_EASE) return 1;
      return mult > 1 ? mult - FLAT_EASE : mult + FLAT_EASE;
  }
}

/** One tick of speed easing toward the target. */
export function easeSpeed(speed: number, mult: number): number {
  const target = CRUISE_SPEED * mult;
  return speed + (target - speed) * SPEED_EASE;
}

/** Speed when the train must stop `remaining` blocks ahead (station braking). */
export function brakingSpeed(speed: number, remaining: number): number {
  return Math.min(speed, Math.max(0.03, remaining * 0.08));
}

/** How much slower the train goes at the very top of a loop (0.35 = 35% slower). */
export const LOOP_TOP_SLOWDOWN = 0.35;

/** Speed factor inside a loop, from lift = height in the loop / loop height (0 bottom, 1 top). */
export function loopFactor(lift: number): number {
  return 1 - LOOP_TOP_SLOWDOWN * clamp(lift, 0, 1);
}
