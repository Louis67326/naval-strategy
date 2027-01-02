import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { goodIndex } from '../src/sim/market';
import type { Ship } from '../src/sim/ship';
import { vec } from '../src/sim/math';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

const run = (world: World, seconds: number, until?: () => boolean): boolean => {
  const end = world.time + seconds;
  while (world.time < end) { if (until?.()) return true; world.step(); }
  return until?.() ?? false;
};
function game(seed = 1): World {
  const world = createTradingGame(seed);
  world.coarse = true;
  world.focusId = 0;
  world.trade!.money = 1e7;
  return world;
}
const put = (world: World, id: string, x: number, z: number): Ship => {
  const ship = world.addShip(shipClass(id).spec, x, z, 1);
  ship.name = `${id} ${ship.id}`;
  return ship;
};
/** Open sea, far from any coast. */
const SEA = { x: 3000, z: 2500 };
const news = (w: World): string => w.drainEvents().flatMap((e) => (e.type === 'news' ? [e.message] : [])).join(' ');

it('a tug brings home a ship that cannot move', () => {
  const world = game();
  const wreck = put(world, 'freighter', SEA.x, SEA.z);
  const tug = put(world, 'tug', SEA.x + 1500, SEA.z);
  wreck.damage.systems.find((s) => s.id === 'engine')!.health = 0;
  wreck.damage.wreck[1] = 0.6;
  wreck.damage.teams = []; // nobody to mend the engine
  expect(world.support!.assign(tug.id, wreck.id).ok).toBe(true);
  expect(run(world, 600, () => wreck.tow !== null)).toBe(true);
  const copy = loadGame(saveGame(world));
  expect(copy.ship(wreck.id).tow).toEqual(wreck.tow);
  expect(run(world, 7200, () => wreck.dockedAt !== null)).toBe(true);
  run(world, 1);
  expect(wreck.tow).toBe(null);
  expect(tug.duty).toBe(null);
  expect(news(world)).toContain('safely into');
  expect(run(world, 1200, () => tug.dockedAt !== null)).toBe(true);
});

it('a tug pulls a grounded ship free much sooner than it gets off alone', () => {
  const world = game();
  const ship = put(world, 'tanker', 0, 0);
  const port = world.land!.ports[1]!;
  // Hard ashore beside a harbour.
  let d = 420;
  const side = { x: -port.seaward.z, z: port.seaward.x };
  const at = (): { x: number; z: number } => ({ x: port.quay.x + side.x * 1500 + port.seaward.x * d, z: port.quay.z + side.z * 1500 + port.seaward.z * d });
  while (world.land!.shoreDistance(at().x, at().z) > 60) d -= 10;
  world.place(ship, at().x, at().z, port.quay);
  run(world, 1);
  expect(ship.aground).toBe(true);
  const tug = put(world, 'tug', at().x + port.seaward.x * 900, at().z + port.seaward.z * 900);
  expect(world.support!.options(tug)[0]!.text).toContain('aground');
  world.support!.assign(tug.id, ship.id);
  expect(run(world, 900, () => !ship.aground && ship.tow !== null)).toBe(true);
  expect(run(world, 5400, () => ship.dockedAt !== null)).toBe(true);
});

it('a tow puts out fires and pumps', () => {
  const left = (towed: boolean): number => {
    const world = game();
    const ship = put(world, 'freighter', SEA.x, SEA.z);
    ship.damage.openHole(vec(0, -5, 13), 0.5);
    ship.damage.fire.fill(0.5);
    ship.damage.teams = [];
    const tug = put(world, 'tug', SEA.x + 120, SEA.z + 60);
    if (towed) world.support!.assign(tug.id, ship.id);
    run(world, 120);
    return ship.damage.totalWater + 1000 * ship.damage.fire.reduce((a, b) => a + b, 0);
  };
  expect(left(true)).toBeLessThan(0.6 * left(false));
});

