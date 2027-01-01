import { describe, expect, it } from 'vitest';
import type { Ship } from '../src/sim/ship';
import { CARGO_SHIP, COASTER, FRIGATE, PATROL_SHIP, WARSHIP, type ShipSpec } from '../src/sim/shipSpec';
import { World } from '../src/sim/world';

interface Defence { interceptors?: boolean; closeIn?: boolean; chaff?: boolean }
/** Average number of hits from a salvo fired at a moving ship 7 km away. */
function hits(spec: ShipSpec, salvo: number, defence: Defence = {}, trials = 12): number {
  let total = 0;
  for (let seed = 1; seed <= trials; seed++) {
    const world = new World(seed, 0);
    world.focusId = 0;
    const shooter = world.addShip(WARSHIP, 0, 0, 0);
    const target = world.addShip({ ...spec, closeIn: defence.closeIn ?? false }, 0, -7000, Math.PI / 2);
    target.throttleOrder = 0.7;
    if (target.stores && !defence.interceptors) target.stores.interceptors = 0;
    let sent = 0;
    for (let i = 0; i < 60 * 60; i++) {
      if (sent < salvo && world.ordnance.launch(shooter.id, 'missiles', target.id).ok) sent++;
      const near = world.ordnance.threats(target)[0];
      if (defence.chaff && near && Math.hypot(near.position.x - target.position.x, near.position.z - target.position.z) < 2400) world.ordnance.decoy(target.id);
      world.step();
      if (sent === salvo && !world.ordnance.items.length) break;
    }
    total += target.hitsTaken;
  }
  return total / trials;
}

describe('missiles', () => {
  it('hit a ship that does nothing about them, and hurt it badly', () => {
    expect(hits(COASTER, 1)).toBe(1);
    expect(hits(CARGO_SHIP, 2, {}, 4)).toBe(2);
    const world = new World(3, 0);
    const shooter = world.addShip(WARSHIP, 0, 0, 0);
    const target: Ship = world.addShip(FRIGATE, 0, -5000, Math.PI / 2);
    target.stores!.interceptors = 0;
    target.damage.systems.find((s) => s.id === 'sensors')!.health = 0; // no close-in gun either
    world.ordnance.launch(shooter.id, 'missiles', target.id);
    for (let i = 0; i < 60 * 30; i++) world.step();
    expect(target.hitsTaken).toBe(1);
    expect(target.damage.holes.length).toBeGreaterThan(0);
    expect(Math.max(...target.damage.wreck)).toBeGreaterThan(0.6);
    expect(shooter.stores!.missiles).toBe(7);
  });
  it('are thinned out by foil, by the close-in gun and by interceptors', () => {
    expect(hits(PATROL_SHIP, 2, { chaff: true })).toBeLessThan(1.4);
    expect(hits(FRIGATE, 2, { closeIn: true })).toBeLessThan(1.4);
    expect(hits(FRIGATE, 2, { interceptors: true })).toBeLessThan(0.6);
  });
  it('get through even a good defence when there are enough of them', () => {
    const few = hits(FRIGATE, 2, { interceptors: true, closeIn: true });
    const many = hits(FRIGATE, 8, { interceptors: true, closeIn: true });
    expect(few).toBeLessThan(0.3);
    expect(many).toBeGreaterThan(0.6);
  });
  it('need a target in range and a launcher that works', () => {
    const world = new World(1, 0);
    const ship = world.addShip(FRIGATE, 0, 0, 0);
    const near = world.addShip(COASTER, 0, -600, 0);
    const far = world.addShip(COASTER, 0, -12_000, 0);
    const good = world.addShip(COASTER, 0, -4000, 0);
    const why = (t: Ship | null): string | null => world.ordnance.problem(ship, 'missiles', t);
    expect(why(null)).toBe('Tap a ship to aim');
    expect(why(near)).toBe('Too close');
    expect(why(far)).toBe('Out of range');
    expect(why(good)).toBeNull();
    for (let n = 0; n < 4; n++) {
      expect(world.ordnance.launch(ship.id, 'missiles', good.id).ok).toBe(true);
      expect(why(good)).toBe(n < 3 ? 'Reloading' : 'No missiles left');
      for (let i = 0; i < 150; i++) world.step();
    }
    expect(world.ordnance.problem(near, 'missiles', good)).toBe('Not carried');
  });
});
