import { describe, expect, it } from 'vitest';
import { Mesh, Raycaster, Vector3 } from 'three';
import { MODELLED, shapesOf } from '../src/render/shipModel';
import { footing } from '../src/render/shipParts';
import { SIDE } from '../src/render/material';
import { SHIP_CLASSES } from '../src/sim/catalog';

it('exists for every kind of ship', () => { for (const c of SHIP_CLASSES) expect(MODELLED).toContain(c.spec); });

describe.each(MODELLED.map((s) => [s.name, s] as const))('%s model', (_, spec) => {
  const shapes = shapesOf(spec);
  const size = (g: typeof shapes.fine): number => g.attributes.position!.count / 3;

  it('is detailed close up and cheap far away', () => {
    expect(size(shapes.fine)).toBeGreaterThan(spec.length < 60 ? 5000 : 8000);
    expect(size(shapes.fine)).toBeLessThan(130000);
    expect(size(shapes.simple)).toBeLessThan(16000);
    expect(size(shapes.simple)).toBeLessThan(size(shapes.fine) / 2);
  });
  it('has the size the simulation floats', () => {
    for (const g of [shapes.fine, shapes.simple]) {
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(max.x - min.x).toBeGreaterThan(spec.length * 0.98);
      expect(max.x - min.x).toBeLessThan(spec.length + 12);
      expect(-min.y).toBeGreaterThan(spec.draft * 0.95);
      expect(-min.y).toBeLessThan(spec.draft * 1.7);
      expect(Math.max(max.z, -min.z)).toBeLessThan(spec.beam * 0.85);
    }
  });
  it('has sides that face outwards, so that the sun lights them rightly', () => {
    const p = shapes.fine.attributes.position!;
    const n = shapes.fine.attributes.normal!;
    const kind = shapes.fine.attributes.kind!;
    let inward = 0;
    for (let i = 0; i < p.count; i++) {
      const amidships = Math.abs(p.getX(i)) < spec.length * 0.2 && Math.abs(p.getZ(i)) > spec.beam * 0.45;
      if (amidships && kind.getX(i) === SIDE && n.getZ(i) * p.getZ(i) < 0) inward++;
    }
    expect(inward).toBe(0);
  });
  it('has every gun standing on something', () => {
    for (const g of [shapes.fine, shapes.simple]) for (const gun of spec.guns ?? []) {
      const from = new Vector3(gun.pivot.x, gun.pivot.y, gun.pivot.z);
      const foot = footing(gun);
      const [below] = new Raycaster(from, new Vector3(0, -1, 0)).intersectObject(new Mesh(g));
      expect(below?.distance).toBeLessThan(foot + 0.05);
    }
  });
  it('has no broken corners', () => {
    for (const g of [shapes.fine, shapes.simple]) for (const name of ['position', 'normal', 'color', 'kind']) {
      const { array } = g.attributes[name]!;
      let bad = 0;
      for (let i = 0; i < array.length; i++) if (!Number.isFinite(array[i])) bad++;
      expect(bad).toBe(0);
    }
  });
});
