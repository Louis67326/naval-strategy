import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { deckLength } from '../src/sim/jobs';
import type { Ship } from '../src/sim/ship';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

const run = (world: World, seconds: number, until?: () => boolean): boolean => {
  const end = world.time + seconds;
  while (world.time < end) { if (until?.()) return true; world.step(); }
  return until?.() ?? false;
};
const game = (): World => { const w = createTradingGame(3); w.coarse = true; w.focusId = 0; w.trade!.money = 1e7; return w; };
const put = (world: World, id: string, x: number, z: number): Ship => { const s = world.addShip(shipClass(id).spec, x, z, 1); s.name = `${id} ${s.id}`; return s; };
const same = (w: World): void => { expect(saveGame(loadGame(saveGame(w)))).toBe(saveGame(w)); };
const SEA = { x: 3000, z: 2500 };
const give = (w: World, s: Ship): void => { expect(w.support!.assign(s.id, w.support!.options(s)[0]!.targetId).ok).toBe(true); };

it('a fireboat puts out a fire that would have spread', () => {
  const left = (help: boolean): number => {
    const world = game();
    const ship = put(world, 'tanker', SEA.x, SEA.z);
    ship.damage.fire[3] = 0.9;
    ship.damage.fire[4] = 0.9;
    ship.damage.teams = [];
    if (help) give(world, put(world, 'fireboat', SEA.x + 500, SEA.z));
    run(world, 150);
    return ship.damage.fire.reduce((a, b) => a + b, 0);
  };
  expect(left(true)).toBeLessThan(0.3 * left(false) + 0.01);
});
it('a survey ship is paid for its charts', () => {
  const world = game();
  const ship = world.berthNew(shipClass('survey').spec, 7);
  const before = world.trade!.money;
  const options = world.support!.options(ship).length;
  give(world, ship);
  expect(run(world, 2400, () => world.trade!.money > before + 100_000)).toBe(true);
  // The same place pays only once.
  expect(world.support!.options(ship).length).toBe(options - 1);
  same(world);
});
it('a repair ship mends at sea what otherwise needs a harbour, and is paid like one', () => {
  const world = game();
  const ship = put(world, 'freighter', SEA.x, SEA.z);
  ship.damage.wreck[2] = 0.7;
  ship.damage.systems.find((s) => s.id === 'engine')!.health = 0;
  ship.damage.teams = [];
  const hurt = ship.damage.repairShare;
  give(world, put(world, 'repair', SEA.x + 600, SEA.z));
  const before = world.trade!.money;
  run(world, 600);
  expect(ship.damage.repairShare).toBeLessThan(0.3 * hurt);
  expect(world.trade!.money).toBeLessThan(before);
});
it('a dredger deepens a harbour of yours for larger ships, for good', () => {
  const world = game();
  const ship = world.berthNew(shipClass('dredger').spec, 7);
  expect(world.support!.options(ship)).toHaveLength(0);
  expect(world.estate!.buyHarbour(6).ok).toBe(true);
  const port = world.land!.ports[6]!;
  const { maxLength } = port;
  give(world, ship);
  expect(run(world, 4000, () => port.maxLength > maxLength)).toBe(true);
  same(world);
  expect(loadGame(saveGame(world)).land!.ports[6]!.maxLength).toBe(port.maxLength);
  // A new game starts as shallow as ever.
  expect(game().land!.ports[6]!.maxLength).toBe(maxLength);
});
it('a half-submersible ship lifts another out of the water and carries it home', () => {
  const world = game();
  const load = put(world, 'freighter', SEA.x, SEA.z);
  load.damage.systems.find((s) => s.id === 'engine')!.health = 0;
  load.damage.teams = [];
  const ship = put(world, 'halfsub', SEA.x + 900, SEA.z);
  expect(load.spec.length).toBeLessThan(deckLength(ship.spec));
  give(world, ship);
  expect(run(world, 1200, () => (load.carried?.rise ?? 0) >= 1)).toBe(true);
  same(world);
  run(world, 30);
  // High and dry on the deck, and moving with it
  expect(load.toWorld({ x: 0, y: -load.spec.draft, z: 0 }).y).toBeGreaterThan(ship.spec.freeboard - 2);
  expect(Math.hypot(load.position.x - ship.position.x, load.position.z - ship.position.z)).toBeLessThan(40);
  expect(run(world, 5400, () => load.carried === null)).toBe(true);
  expect(load.dockedAt).not.toBe(null);
  expect(ship.damage.damaged).toBe(false);
}, 60_000);
