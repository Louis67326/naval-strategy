import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { CONTROL_AT, SHARES, type Company } from '../src/sim/companies';
import { PLANTS } from '../src/sim/estate';
import { newStop } from '../src/sim/fleet';
import { YOU } from '../src/sim/politics';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

const run = (world: World, seconds: number, until?: () => boolean): boolean => {
  world.coarse = true;
  world.focusId = 0;
  const end = world.time + seconds;
  while (world.time < end) { world.step(); if (until?.()) return true; }
  return !until;
};
const game = (seed = 5): { world: World; c: Company } => {
  const world = createTradingGame(seed, true);
  return { world, c: world.companies!.list[0]! };
};
/** Every dollar a company has can be traced. */
const honest = (world: World): void => {
  for (const c of world.companies!.list) {
    expect(Math.abs(c.opening + Object.values(c.books).reduce((a, b) => a + b, 0) - c.money), c.name).toBeLessThan(1);
  }
};
const sharesAddUp = (world: World): void => {
  const { companies } = world;
  for (const c of companies!.list) expect(companies!.loose(c), c.name).toBeGreaterThanOrEqual(0);
};

it('begins with four companies that have ships, property and their own money', () => {
  const { world } = game();
  const { list } = world.companies!;
  expect(list.map((c) => c.name)).toEqual(['Northern Line', 'Calder Shipping', 'Sable & Sons', 'Blue Anchor']);
  for (const c of list) {
    expect(world.companies!.merchants(c).length, c.name).toBe(2);
    expect(c.money).toBeGreaterThanOrEqual(0);
    expect(world.companies!.price(c)).toBeGreaterThan(1000);
  }
  expect(list.some((c) => world.companies!.plants(c).length > 0)).toBe(true);
  expect(world.estate!.plants.every((p) => !(p.mine && p.owner))).toBe(true);
  honest(world);
});

it('pays for cargo, fuel, crews and duty, and fills the same markets as ours', () => {
  const { world } = game();
  const money = world.trade!.money;
  run(world, 3000);
  honest(world);
  const books = world.companies!.list.map((c) => c.books);
  for (const b of books) { expect(b.crew).toBeLessThan(0); expect(b.fuel).toBeLessThanOrEqual(0); }
  expect(books.some((b) => b.duty < 0)).toBe(true);
  expect(books.some((b) => b.dues < 0)).toBe(true);
  expect(world.trade!.money).toBe(money);
});

it('never makes money from buying and selling shares straight back', () => {
  const { world, c } = game();
  const { trade, companies } = world;
  trade!.money = 1e9;
  for (const n of [1, 10, 250, 1000]) {
    const before = trade!.money;
    const price = companies!.price(c);
    expect(companies!.buyShares(c.name, n).ok).toBe(true);
    expect(companies!.price(c)).toBeGreaterThan(price);
    expect(companies!.sellShares(c.name, n).ok).toBe(true);
    expect(trade!.money, `${n} shares`).toBeLessThan(before);
    expect(companies!.price(c)).toBeCloseTo(price, 6);
  }
  // Nor in parcels, or the other way round.
  let before = trade!.money;
  for (let i = 0; i < 10; i++) companies!.buyShares(c.name, 50);
  companies!.sellShares(c.name, 500);
  expect(trade!.money).toBeLessThan(before);
  companies!.buyShares(c.name, 500);
  before = trade!.money;
  companies!.sellShares(c.name, 500);
  for (let i = 0; i < 10; i++) companies!.buyShares(c.name, 50);
  expect(trade!.money).toBeLessThan(before);
  sharesAddUp(world);
  expect(companies!.sellShares(c.name, 501).ok).toBe(false);
  expect(companies!.buyShares(c.name, 501).ok).toBe(false);
  trade!.money = 10;
  expect(companies!.buyShares(c.name, 1).ok).toBe(false);
});

