/** Integer block position. */
export interface Pos {
  x: number;
  y: number;
  z: number;
}

/** What a ground layout block means for the ride. */
export type TrackKind = "track" | "up" | "down" | "booster" | "loop";

/** Rail surface sits this far above the bottom of a flat rail block. */
export const RAIL_SURFACE = 0.125;

export const posKey = (p: Pos): string => `${p.x},${p.y},${p.z}`;

export const keyPos = (k: string): Pos => {
  const [x, y, z] = k.split(",").map(Number);
  return { x, y, z };
};

/** The four horizontal neighbours, same Y. Order: north, east, south, west. */
export const horizontalNeighbours = (p: Pos): Pos[] => [
  { x: p.x, y: p.y, z: p.z - 1 },
  { x: p.x + 1, y: p.y, z: p.z },
  { x: p.x, y: p.y, z: p.z + 1 },
  { x: p.x - 1, y: p.y, z: p.z },
];

/**
 * Neighbours a ground track block can connect to: the four sides, on the same level or one
 * block up or down. Track can follow the ground, and a block stacked on top of another track
 * lets a second track cross over it. Straight up/down never connects.
 */
export const layoutNeighbours = (p: Pos): Pos[] =>
  [0, 1, -1].flatMap((dy) => horizontalNeighbours({ x: p.x, y: p.y + dy, z: p.z }));

/** Side by side, same level or one block up/down. */
export const isAdjacent = (a: Pos, b: Pos): boolean =>
  Math.abs(a.y - b.y) <= 1 && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) === 1;

/** Side by side on the same level. */
export const isLevelAdjacent = (a: Pos, b: Pos): boolean =>
  a.y === b.y && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) === 1;
