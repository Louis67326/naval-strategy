import { clamp } from './math';
import { fromSea } from './harbour';
import type { Land, Port } from './land';

export interface Point { x: number; z: number }

const CELL = 150;
const HALF = 12000;
const SIDE = (2 * HALF) / CELL;
/** Routes never pass closer to shore than this, and prefer to stay well clear. */
const CLOSEST = 200;
const PREFERRED = 700;
const STRAIGHT_LINE_CLEARANCE = 350;
/** Extra cost of water in front of the piers, which only ships calling there should cross. */
const BUSY = 6;

/** Finds sea routes round land with A* on a coarse grid, then straightens them. */
export class Navigator {
  private readonly clearance = new Float32Array(SIDE * SIDE);
  private readonly busy = new Uint8Array(SIDE * SIDE);

  constructor(private readonly land: Land) {
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) {
        const p = this.centreOf(j * SIDE + i);
        this.clearance[j * SIDE + i] = land.shoreDistance(p.x, p.z);
        this.busy[j * SIDE + i] = this.pierWater(p) ? 1 : 0;
      }
    }
  }

  private centreOf(cell: number): Point {
    return { x: -HALF + ((cell % SIDE) + 0.5) * CELL, z: -HALF + (Math.floor(cell / SIDE) + 0.5) * CELL };
  }
  private cellAt(p: Point): number {
    const i = clamp(Math.floor((p.x + HALF) / CELL), 0, SIDE - 1);
    const j = clamp(Math.floor((p.z + HALF) / CELL), 0, SIDE - 1);
    return j * SIDE + i;
  }

  /** The harbour whose piers lie close to a place. */
  pierWater(p: Point): Port | null {
    for (const port of this.land.ports) {
      if (Math.abs(p.x - port.quay.x) > 1100 || Math.abs(p.z - port.quay.z) > 1100) continue;
      const at = fromSea(port, p.x, p.z);
      if (at.out < 850 && Math.abs(at.along) < 640) return port;
    }
    return null;
  }

  /** True if a ship could sail straight between two points with room to spare, and not across the front of a harbour. */
  clear(a: Point, b: Point): boolean {
    const own = [this.pierWater(a), this.pierWater(b)];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 60);
    for (let k = 0; k <= n; k++) {
      const f = k / Math.max(1, n);
      const p = { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f };
      if (this.land.shoreDistance(p.x, p.z) < STRAIGHT_LINE_CLEARANCE) return false;
      const port = this.pierWater(p);
      if (port && !own.includes(port)) return false;
    }
    return true;
  }

  crossesHarbour(a: Point, b: Point): boolean {
    if (this.pierWater(a)) return false;
    for (const t of [0.2, 0.35, 0.5, 0.65, 0.8]) if (this.pierWater({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })) return true;
    return false;
  }

  /** Waypoints from `from` (excluded) to `to` (included), or null if there is no way by sea. */
  route(from: Point, to: Point): Point[] | null {
    const start = this.cellAt(from);
    const goal = this.cellAt(to);
    const goalAt = this.centreOf(goal);
    const cost = new Float64Array(SIDE * SIDE).fill(Infinity);
    const previous = new Int32Array(SIDE * SIDE).fill(-1);
    const closed = new Uint8Array(SIDE * SIDE);
    const heap: { cell: number; score: number }[] = [];
    const push = (cell: number, score: number): void => {
      let i = heap.push({ cell, score }) - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heap[up]!.score <= heap[i]!.score) break;
        [heap[up], heap[i]] = [heap[i]!, heap[up]!];
        i = up;
      }
    };
    const pop = (): number => {
      const top = heap[0]!;
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let small = i;
          for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c]!.score < heap[small]!.score) small = c;
          if (small === i) break;
          [heap[small], heap[i]] = [heap[i]!, heap[small]!];
          i = small;
        }
      }
      return top.cell;
    };

    cost[start] = 0;
    push(start, 0);
    while (heap.length) {
      const cell = pop();
      if (cell === goal) break;
      if (closed[cell]) continue;
      closed[cell] = 1;
      const ci = cell % SIDE;
      const cj = Math.floor(cell / SIDE);
      const escaping = this.clearance[cell]! < CLOSEST; // a ship that starts inshore may work its way out
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const i = ci + di;
          const j = cj + dj;
          if ((!di && !dj) || i < 0 || j < 0 || i >= SIDE || j >= SIDE) continue;
          const next = j * SIDE + i;
          const room = this.clearance[next]!;
          if (room < CLOSEST && !(escaping && room > this.clearance[cell]!)) continue;
          const shy = 1 + 3 * clamp((PREFERRED - room) / (PREFERRED - CLOSEST), 0, 1) + BUSY * this.busy[next]!;
          const total = cost[cell]! + Math.hypot(di, dj) * CELL * shy;
          if (total >= cost[next]!) continue;
          cost[next] = total;
          previous[next] = cell;
          const at = this.centreOf(next);
          push(next, total + Math.hypot(at.x - goalAt.x, at.z - goalAt.z));
        }
      }
    }
    if (goal !== start && previous[goal] === -1) return null;

    const cells: Point[] = [to];
    for (let c = previous[goal]!; c !== -1 && c !== start; c = previous[c]!) cells.push(this.centreOf(c));
    cells.push(from);
    cells.reverse();
    const path: Point[] = [];
    for (let i = 0; i < cells.length - 1;) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.clear(cells[i]!, cells[j]!)) j--;
      path.push(cells[j]!);
      i = j;
    }
    return path;
  }
}
