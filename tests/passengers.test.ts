import { expect, it } from 'vitest';
import { SHIP_CLASSES, shipClass } from '../src/sim/catalog';
import { Passengers } from '../src/sim/passengers';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';
import { deals } from '../src/ui/deals';

const game = (): World => { const w = createTradingGame(3); w.coarse = true; w.focusId = 0; w.trade!.money = 1e7; return w; };

it('people come aboard for a passage and pay when they arrive', () => {
  const world = game();
  const ferry = world.berthNew(shipClass('ferry').spec, 7);
  expect(world.setCourse(ferry.id, 6).ok).toBe(true);
  expect(ferry.people).toMatchObject({ from: 7, to: 6, count: 1000 });
  const copy = loadGame(saveGame(world));
  expect(copy.ship(ferry.id).people).toEqual(ferry.people);
  const before = world.trade!.money;
  for (let i = 0; i < 60 * 1800 && ferry.dockedAt !== 6; i++) world.step();
  for (let i = 0; i < 60; i++) world.step();
  expect(ferry.people).toBe(null);
  expect(world.trade!.money - before).toBeGreaterThan(20_000);
});
it('pay more for speed and for comfort', () => {
  const world = game();
  const people = world.passengers!;
  const pay = (id: string, seconds: number): number => people.expected(shipClass(id), 7, 0, seconds) / shipClass(id).cabins!;
  expect(pay('ferry', 500)).toBeGreaterThan(1.2 * pay('ferry', 900));
  expect(pay('liner', 700)).toBeGreaterThan(pay('cruise', 700));
  const ship = world.berthNew(shipClass('ferry').spec, 7);
  expect(world.upgrade(ship.id, 'cabins').ok).toBe(true);
  expect(people.expected(world.classOf(ship), 7, 0, 600)).toBeGreaterThan(1.15 * people.expected(shipClass('ferry'), 7, 0, 600));
});
it('are no endless money: fares fall when many have travelled, and rise again', () => {
  const world = game();
  const people = new Passengers(world);
  const type = shipClass('cruise');
  const first = people.expected(type, 7, 0, 900);
  for (let i = 0; i < 5; i++) { const ship = world.berthNew(type.spec, 7); people.board(ship, 7, 0); world.removeShip(ship); }
  const crowded = people.expected(type, 7, 0, 900);
  expect(crowded).toBeLessThan(0.05 * first);
  people.recover(4 * 3600);
  expect(people.expected(type, 7, 0, 900)).toBeGreaterThan(0.95 * first);
});
it('harbours always have enough of them to fill every ship, and the menu lists where they want to go', () => {
  const world = game();
  for (const type of SHIP_CLASSES.filter((c) => c.cabins)) {
    for (const port of world.land!.ports.filter((p) => p.maxLength >= type.spec.length)) {
      const ship = world.berthNew(type.spec, port.id);
      const list = deals(world, ship);
      expect(list.length, type.id).toBeGreaterThan(0);
      expect(list[0]!.profit, type.id).toBeGreaterThan(0);
      for (let i = 0; i < 6; i++) { ship.people = null; world.passengers!.board(ship, port.id, list[0]!.portId); expect(ship.people!.count).toBe(type.cabins); }
      world.removeShip(ship);
    }
  }
});
