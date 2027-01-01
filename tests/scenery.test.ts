import { describe, expect, it } from 'vitest';
import { Builder } from '../src/render/builder';
import { characterOf, landUse, layWays } from '../src/render/landUse';
import { Terrain, groundHeight } from '../src/render/terrain';
import { layTown, planTown, type Ground } from '../src/render/town';
import type { Smoke } from '../src/render/yards';
import { createTradingGame } from '../src/sim/world';

const world = createTradingGame();
const land = world.land!;

describe.each(land.ports.map((p) => [p.name, p] as const))('the town of %s', (_, port) => {
  const { quay, seaward } = port;
  const ground: Ground = (x, z) => groundHeight(land, quay.x + seaward.x * x - seaward.z * z, quay.z + seaward.z * x + seaward.x * z);
  const plan = planTown(port, world.estate!.plantsAt(port.id).map((p) => p.kind), ground);
  const build = (fine: boolean): { b: Builder; smoke: Smoke[]; steps: number } => {
    const b = new Builder(fine);
    const smoke: Smoke[] = [];
    let steps = 0;
    for (const _step of layTown(b, port, plan, ground, smoke)) steps++;
    return { b, smoke, steps };
  };

  it('stands on dry land, clear of its factories', () => {
    expect(plan.lots.length).toBeGreaterThan(15);
    for (const lot of plan.lots) {
      expect(ground(lot.x, lot.z)).toBeGreaterThan(2);
      for (const w of plan.works) expect(Math.abs(w.x - lot.x) > 60 || Math.abs(w.z - lot.z) > 70).toBe(true);
    }
  });
  it('is detailed close by, cheap from afar, and built in small steps', () => {
    const fine = build(true);
    expect(fine.b.triangles).toBeGreaterThan(70_000);
    expect(fine.b.triangles).toBeLessThan(220_000);
    expect(fine.steps).toBeGreaterThan(60);
    expect(build(false).b.triangles).toBeLessThan(30_000);
  });
});

describe('the islands', () => {
  it('differ from one another', () => { expect(new Set([0, 1, 2, 3, 4, 5].map((i) => characterOf(i).name)).size).toBe(6); });
  it('use every place for something that makes sense', () => {
    for (let x = -11000; x < 9500; x += 430) for (let z = -9500; z < 9500; z += 430) {
      const u = landUse(land, x, z);
      for (const v of [u.farm, u.wood, u.town]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      if (land.shoreDistance(x, z) > 0) expect(u.farm + u.wood).toBe(0);
    }
  });
  it('have roads on dry land and streams that run down to the sea', () => {
    const ways = layWays(land);
    const streams = ways.filter((w) => w.kind === 'stream');
    expect(streams.length).toBeGreaterThan(10);
    for (const { points } of streams) {
      const [from, to] = [points[0]!, points.at(-1)!];
      expect(land.height(from.x, from.z)).toBeGreaterThan(20);
      expect(land.height(to.x, to.z)).toBeLessThan(0.3);
    }
    for (const w of ways) if (w.kind === 'road') for (const p of w.points) expect(land.height(p.x, p.z)).toBeGreaterThan(0.5);
  });
});

it('ground tiles know the shape of the coarser tile they take the place of', () => {
  const terrain = new Terrain(land, []) as unknown as { build(x: number, z: number, size: number): { geometry: { attributes: Record<string, { getX(i: number): number; getY(i: number): number }> } } };
  const size = 800;
  const [x, z] = [-8000, -800];
  const fine = terrain.build(x, z, size).geometry.attributes;
  const coarse = terrain.build(x, z, size * 2).geometry.attributes;
  const n = 35;
  const at = (i: number, j: number): number => (j + 1) * n + i + 1;
  for (let j = 0; j <= 32; j += 2) for (let i = 0; i <= 32; i += 2) {
    expect(fine.parent!.getX(at(i, j))).toBeCloseTo(coarse.position!.getY(at(i / 2, j / 2)), 2);
  }
  // Halfway along an edge of the coarse grid
  expect(fine.parent!.getX(at(5, 4))).toBeCloseTo((coarse.position!.getY(at(2, 2)) + coarse.position!.getY(at(3, 2))) / 2, 2);
});
