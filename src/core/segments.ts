import { Pos, TrackKind, isAdjacent, keyPos, layoutNeighbours, posKey } from "./types";

const axisBetween = (a: Pos, b: Pos): "x" | "z" => (a.x !== b.x ? "x" : "z");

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

  // ---- crossings -------------------------------------------------------------------------
  // A track block stacked directly on top of another track block is a crossing. The lower
  // ("covered") cell and the upper ("stacked") cell both sit next to the same four side cells, so
  // without extra rules the side cells could join the wrong one. The rules: each of the two only
  // runs straight, and they use opposite axes (one north-south, the other east-west).

  private above(p: Pos): Cell | undefined {
    return this.cells.get(posKey({ x: p.x, y: p.y + 1, z: p.z }));
  }

  private below(p: Pos): Cell | undefined {
    return this.cells.get(posKey({ x: p.x, y: p.y - 1, z: p.z }));
  }

  /** The cells joined to this one in its segment (one or two). */
  private chainNeighbours(key: string): string[] {
    const c = this.cells.get(key);
    if (!c || c.seg === null) return [];
    const s = this.segments.get(c.seg)!;
    const i = s.cells.indexOf(key);
    const out: string[] = [];
    if (i > 0) out.push(s.cells[i - 1]);
    else if (s.closed) out.push(s.cells[s.cells.length - 1]);
    if (i < s.cells.length - 1) out.push(s.cells[i + 1]);
    else if (s.closed) out.push(s.cells[0]);
    return out.filter((k) => k !== key);
  }

  /** "x" or "z": the axis a cell runs along, if it has joined neighbours on one axis only. */
  private axisOf(key: string): "x" | "z" | "mixed" | undefined {
    const here = keyPos(key);
    const axes = new Set(this.chainNeighbours(key).map((k) => axisBetween(here, keyPos(k))));
    if (axes.size === 0) return undefined;
    return axes.size === 1 ? [...axes][0] : "mixed";
  }

  /** May a block at p join the existing cell n? */
  private canLink(p: Pos, n: Cell): boolean {
    const np = keyPos(n.key);
    const axis = axisBetween(np, p);
    // n is covered or stacked: it must stay straight, on the axis opposite its partner's.
    for (const partner of [this.above(np), this.below(np)]) {
      if (!partner) continue;
      const own = this.axisOf(n.key);
      if (own !== undefined && own !== axis) return false;
      const theirs = this.axisOf(partner.key);
      if (theirs !== undefined && theirs === axis) return false;
    }
    // p itself is covered or stacked: same rule from its side.
    for (const partner of [this.above(p), this.below(p)]) {
      if (!partner || partner.key === n.key) continue;
      const theirs = this.axisOf(partner.key);
      if (theirs !== undefined && theirs === axis) return false;
    }
    return true;
  }

  place(p: Pos, kind: TrackKind): LayoutChange {
    return this.relink(this.placeOne(p, kind), posKey(p));
  }

  remove(p: Pos): LayoutChange {
    return this.relink(this.removeOne(p));
  }

  /**
   * Dark blocks are retried after every change, oldest first, until nothing more joins. A loop
   * that opens (a block broken, or a crossing added) lets blocks that were left dark join up.
   */
  /** Re-check the whole layout (used after loading saved data from older versions). */
  heal(): LayoutChange {
    return this.relink({ redraw: [] });
  }

  /**
   * After every change the layout settles itself, repeating until nothing changes:
   * 1. joins that break the crossing rules are cut (so older saved layouts fix themselves),
   * 2. dark blocks are retried, oldest first,
   * 3. segment ends that sit next to each other are joined, and a segment whose two ends meet
   *    closes into a loop.
   */
  private relink(change: LayoutChange, placedKey?: string): LayoutChange {
    const redraw = new Set(change.redraw);
    let closedSegment = change.closedSegment;
    let openedSegment = change.openedSegment;
    const note = (r: LayoutChange) => {
      r.redraw.forEach((k) => redraw.add(k));
      if (r.closedSegment !== undefined) closedSegment = r.closedSegment;
      if (r.openedSegment !== undefined) openedSegment = r.openedSegment;
    };
    for (let round = 0; round < 2000; round++) {
      let changed = false;

      const cut = this.cutBadJoins();
      if (cut.redraw.length) {
        changed = true;
        note(cut);
      }

      for (const c of [...this.cells.values()]) {
        if (c.seg !== null) continue;
        const pos = keyPos(c.key);
        const before = this.cells.size;
        this.cells.delete(c.key);
        const r = this.placeOne(pos, c.kind);
        if (this.cells.get(c.key)?.seg === null || this.cells.size !== before) continue;
        changed = true;
        note(r);
      }

      const joined = this.joinEnds();
      if (joined.redraw.length) {
        changed = true;
        note(joined);
      }

      if (!changed) break;
    }
    if (closedSegment !== undefined && openedSegment === closedSegment) openedSegment = undefined;
    const closedNow = closedSegment !== undefined && this.segments.get(closedSegment)?.closed;
    return {
      redraw: [...redraw],
      closedSegment: closedNow ? closedSegment : undefined,
      openedSegment,
      branch: placedKey !== undefined && this.cells.get(placedKey)?.seg === null && change.branch,
    };
  }

  /** May the existing cells a and b be joined to each other? */
  private canJoin(a: Cell, b: Cell): boolean {
    const pa = keyPos(a.key);
    const pb = keyPos(b.key);
    return isAdjacent(pa, pb) && this.canLink(pa, b) && this.canLink(pb, a);
  }

  /** Cut the join between u and v (consecutive in segment s). */
  private cutJoin(s: Segment, u: string, v: string): LayoutChange {
    let i = s.cells.indexOf(u);
    let j = s.cells.indexOf(v);
    if (i > j) [i, j] = [j, i];
    const wrap = s.closed && i === 0 && j === s.cells.length - 1;
    if (s.closed) {
      s.closed = false;
      if (!wrap) s.cells = [...s.cells.slice(j), ...s.cells.slice(0, j)];
      return { redraw: [...s.cells], openedSegment: s.id };
    }
    const right = s.cells.slice(j);
    s.cells = s.cells.slice(0, j);
    this.newSegment(right);
    return { redraw: right };
  }

  /** Cut joins at crossings that run round a corner or along the same axis as the other track. */
  private cutBadJoins(): LayoutChange {
    const redraw: string[] = [];
    let openedSegment: number | undefined;
    for (const c of [...this.cells.values()]) {
      if (c.seg === null) continue;
      const pos = keyPos(c.key);
      const partner = this.above(pos) ?? this.below(pos);
      if (!partner) continue;
      const mine = this.axisOf(c.key);
      const theirs = this.axisOf(partner.key);
      const links = this.chainNeighbours(c.key);
      let bad: string[] = [];
      if (mine === "mixed") {
        // Keep the join that runs across the other track; cut the one that runs along it.
        bad = links.filter((k) => theirs !== undefined && theirs !== "mixed" && axisBetween(pos, keyPos(k)) === theirs);
        if (bad.length === 0) bad = [links[links.length - 1]];
      } else if (mine !== undefined && mine === theirs && this.below(pos)) {
        // Both run the same way: the top block gives way.
        bad = links;
      }
      for (const k of bad) {
        const seg = this.segments.get(c.seg!);
        if (!seg || !this.chainNeighbours(c.key).includes(k)) continue;
        const r = this.cutJoin(seg, c.key, k);
        redraw.push(...r.redraw);
        if (r.openedSegment !== undefined) openedSegment = r.openedSegment;
      }
    }
    return { redraw, openedSegment };
  }

  /** Join segment ends that sit next to each other, and close loops whose ends meet. */
  private joinEnds(): LayoutChange {
    for (const s of [...this.segments.values()].sort((a, b) => a.id - b.id)) {
      if (s.closed) continue;
      const first = this.cells.get(s.cells[0])!;
      const last = this.cells.get(s.cells[s.cells.length - 1])!;
      // Close the loop.
      if (s.cells.length >= 4 && this.canJoin(last, first)) {
        s.closed = true;
        return { redraw: [...s.cells], closedSegment: s.id };
      }
      for (const [end, atEnd] of [
        [last, true],
        [first, false],
      ] as const) {
        for (const np of layoutNeighbours(keyPos(end.key))) {
          const n = this.cells.get(posKey(np));
          if (!n || n.seg === null || n.seg === s.id) continue;
          const t = this.segments.get(n.seg)!;
          if (t.closed) continue;
          const nAtStart = t.cells[0] === n.key;
          const nAtEnd = t.cells[t.cells.length - 1] === n.key;
          if (!nAtStart && !nAtEnd) continue;
          if (!this.canJoin(end, n)) continue;
          // Older segment keeps its colour and direction.
          const [older, newer] = s.id < t.id ? [s, t] : [t, s];
          const sPart = atEnd ? [...s.cells] : [...s.cells].reverse(); // s ending at `end`
          const tPart = nAtStart ? [...t.cells] : [...t.cells].reverse(); // t starting at n
          let merged = [...sPart, ...tPart];
          const olderFirst = older.cells[0];
          const olderSecond = older.cells[1] ?? olderFirst;
          if (merged.indexOf(olderFirst) > merged.indexOf(olderSecond)) merged = merged.reverse();
          const newerCells = [...newer.cells];
          this.segments.delete(newer.id);
          older.cells = merged;
          for (const k of merged) this.cells.get(k)!.seg = older.id;
          return { redraw: newerCells };
        }
      }
    }
    return { redraw: [] };
  }

  private placeOne(p: Pos, kind: TrackKind): LayoutChange {
    const key = posKey(p);
    if (this.cells.has(key)) this.removeOne(p);
    this.cells.set(key, { key, kind, seg: null });
    const extraRedraw: string[] = [];
    let openedSegment: number | undefined;

    // Stacking on a closed loop whose covered cell turns a corner: the loop closed through the
    // crossing before the top block was there. Open it at the closing join so the crossing can
    // run straight through.
    for (const partner of [this.below(p), this.above(p)]) {
      if (!partner || partner.seg === null) continue;
      const s = this.segments.get(partner.seg)!;
      if (s.closed && this.axisOf(partner.key) === "mixed") {
        const i = s.cells.indexOf(partner.key);
        if (i === 0 || i === s.cells.length - 1) {
          s.closed = false;
          openedSegment = s.id;
          extraRedraw.push(...s.cells);
        }
      }
    }

    const neighbours = layoutNeighbours(p)
      .map((n) => this.cells.get(posKey(n)))
      .filter((c): c is Cell => c !== undefined)
      .filter((c) => this.canLink(p, c));

    // Ends of open segments that this block touches, per segment.
    const touchedSegs = new Map<number, { seg: Segment; atStart: boolean; atEnd: boolean }>();
    for (const n of neighbours) {
      if (n.seg === null) continue;
      const s = this.segments.get(n.seg)!;
      if (s.closed) continue;
      const atStart = s.cells[0] === n.key;
      const atEnd = s.cells[s.cells.length - 1] === n.key;
      if (!atStart && !atEnd) continue;
      const t = touchedSegs.get(s.id) ?? { seg: s, atStart: false, atEnd: false };
      t.atStart ||= atStart;
      t.atEnd ||= atEnd;
      touchedSegs.set(s.id, t);
    }

    if (touchedSegs.size === 0) {
      if (neighbours.length > 0) return { redraw: [key, ...extraRedraw], branch: true, openedSegment };
      this.newSegment([key]);
      return { redraw: [key, ...extraRedraw], openedSegment };
    }

    // Closing a loop takes priority: touches both ends of the same segment of 3+ blocks.
    for (const t of touchedSegs.values()) {
      const s = t.seg;
      if (s.cells.length >= 3 && t.atStart && t.atEnd) {
        s.cells.push(key);
        s.closed = true;
        this.cells.get(key)!.seg = s.id;
        return { redraw: [...s.cells, ...extraRedraw], closedSegment: s.id };
      }
    }

    // Distinct segments touched, oldest first.
    const touched = [...touchedSegs.values()].sort((a, b) => a.seg.id - b.seg.id);

    const a = touched[0];
    if (touched.length === 1) {
      // Extend. Prefer the end so the ride direction stays as laid.
      if (a.atEnd) a.seg.cells.push(key);
      else a.seg.cells.unshift(key);
      this.cells.get(key)!.seg = a.seg.id;
      return { redraw: [key, ...extraRedraw], openedSegment };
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

  private removeOne(p: Pos): LayoutChange {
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
