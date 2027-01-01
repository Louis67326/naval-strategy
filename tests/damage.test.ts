import { describe, expect, it } from 'vitest';
import { vec } from '../src/sim/math';
import type { Ship } from '../src/sim/ship';
import { CARGO_SHIP, COASTER, WARSHIP, type ShipSpec } from '../src/sim/shipSpec';
import { World, createTradingGame, loadGame, saveGame } from '../src/sim/world';

function sea(spec: ShipSpec): { world: World; ship: Ship } {
  const world = new World(4, 0);
  return { world, ship: world.addShip(spec, 0, 0, 0) };
}
const run = (world: World, seconds: number, each?: () => void): void => {
  for (let i = 0; i < seconds * 60; i++) { world.step(); each?.(); }
};
/** Crew standing idle, to see what the water does alone. */
const noCrew = (ship: Ship): void => { ship.damage.teams = []; ship.damage.systems.find((s) => s.id === 'pumps')!.health = 0; };

describe('flooding', () => {
  it('leaves an undamaged ship dry', () => {
    const { world, ship } = sea(COASTER);
    world.setSeaState(2);
    run(world, 120);
    expect(ship.damage.totalWater).toBe(0);
    expect(ship.damage.damaged).toBe(false);
  });
  it('lists and trims towards the hole, and fills only to sea level', () => {
    const { world, ship } = sea(WARSHIP);
    noCrew(ship);
    ship.damage.breach(vec(50, -3, 9), 3);
    let worstList = 0;
    run(world, 400, () => { worstList = Math.max(worstList, ship.roll); });
    expect(worstList).toBeGreaterThan(0.01); // starboard
    expect(ship.pitch).toBeLessThan(-0.002); // bow down
    const i = ship.damage.compartmentAt(50);
    expect(ship.damage.filled(i)).toBeGreaterThan(0.35);
    expect(ship.damage.filled(i)).toBeLessThan(0.75);
    const settled = ship.damage.totalWater;
    run(world, 200);
    expect(ship.damage.totalWater / settled).toBeLessThan(1.15);
  });
  it('ignores a hole high above the water', () => {
    const { world, ship } = sea(WARSHIP);
    noCrew(ship);
    ship.damage.openHole(vec(0, 5, 9), 3);
    run(world, 60);
    expect(ship.damage.totalWater).toBe(0);
  });
  it('can be fought by the crew after one hit', () => {
    const { world, ship } = sea(WARSHIP);
    ship.damage.breach(vec(20, -2, 9), 1.5);
    run(world, 900);
    expect(ship.damage.holes.length).toBe(0);
    expect(ship.damage.totalWater).toBe(0);
    expect(ship.damage.repairShare).toBeGreaterThan(0); // still needs a yard
  });
  it('counter-flooding reduces a list', () => {
    const list = (level: boolean): number => {
      const { world, ship } = sea(WARSHIP);
      noCrew(ship);
      for (const x of [-35, 10, 30, 45]) ship.damage.water[ship.damage.compartmentAt(x) * 2 + 1] = 500;
      (ship.damage as { spec: ShipSpec }).spec = { ...WARSHIP, crossFlood: 1e9 }; // keep the water on one side
      world.setLevelling(ship.id, level);
      run(world, 240);
      return Math.abs(ship.roll);
    };
    const without = list(false);
    expect(without).toBeGreaterThan(0.05);
    expect(list(true)).toBeLessThan(without * 0.75);
  });
});

describe('fire and systems', () => {
  it('spreads unfought, is put out by a crew, and burns cargo', () => {
    const blaze = (crew: boolean): { fire: number; wreck: number } => {
      const { world, ship } = sea(CARGO_SHIP);
      if (!crew) ship.damage.teams = [];
      ship.damage.fire[3] = 0.4;
      run(world, 300);
      return { fire: ship.damage.fire.reduce((a, b) => a + b, 0), wreck: ship.damage.wreck[3]! };
    };
    expect(blaze(true).fire).toBe(0);
    const unfought = blaze(false);
    expect(unfought.fire).toBeGreaterThan(0.6);
    expect(unfought.wreck).toBeGreaterThan(blaze(true).wreck * 2);
  });
  it('stops the ship when the engine is wrecked, until it is patched up', () => {
    const { world, ship } = sea(WARSHIP);
    world.setHelm(ship.id, 1, 0);
    run(world, 60);
    const fast = ship.speed;
    ship.damage.systems[0]!.health = 0;
    run(world, 25);
    expect(ship.speed).toBeLessThan(fast * 0.8);
    run(world, 150);
    expect(ship.enginePower).toBeGreaterThan(0.9);
    expect(ship.speed).toBeGreaterThan(fast * 0.6);
  });
  it('silences a wrecked gun', () => {
    const { world, ship } = sea(WARSHIP);
    ship.damage.teams = [];
    ship.damage.systems.find((s) => s.id === 'gun0')!.health = 0;
    world.setAim(ship.id, { kind: 'point', x: 0, z: -2000 });
    world.setTrigger(ship.id, true);
    run(world, 15);
    expect(world.weapons(ship.id)!.guns[0]!.status).toBe('damaged');
  });
});

describe('in the trading game', () => {
  it('repairs for money in port', () => {
    const world = createTradingGame();
    const ship = world.ships[0]!;
    ship.damage.breach(vec(20, -3, 7), 3);
    const cost = world.repairCost(ship.id);
    expect(cost).toBeGreaterThan(300);
    expect(cost).toBeLessThan(30_000);
    const before = world.trade!.money;
    expect(world.repair(ship.id).ok).toBe(true);
    expect(world.trade!.money).toBe(before - cost);
    expect(ship.damage.damaged).toBe(false);
    expect(world.repair(ship.id).ok).toBe(false);
  });
  it('loses ship and cargo together, then hands out a coaster', () => {
    const world = createTradingGame();
    const ship = world.ships[0]!;
    world.buyGoods(ship.id, 0, 500);
    for (let i = 0; i < 6; i++) ship.damage.water.fill(ship.damage.capacity[2]!);
    world.step();
    run(world, 30);
    expect(ship.lost).toBe(true);
    expect(world.trade!.carrying(ship.id, 0)).toBe(0);
    expect(world.ships.filter((s) => !s.lost).length).toBe(1);
    expect(loadGame(saveGame(world)).ships.length).toBe(1);
    run(world, 110);
    expect(world.ships.length).toBe(1);
  });
  it('keeps damage in a saved game and still reads saves from before damage existed', () => {
    const a = createTradingGame(3);
    const ship = a.ships[0]!;
    ship.damage.breach(vec(20, -3, 7), 1);
    ship.damage.fire[2] = 0.3;
    a.focusId = ship.id;
    run(a, 5);
    const b = loadGame(saveGame(a));
    run(a, 20); run(b, 20);
    expect(saveGame(b)).toBe(saveGame(a));

    const old = JSON.parse(saveGame(createTradingGame(3)));
    old.version = 1;
    for (const s of old.ships) delete s.damage;
    expect(loadGame(JSON.stringify(old)).ships[0]!.damage.damaged).toBe(false);
  });
  it('holes a ship that runs aground at speed, without dooming it', () => {
    const world = createTradingGame();
    const ship = world.ships[0]!;
    ship.orientation = { x: 0, y: ship.orientation.w, z: 0, w: -ship.orientation.y };
    world.setHelm(ship.id, 1, 0);
    run(world, 180);
    expect(ship.damage.damaged).toBe(true);
    world.setHelm(ship.id, 0, 0);
    run(world, 600);
    expect(ship.lost).toBe(false);
    expect(ship.damage.holes.length).toBe(0);
  });
});