it('taking the helm of a towed ship lets go of the rope', () => {
  const world = game();
  const ship = put(world, 'coaster', SEA.x, SEA.z);
  const tug = put(world, 'tug', SEA.x + 200, SEA.z);
  world.support!.assign(tug.id, ship.id);
  expect(run(world, 300, () => ship.tow !== null)).toBe(true);
  world.setHelm(ship.id, 0.5, 0);
  run(world, 2);
  expect(ship.tow).toBe(null);
  expect(tug.duty).toBe(null);
});

it('a salvage ship brings up part of a lost cargo, to sell', () => {
  const world = game();
  const lost = put(world, 'freighter', SEA.x, SEA.z);
  const good = goodIndex('machinery');
  world.trade!.find(lost.id, good, 1000);
  lost.damage.water.fill(1e6);
  run(world, 5);
  expect(world.support!.wrecks).toHaveLength(1);
  expect(world.support!.wrecks[0]!.cargo[0]!.tonnes).toBe(600);
  const ship = put(world, 'salvage', SEA.x + 900, SEA.z);
  expect(world.support!.assign(ship.id, world.support!.wrecks[0]!.id).ok).toBe(true);
  expect(run(world, 900, () => ship.duty === null)).toBe(true);
  expect(world.support!.wrecks).toHaveLength(0);
  expect(world.trade!.carrying(ship.id, good)).toBe(600);
  expect(world.setCourse(ship.id, 0).ok).toBe(true);
  expect(run(world, 3600, () => ship.dockedAt === 0)).toBe(true);
  const before = world.trade!.money;
  expect(world.buyGoods(ship.id, 0, 10).ok).toBe(false); // no cargo ship
  expect(world.sellGoods(ship.id, good, 600).ok).toBe(true);
  expect(world.trade!.money).toBeGreaterThan(before + 200_000);
});

it('old wrecks turn up where a ship can reach them, and are worth the trip', () => {
  const world = createTradingGame(6, true);
  world.coarse = true;
  world.focusId = 0;
  run(world, 1900);
  const { wrecks } = world.support!;
  expect(wrecks.length).toBeGreaterThan(1);
  for (const w of wrecks) expect(world.land!.shoreDistance(w.x, w.z)).toBeGreaterThan(400);
});

it('a supply ship rearms and repairs a warship at sea, for money', () => {
  const world = game();
  const ship = put(world, 'destroyer', SEA.x, SEA.z);
  const supply = put(world, 'supply', SEA.x + 800, SEA.z);
  Object.assign(ship.stores!, { missiles: 0, torpedoes: 2 });
  ship.damage.wreck[3] = 0.5;
  ship.damage.systems[0]!.health = 0.4;
  expect(world.support!.assign(supply.id, ship.id).ok).toBe(true);
  const before = world.trade!.money;
  const cost = world.ordnance.rearmCost(ship.id) + world.repairCost(ship.id);
  expect(run(world, 900, () => !ship.damage.damaged && world.ordnance.rearmCost(ship.id) === 0)).toBe(true);
  expect(before - world.trade!.money).toBeGreaterThan(0.95 * cost);
  expect(before - world.trade!.money).toBeLessThan(1.1 * cost);
  // It keeps up when the warship moves off.
  world.setHelm(ship.id, 0.5, 0);
  run(world, 1200);
  expect(ship.tendedBy).toBe(supply.id);
});

it('fresh food spoils at sea and nowhere else', () => {
  const world = game();
  const food = goodIndex('food');
  const ship = put(world, 'reefer', SEA.x, SEA.z);
  const docked = world.berthNew(shipClass('reefer').spec, 7);
  for (const s of [ship, docked]) { world.trade!.find(s.id, food, 5000); world.trade!.find(s.id, 0, 1000); }
  run(world, 601);
  expect(world.trade!.carrying(ship.id, food) / 5000).toBeCloseTo(0.99 ** 10, 2);
  expect(world.trade!.carrying(ship.id, 0)).toBe(1000);
  expect(world.trade!.carrying(docked.id, food)).toBe(5000);
});
