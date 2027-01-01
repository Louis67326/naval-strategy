import { describe, expect, it } from 'vitest';
import { flyShell, solveFiring } from '../src/sim/gunnery';
import { add, scale, vec } from '../src/sim/math';
import { CARGO_SHIP, WARSHIP } from '../src/sim/shipSpec';
import { TICK, World, createMilestoneOne, type SimEvent } from '../src/sim/world';

const gun = WARSHIP.guns![0]!;

describe('fire control', () => {
  it.each([500, 2000, 6000, 12000])('hits a moving target at %i m from a moving ship', (range) => {
    const muzzle = vec(0, 12, 0);
    const own = vec(10, 0, -5);
    const target = vec(range, 3, 0);
    const tv = vec(-4, 0, 7);
    const s = solveFiring(gun, muzzle, own, target, tv)!;
    let p = muzzle; let v = add(scale(s.direction, gun.muzzleSpeed), own); let t = 0;
    let prev = p;
    while (p.y > target.y || v.y > 0) { prev = p; const n = flyShell(p, v, gun.drag, TICK); p = n.position; v = n.velocity; t += TICK; }
    const f = (prev.y - target.y) / (prev.y - p.y);
    const x = prev.x + (p.x - prev.x) * f; const z = prev.z + (p.z - prev.z) * f;
    t -= TICK * (1 - f);
    expect(Math.hypot(x - (target.x + tv.x * t), z - (target.z + tv.z * t))).toBeLessThan(10);
  });
  it('reports out of range', () => {
    expect(solveFiring(gun, vec(0, 12, 0), vec(), vec(60000, 0, 0), vec())).toBeNull();
  });
});

function battle(range: number, seconds: number, aft = false): { events: SimEvent[]; world: World } {
  const world = new World(5, 1);
  const a = world.addShip(WARSHIP, 0, 0, aft ? Math.PI : 0.3);
  const b = world.addShip(CARGO_SHIP, 0, -range, Math.PI / 2);
  world.setHelm(a.id, 0.5, 0); world.setHelm(b.id, 0.8, 0);
  world.setAimHeight(a.id, 'deck');
  world.setAim(a.id, { kind: 'ship', shipId: b.id });
  world.setTrigger(a.id, true);
  for (let i = 0; i < seconds * 60; i++) world.step();
  return { events: world.drainEvents(), world };
}

describe('gun in the world', () => {
  it('hits a moving freighter at 2 km from a rolling deck', () => {
    const { events, world } = battle(2000, 60);
    const fired = events.filter((e) => e.type === 'fired').length;
    const hits = events.filter((e) => e.type === 'hit').length;
    expect(fired).toBeGreaterThanOrEqual(18);
    expect(fired).toBeLessThanOrEqual(21);
    expect(hits / fired).toBeGreaterThan(0.7);
    expect(world.ships[1]!.hitsTaken).toBe(hits);
  });
  it('will not fire through its own superstructure', () => {
    const { world } = battle(2000, 20, true);
    const [fore, aft] = world.weapons(1)!.guns;
    expect(fore!.status).toBe('blocked');
    expect(fore!.cooldown).toBe(0);
    expect(['ready', 'loading', 'turning']).toContain(aft!.status); // the after gun bears
  });
  it('makes splashes when aimed at the sea', () => {
    const world = new World(2);
    const a = world.addShip(WARSHIP, 0, 0, 0);
    world.setAim(a.id, { kind: 'point', x: 800, z: -2500 });
    world.setTrigger(a.id, true);
    for (let i = 0; i < 60 * 30; i++) world.step();
    const splashes = world.drainEvents().filter((e) => e.type === 'splash');
    expect(splashes.length).toBeGreaterThan(4);
    // Shells arrive almost flat, so small angles move the splash a long way in range.
    for (const s of splashes) expect(Math.hypot(s.position.x - 800, s.position.z + 2500)).toBeLessThan(700);
  });
  it('does nothing for an unarmed ship or when aimed at itself', () => {
    const { world, warship, cargo } = createMilestoneOne();
    world.setAim(cargo.id, { kind: 'ship', shipId: warship.id });
    expect(world.aim(cargo.id)).toBeNull();
    world.setAim(warship.id, { kind: 'ship', shipId: warship.id });
    expect(world.aim(warship.id)).toBeNull();
  });
});
