import type { Ship } from '../sim/ship';
import type { Hull } from './hull';
import { MAX_SCARS, MAX_SECTIONS, type Wear } from './material';

/** Keeps the marks of battle on one ship: holes while they are open, soot until a harbour has repaired the ship. */
export class Scars {
  private readonly marks = new Map<string, { x: number; y: number; z: number; r: number; open: boolean }>();
  private state = '';

  constructor(private readonly ship: Ship, private readonly hull: Hull | null, private readonly wear: Wear) {}

  update(): void {
    const { damage } = this.ship;
    for (let i = 0; i < Math.min(MAX_SECTIONS, damage.wreck.length); i++) this.wear.uSoot.value[i] = Math.max(damage.wreck[i]!, Math.min(1, damage.fire[i]! * 0.8));
    if (!damage.holes.length && !this.marks.size) return;
    // Cheap to work out, and tells whether anything has changed.
    const state = damage.holes.map((h) => `${h.x.toFixed(1)},${h.y.toFixed(1)},${h.z.toFixed(1)}`).join(' ');
    const mended = !damage.holes.length && damage.wreck.every((w) => w < 0.01);
    if (mended) this.marks.clear();
    else if (state === this.state) return;
    this.state = state;
    for (const m of this.marks.values()) m.open = false;
    for (const h of damage.holes) {
      const key = `${h.x.toFixed(1)},${h.y.toFixed(1)},${h.z.toFixed(1)}`;
      const r = this.marks.get(key)?.r ?? 0.45 + Math.sqrt(h.area) * 0.6;
      this.marks.delete(key); // newest last
      // The drawn sides lean out further than the simulated ones. Hits on the deckhouses stay where they are.
      const wide = this.hull && h.y < this.ship.spec.freeboard ? this.hull.widthAt(h.x, h.y) : 0;
      const z = Math.abs(h.z) > wide * 0.5 && wide ? Math.sign(h.z) * wide : h.z;
      this.marks.set(key, { x: h.x, y: h.y, z, r, open: true });
    }
    while (this.marks.size > MAX_SCARS) {
      const old = [...this.marks].find(([, m]) => !m.open) ?? [...this.marks][0]!;
      this.marks.delete(old[0]);
    }
    this.draw();
  }

  private draw(): void {
    const marks = [...this.marks.values()];
    marks.forEach((m, i) => this.wear.uScars.value[i]!.set(m.x, m.y, m.z, m.open ? m.r : -m.r));
    this.wear.uScarCount.value = marks.length;
  }
}
