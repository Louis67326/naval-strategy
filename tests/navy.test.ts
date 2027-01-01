import { expect, it } from 'vitest';
import { SHIP_CLASSES } from '../src/sim/catalog';
import { fullShells } from '../src/sim/navy';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

const run = (world: World, seconds: number, until?: () => boolean): boolean => {
  const end = world.time + seconds;
  while (world.time < end) { if (until?.()) return true; world.step(); }
  return until?.() ?? false;
};
const total = (w: World): number => SHIP_CLASSES.reduce((a, c) => a + w.navy!.count(c.id), 0);
/** The whole fleet is after a warship of ours that hides in harbour. */
function hunted(traffic = false): World {
  const world = createTradingGame(3, traffic);
  world.coarse = true;
  world.focusId = 0;
  const p = world.land!.ports[2]!;
  world.piracy!.restore({ wanted: 5, outlaws: [world.mine[0]!.id], alarm: { x: p.centre.x + 3000 * p.seaward.x, z: p.centre.z + 3000 * p.seaward.z }, navyAt: 0, hotUntil: 1e9 });
  return world;
}

it('hunts only with ships it owns', () => {
  const world = hunted();
  world.navy!.hulls = world.navy!.hulls.filter((h) => h.classId === 'patrol');
  world.navy!.money = 0;
  run(world, 900);
  expect(world.navy!.atSea.map((s) => world.classOf(s).id)).toEqual(['patrol', 'patrol']);
  for (const s of world.navy!.atSea) s.damage.water.fill(1e6);
  run(world, 1800);
  expect(total(world)).toBe(0);
  expect(world.navy!.atSea.length).toBe(0);
});

it('sends nothing unpaid: a ship goes out with what is aboard', () => {
  const world = hunted();
  const navy = world.navy!;
  navy.money = 0;
  navy.hulls = navy.hulls.filter((h) => h.classId === 'destroyer').map((h) => ({ ...h, shells: 7, stores: { ...h.stores!, missiles: 1, torpedoes: 0 } }));
  run(world, 300, () => navy.atSea.length > 0);
  expect(navy.atSea[0]!.stores!.missiles).toBe(1);
  expect(navy.atSea[0]!.foreign!.shells).toBe(7);
  expect(navy.money).toBe(0);
});

it('buys replacements out of duties, one at a time, and arms them before they sail', () => {
  const world = createTradingGame(5, true);
  world.coarse = true;
  world.focusId = 0;
  const navy = world.navy!;
  navy.hulls = [];
  navy.money = 0;
  run(world, 300);
  expect(total(world) + navy.orders.length).toBe(0);
  let taken = 0;
  const receive = navy.receive.bind(navy);
  navy.receive = (amount) => { taken += amount; receive(amount); };
  const before = navy.money;
  for (let i = 0; i < 360; i++) {
    run(world, 30);
    expect(navy.money).toBeGreaterThanOrEqual(0);
    expect(navy.orders.length).toBeLessThanOrEqual(1);
  }
  const worth = navy.hulls.reduce((a, h) => a + SHIP_CLASSES.find((c) => c.id === h.classId)!.price, 0);
  expect(worth).toBeGreaterThan(0);
  expect(before + taken - navy.money).toBeGreaterThanOrEqual(worth); // all of it paid for
  const first = navy.hulls[0]!;
  expect(first.shells).toBe(fullShells(SHIP_CLASSES.find((c) => c.id === first.classId)!.spec));
});

it('pays for shells fired, and goes home when there is nothing left to fire', () => {
  const world = hunted();
  const navy = world.navy!;
  navy.hulls = navy.hulls.filter((h) => h.classId === 'frigate').slice(0, 1);
  run(world, 300, () => navy.atSea.length > 0);
  const ship = navy.atSea[0]!;
  ship.stores!.missiles = ship.stores!.torpedoes = 0;
  ship.foreign!.shells = 0;
  const before = navy.money;
  expect(run(world, 3000, () => navy.hulls.length === 1)).toBe(true);
  run(world, 5);
  expect(navy.hulls[0]!.shells).toBeGreaterThan(0);
  expect(navy.money).toBeLessThan(before);
});

it('gets the fines', () => {
  const world = hunted();
  const before = world.navy!.money = 1000;
  world.trade!.money = 5e6;
  const { fine } = world.piracy!;
  world.piracy!.payFine();
  expect(world.navy!.money).toBe(before + fine);
});

it('saves its books, and founds a navy for older games', () => {
  const world = hunted();
  run(world, 200);
  const copy = loadGame(saveGame(world));
  copy.coarse = true;
  run(world, 200); run(copy, 200);
  expect(saveGame(copy)).toBe(saveGame(world));
  const old = JSON.parse(saveGame(world));
  for (const key of ['land', 'estate', 'navy', 'weather']) delete old[key];
  for (const s of old.ships) if (s.foreign) delete s.foreign.shells;
  old.version = 5;
  const loaded = loadGame(JSON.stringify(old));
  expect(total(loaded)).toBe(6);
  for (const s of loaded.navy!.atSea) expect(s.foreign!.shells).toBe(fullShells(s.spec));
});
