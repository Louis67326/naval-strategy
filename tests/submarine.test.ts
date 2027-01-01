import { describe, expect, it } from 'vitest';
import { detects, sense } from '../src/sim/sensors';
import type { Ship } from '../src/sim/ship';
import { CARGO_SHIP, FRIGATE, SUBMARINE, type ShipSpec } from '../src/sim/shipSpec';
import { World } from '../src/sim/world';

/** Puts a ship straight at a depth and speed. */
function add(world: World, spec: ShipSpec, z: number, depth = 0, speed = 0): Ship {
  const ship = world.addShip(spec, 0, z, Math.PI / 2);
  ship.depthOrder = depth;
  ship.position = { ...ship.position, y: ship.centreOfGravity.y - depth };
  ship.velocity = { x: speed, y: 0, z: 0 };
  return ship;
}

describe('submarines', () => {
  it('dive, hold their depth and come up again', () => {
    const world = new World(2, 2);
    const sub = add(world, SUBMARINE, 0);
    world.setDepth(sub.id, 100);
    sub.throttleOrder = 0.5;
    for (let i = 0; i < 60 * 80; i++) world.step();
    expect(sub.depth).toBeCloseTo(100, 1);
    expect(sub.submerged).toBe(true);
    expect(sub.damage.totalWater).toBe(0);
    world.setDepth(sub.id, 0);
    for (let i = 0; i < 60 * 100; i++) world.step();
    expect(sub.submerged).toBe(false);
    expect(sub.lost).toBe(false);
    const frigate = add(world, FRIGATE, 3000);
    world.setDepth(frigate.id, 50);
    expect(frigate.depthOrder).toBe(0);
  });
  it('vanish from radar, and are heard only when they hurry', () => {
    const world = new World(1, 0);
    const frigate = add(world, FRIGATE, 0);
    const sub = add(world, SUBMARINE, 3000);
    expect(sense(world, frigate, sub)?.how).toBe('seen');
    sub.position = { ...sub.position, y: sub.position.y - 30 };
    expect(sense(world, frigate, sub)).toBeNull();
    sub.velocity = { x: SUBMARINE.maxSpeed, y: 0, z: 0 };
    expect(sense(world, frigate, sub)?.how).toBe('heard');
    // A ship rushing along hears nothing but itself.
    frigate.velocity = { x: 14, y: 0, z: 0 };
    expect(sense(world, frigate, sub)).toBeNull();
  });
  it('are found by pinging, which everyone hears; deep water hides them', () => {
    const world = new World(1, 0);
    const frigate = add(world, FRIGATE, 0);
    const sub = add(world, SUBMARINE, 3000, 40);
    expect(detects(world, frigate, sub)).toBe(false);
    frigate.pinging = true;
    expect(sense(world, frigate, sub)?.how).toBe('ping');
    sub.position = { ...sub.position, y: sub.centreOfGravity.y - 100 };
    expect(sense(world, frigate, sub)).toBeNull();
    sub.position = { ...sub.position, y: sub.centreOfGravity.y - 100, z: 8000 };
    expect(sense(world, sub, frigate)?.how).toBe('heard');
    frigate.pinging = false;
    expect(sense(world, sub, frigate)).toBeNull();
  });
  it('cannot be hit by shells or missiles, but torpedoes reach them', () => {
    const world = new World(5, 0);
    world.focusId = 0;
    const frigate = add(world, FRIGATE, 0);
    const sub = add(world, SUBMARINE, 2000, 60);
    expect(world.ordnance.problem(frigate, 'missiles', sub)).toBe('Only torpedoes reach it');
    world.setAim(frigate.id, { kind: 'ship', shipId: sub.id });
    expect(world.weapons(frigate.id)!.guns.every((g) => g.solution === null)).toBe(true);
    expect(world.ordnance.launch(frigate.id, 'torpedoes', sub.id).ok).toBe(true);
    while (world.ordnance.items.length) world.step();
    expect(sub.hitsTaken).toBe(1);
  });
  it('fire from periscope depth but not from the deep', () => {
    const world = new World(5, 0);
    const sub = add(world, SUBMARINE, 0, 100);
    const prey = add(world, CARGO_SHIP, 2000);
    expect(world.ordnance.problem(sub, 'torpedoes', prey)).toBe('Too deep to fire');
    world.setDepth(sub.id, 15);
    for (let i = 0; i < 60 * 60; i++) world.step();
    expect(world.ordnance.launch(sub.id, 'torpedoes', prey.id).ok).toBe(true);
  });
});