it('lowers the price when a ship is sunk or robbed', () => {
  const { world, c } = game();
  const { companies } = world;
  const prey = companies!.merchants(c).sort((a, b) => world.classOf(b).price - world.classOf(a).price)[0]!;
  const before = companies!.price(c);
  companies!.charge(c.name, 'robbery', 400_000);
  const robbed = companies!.price(c);
  expect(before - robbed).toBeCloseTo(400, 0);
  for (let i = 0; i < 60; i++) world.step();
  expect(companies!.price(c)).toBeLessThan(robbed); // what it earns has gone down as well
  prey.lost = true;
  expect(companies!.price(c)).toBeLessThan(robbed - 0.0008 * world.classOf(prey).price);
});

it('pays dividends to its owners out of its own money', () => {
  const { world, c } = game();
  const { companies, trade } = world;
  trade!.money = 1e9;
  companies!.buyShares(c.name, 400);
  let paid = 0;
  for (let h = 0; h < 4; h++) {
    c.money += 2e6; c.opening += 2e6; // a good hour
    c.books.cargo += 2e6; c.opening -= 2e6;
    const mine = trade!.money;
    run(world, 3600);
    paid += trade!.money - mine;
  }
  expect(c.books.dividends).toBeLessThan(0);
  expect(paid).toBeGreaterThan(0);
  expect(Math.abs(paid + 0.4 * c.books.dividends)).toBeLessThan(5);
  honest(world);
});

it('gives the owner of a tenth cheaper harbours, and an owner of half its orders', () => {
  const { world, c } = game();
  const { companies, trade, estate } = world;
  trade!.money = 1e9;
  const portId = companies!.harbours(c)[0]!;
  const ship = world.mine[0]!;
  const due = estate!.duesFor(120);
  ship.dockedAt = portId;
  Object.defineProperty(ship.spec, 'length', { value: 120, configurable: true });
  expect(estate!.dues(ship)).toBe(due);
  companies!.buyShares(c.name, 100);
  // They do not like being bought, so the full price goes up a little.
  const asked = world.politics!.dues(YOU, c.name);
  expect(0.9 * asked).toBeLessThan(0.95);
  expect(estate!.dues(ship)).toBe(Math.round(0.9 * due * asked));
  expect(companies!.discount(portId)).toBe(0.9);

  expect(companies!.vote(c.name, 'property').ok).toBe(false);
  expect(companies!.orderFor(c.name, 'coaster').ok).toBe(false);
  companies!.buyShares(c.name, 150);
  expect(companies!.vote(c.name, 'property').ok).toBe(true);
  companies!.buyShares(c.name, CONTROL_AT - 250);
  expect(companies!.controls(c)).toBe(true);
  expect(estate!.dues(ship)).toBe(0);

  const money = trade!.money;
  c.money += 5e6; c.opening += 5e6;
  expect(companies!.orderFor(c.name, 'coaster').ok).toBe(true);
  expect(companies!.buildFor(c.name, world.land!.ports.find((p) => estate!.freePlots(p) > 0)!.id, 'farm').ok).toBe(true);
  expect(trade!.money).toBe(money); // the company pays
  expect(c.orders.length).toBe(1);
  const fleet = companies!.merchants(c);
  expect(companies!.sellFor(c.name, fleet[0]!.id).ok).toBe(true);
  expect(fleet[0]!.foreign!.leaving).toBe(true);
  honest(world);
});

it('sails a route of ours when told to', () => {
  const { world, c } = game();
  world.trade!.money = 1e9;
  world.companies!.buyShares(c.name, 600);
  const routeId = world.fleet!.saveRoute([7, 5].map(newStop)).routeId!;
  const ship = world.companies!.merchants(c)[0]!;
  expect(world.companies!.routeFor(c.name, ship.id, routeId).ok).toBe(true);
  const calls: number[] = [];
  run(world, 7000, () => {
    if (ship.dockedAt !== null && calls.at(-1) !== ship.dockedAt) calls.push(ship.dockedAt);
    return calls.length >= 4;
  });
  expect(calls.slice(-2).sort()).toEqual([5, 7]);
});

