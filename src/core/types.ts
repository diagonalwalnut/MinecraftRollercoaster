/** Integer block position. */
export interface Pos {
  x: number;
  y: number;
  z: number;
}

/** What a ground layout block means for the ride. */
export type TrackKind = "track" | "up" | "down" | "booster";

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

export const isAdjacent = (a: Pos, b: Pos): boolean =>
  a.y === b.y && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) === 1;
