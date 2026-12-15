import { Pos, TrackKind, isAdjacent, keyPos, layoutNeighbours, posKey } from "./types";

/**
 * Ground-layout bookkeeping. Pure logic, no Minecraft imports, so it can be unit tested.
 *
 * Rules (from the plan):
 * - Blocks connect side by side (N/E/S/W) on the same Y, or one block up or down (to follow the
 *   ground, or to cross over another track by stacking a block on top of it).
 * - A new block lights up only when it touches an *end* of an open segment.
 * - A lone block (no track neighbours) starts a new segment with a new colour.
 * - A block that touches track but no segment end would make a branch, so it stays dark.
 * - Touching ends of two segments merges them; the older segment's colour and direction win.
 * - Touching both ends of the same segment (3+ blocks) closes the loop.
 * - Breaking a block splits its segment (or opens a closed loop).
 */

export const COLOR_COUNT = 16;

export interface Segment {
  id: number;
  color: number;
  /** Ordered cell keys. Ride direction is this order. */
  cells: string[];
  closed: boolean;
}

export interface Cell {
  key: string;
  kind: TrackKind;
  /** Segment id, or null for a dark (branch) block. */
  seg: number | null;
}

/** What the caller should show after a change. */
export interface LayoutChange {
  /** Cells whose colour/lit/complete state must be redrawn. */
  redraw: string[];
  /** Segment that just closed into a loop, if any. */
  closedSegment?: number;
  /** Segment that was a closed loop and is now open, if any. */
  openedSegment?: number;
  /** The placed block was refused as a branch. */
  branch?: boolean;
}

export interface CellLook {
  lit: boolean;
  color: number;
  complete: boolean;
}

export interface LayoutData {
  nextId: number;
  segments: Segment[];
  cells: { key: string; kind: TrackKind; seg: number | null }[];
}

export class Layout {
  private nextId = 1;
  readonly segments = new Map<number, Segment>();
  readonly cells = new Map<string, Cell>();

  static fromData(data: LayoutData): Layout {
    const l = new Layout();
    l.nextId = data.nextId;
    for (const s of data.segments) l.segments.set(s.id, { ...s, cells: [...s.cells] });
    for (const c of data.cells) l.cells.set(c.key, { ...c });
    return l;
  }

  toData(): LayoutData {
    return {
      nextId: this.nextId,
      segments: [...this.segments.values()],
      cells: [...this.cells.values()],
    };
  }

  look(key: string): CellLook | undefined {
    const c = this.cells.get(key);
    if (!c) return undefined;
    if (c.seg === null) return { lit: false, color: 0, complete: false };
    const s = this.segments.get(c.seg)!;
    return { lit: true, color: s.color, complete: s.closed };
  }

  segmentAt(p: Pos): Segment | undefined {
    const c = this.cells.get(posKey(p));
    return c && c.seg !== null ? this.segments.get(c.seg) : undefined;
  }

  kindAt(key: string): TrackKind | undefined {
    return this.cells.get(key)?.kind;
  }

  private newColor(): number {
    const used = new Set([...this.segments.values()].map((s) => s.color));
    for (let c = 0; c < COLOR_COUNT; c++) if (!used.has(c)) return c;
    return this.nextId % COLOR_COUNT;
  }

  private newSegment(cells: string[]): Segment {
    const s: Segment = { id: this.nextId++, color: this.newColor(), cells, closed: false };
    this.segments.set(s.id, s);
    for (const k of cells) this.cells.get(k)!.seg = s.id;
    return s;
  }

  place(p: Pos, kind: TrackKind): LayoutChange {
    const key = posKey(p);
    if (this.cells.has(key)) this.remove(p);
    this.cells.set(key, { key, kind, seg: null });

    const neighbours = layoutNeighbours(p)
      .map((n) => this.cells.get(posKey(n)))
      .filter((c): c is Cell => c !== undefined);

    // Ends of open segments that this block touches.
    const ends: { seg: Segment; atStart: boolean; atEnd: boolean }[] = [];
    for (const n of neighbours) {
      if (n.seg === null) continue;
      const s = this.segments.get(n.seg)!;
      if (s.closed) continue;
      const atStart = s.cells[0] === n.key;
      const atEnd = s.cells[s.cells.length - 1] === n.key;
      if (atStart || atEnd) ends.push({ seg: s, atStart, atEnd });
    }

    if (ends.length === 0) {
      if (neighbours.length > 0) return { redraw: [key], branch: true };
      this.newSegment([key]);
      return { redraw: [key] };
    }

    // Closing a loop takes priority: touches both ends of the same segment of 3+ blocks.
    for (const e of ends) {
      const s = e.seg;
      if (s.cells.length < 3) continue;
      const first = keyPos(s.cells[0]);
      const last = keyPos(s.cells[s.cells.length - 1]);
      if (isAdjacent(p, first) && isAdjacent(p, last)) {
        s.cells.push(key);
        s.closed = true;
        this.cells.get(key)!.seg = s.id;
        return { redraw: [...s.cells], closedSegment: s.id };
      }
    }

    // Distinct segments touched, oldest first.
    const bySeg = new Map<number, (typeof ends)[number]>();
    for (const e of ends) if (!bySeg.has(e.seg.id)) bySeg.set(e.seg.id, e);
    const touched = [...bySeg.values()].sort((a, b) => a.seg.id - b.seg.id);

    const a = touched[0];
    if (touched.length === 1) {
      // Extend. Prefer the end so the ride direction stays as laid.
      if (a.atEnd) a.seg.cells.push(key);
      else a.seg.cells.unshift(key);
      this.cells.get(key)!.seg = a.seg.id;
      return { redraw: [key] };
    }

    // Merge the two oldest segments through the new block. A keeps its colour and direction.
    const b = touched[1];
    const bCells = [...b.seg.cells];
    let merged: string[];
    if (a.atEnd) {
      // A..., new, then B starting from the touched end.
      merged = [...a.seg.cells, key, ...(b.atStart ? bCells : bCells.reverse())];
    } else {
      // B ending at the touched end, new, A...
      merged = [...(b.atEnd ? bCells : bCells.reverse()), key, ...a.seg.cells];
    }
    this.segments.delete(b.seg.id);
    a.seg.cells = merged;
    for (const k of merged) this.cells.get(k)!.seg = a.seg.id;
    return { redraw: [key, ...bCells] };
  }

  remove(p: Pos): LayoutChange {
    const key = posKey(p);
    const cell = this.cells.get(key);
    if (!cell) return { redraw: [] };
    this.cells.delete(key);
    if (cell.seg === null) return { redraw: [] };

    const s = this.segments.get(cell.seg)!;
    const i = s.cells.indexOf(key);
    if (s.closed) {
      // Open the loop: the track now runs from the block after the gap round to the block before it.
      s.cells = [...s.cells.slice(i + 1), ...s.cells.slice(0, i)];
      s.closed = false;
      if (s.cells.length === 0) this.segments.delete(s.id);
      return { redraw: [...s.cells], openedSegment: s.id };
    }

    const left = s.cells.slice(0, i);
    const right = s.cells.slice(i + 1);
    if (left.length > 0) {
      s.cells = left;
      if (right.length > 0) {
        this.newSegment(right);
        return { redraw: right };
      }
      return { redraw: [] };
    }
    if (right.length > 0) {
      s.cells = right;
      return { redraw: [] };
    }
    this.segments.delete(s.id);
    return { redraw: [] };
  }
}