it('becomes part of our fleet when we own every share', () => {
  const { world, c } = game();
  const { companies, trade, estate } = world;
  trade!.money = 1e9;
  const ships = companies!.ships(c).length;
  const harbour = companies!.harbours(c)[0]!;
  expect(companies!.merge(c.name).ok).toBe(false);
  companies!.buyShares(c.name, SHARES);
  const cash = c.money;
  const before = trade!.money;
  expect(companies!.merge(c.name).ok).toBe(true);
  expect(world.mine.length).toBe(1 + ships);
  expect(estate!.ownsHarbour(harbour)).toBe(true);
  expect(trade!.money).toBeCloseTo(before + cash, 0);
  expect(companies!.find(c.name)).toBeUndefined();
  // Its ships sail on for us, and a new company is founded after a while.
  run(world, 1200);
  expect(companies!.list.length).toBe(4);
  expect(loadGame(saveGame(world)).companies!.save()).toEqual(companies!.save());
});

it('goes bankrupt when it cannot pay, and what it had is auctioned', () => {
  const { world, c } = game();
  const { companies, trade } = world;
  trade!.money = 1e8;
  companies!.buyShares(c.name, 10);
  companies!.charge(c.name, 'robbery', 6e7);
  expect(run(world, 1300, () => !companies!.find(c.name))).toBe(true);
  const lots = [...companies!.lots];
  expect(lots.some((l) => l.what === 'ship')).toBe(true);
  expect(lots.some((l) => l.what === 'plant')).toBe(true);
  const ship = lots.find((l) => l.what === 'ship')!;
  const before = trade!.money;
  expect(companies!.bid(ship.id).ok).toBe(true);
  expect(trade!.money).toBe(before - ship.price);
  expect(world.mine.length).toBe(2);
  expect(companies!.bid(ship.id).ok).toBe(false);
  // Cheaper than new, but not so cheap that the yards would pay more for it.
  expect(ship.price).toBeGreaterThan(trade!.resale(world.classOf(world.mine[1]!), 0));
  run(world, 1200);
  expect(companies!.lots.length).toBe(0);
  expect(companies!.list.length).toBe(4);
  run(world, 1200);
  expect(world.ships.every((s) => s.foreign?.company !== 'For sale')).toBe(true);
  honest(world);
});

it('sells us its property for more than the usual price', () => {
  const { world, c } = game();
  const { estate, trade } = world;
  trade!.money = 1e8;
  const plant = world.companies!.plants(c)[0]!;
  const had = c.money;
  expect(estate!.buyPlant(plant.id).ok).toBe(true);
  expect(1e8 - trade!.money).toBe(1.25 * PLANTS[plant.kind].price);
  expect(c.money - had).toBe(1.25 * PLANTS[plant.kind].price);
  expect(plant.mine && !plant.owner).toBe(true);
  honest(world);
});

it('is the same after saving and loading, and older saves get companies', () => {
  const { world } = game(3);
  run(world, 1500);
  const twin = loadGame(saveGame(world));
  twin.focusId = 0;
  twin.coarse = true;
  run(world, 900);
  run(twin, 900);
  expect(twin.companies!.save()).toEqual(world.companies!.save());
  const old = JSON.parse(saveGame(world));
  old.version = 8;
  delete old.companies;
  delete old.estate.held;
  for (const p of old.estate.plants) delete p.owner;
  for (const s of old.ships) if (s.foreign) { s.foreign.company = 'Blue Anchor'; for (const l of s.foreign.cargo) l.paid = 0; }
  const back = loadGame(JSON.stringify(old));
  expect(back.companies!.list.length).toBe(4);
  expect(back.ships.length).toBe(world.ships.length);
  run(back, 1500);
  honest(back);
  expect(shipClass('coaster').price).toBeGreaterThan(0);
});
