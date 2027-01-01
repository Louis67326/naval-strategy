import { describe, expect, it } from 'vitest';
import type { Ship } from '../src/sim/ship';
import { COASTER, FRIGATE, WARSHIP, type ShipSpec } from '../src/sim/shipSpec';
import { World } from '../src/sim/world';

type Answer = 'steams on' | 'runs' | 'decoys';
/** One torpedo at a ship crossing ahead at full speed, or running straight away. */
function attack(spec: ShipSpec, range: number, answer: Answer, seed = 1): { world: World; target: Ship } {
  const world = new World(seed, 0);
  world.focusId = 0;
  const shooter = world.addShip(WARSHIP, 0, 0, 0);
  const target = world.addShip(spec, 0, -range, answer === 'runs' ? 0 : Math.PI / 2);
  target.throttleOrder = target.throttle = 1;
  target.velocity = { x: target.forward.x * spec.maxSpeed, y: 0, z: target.forward.z * spec.maxSpeed };
  expect(world.ordnance.launch(shooter.id, 'torpedoes', target.id).ok).toBe(true);
  while (world.ordnance.items.length) {
    const near = world.ordnance.threats(target)[0];
    if (answer === 'decoys' && near && Math.hypot(near.position.x - target.position.x, near.position.z - target.position.z) < 900) world.ordnance.decoy(target.id);
    world.step();
  }
  return { world, target };
}

describe('torpedoes', () => {
  it('home on a ship that holds its course; two are the end of a small one', () => {
    const { world, target } = attack(COASTER, 2000, 'steams on');
    expect(target.hitsTaken).toBe(1);
    target.damage.torpedoHit(0.25 * COASTER.length, world.rng);
    for (let i = 0; i < 60 * 300 && !target.lost; i++) world.step();
    expect(target.lost).toBe(true);
  });
  it('flood a frigate badly but do not always sink it', () => {
    const { world, target } = attack(FRIGATE, 2000, 'steams on');
    for (let i = 0; i < 60 * 60; i++) world.step();
    expect(target.damage.reserve).toBeLessThan(0.8);
    expect(target.lost).toBe(false);
  });
  it('can be outrun from far off by a fast ship, but not from close by', () => {
    expect(attack(FRIGATE, 2500, 'runs').target.hitsTaken).toBe(0);
    expect(attack(FRIGATE, 1000, 'runs').target.hitsTaken).toBe(1);
  });
  it('chase noisemakers', () => {
    let hit = 0;
    for (let seed = 1; seed <= 12; seed++) hit += attack(FRIGATE, 1500, 'decoys', seed).target.hitsTaken;
    expect(hit).toBeLessThanOrEqual(6);
  });
});
