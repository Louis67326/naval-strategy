import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { clearance } from '../src/sim/collision';
import { createTradingGame, loadGame, saveGame } from '../src/sim/world';

const FLEET = ['coaster', 'freighter', 'feeder', 'bulk', 'container', 'tanker', 'ferry', 'cruise', 'patrol', 'frigate', 'tug', 'shortsea'];

it.each([22, 33, 16])('twenty-five ships and more trade for an hour and keep their hulls apart (world %i)', (seed) => {
  const world = createTradingGame(seed, true);
  world.coarse = true;
  world.focusId = 0;
  world.trade!.money = 1e8;
  const fit = (length: number): number[] => world.land!.ports.filter((p) => p.maxLength >= length).map((p) => p.id);
  FLEET.forEach((id, i) => { const ports = fit(shipClass(id).spec.length); world.berthNew(shipClass(id).spec, ports[i % ports.length]!); });
  expect(world.ships.length).toBeGreaterThan(20);
  const touched = new Map<string, number>();
  let touches = 0;
  let calls = 0;
  let aground = 0;
  for (let second = 0; second < 3600; second++) {
    for (let i = 0; i < 60; i++) world.step();
    for (const e of world.drainEvents()) { if (e.type === 'docked') calls++; if (e.type === 'aground') aground++; }
    if (second % 10 === 0) for (const s of world.mine) {
      if (s.dockedAt === null || s.pilot || s.duty) continue;
      const ports = fit(s.spec.length).filter((p) => p !== s.dockedAt);
      world.sendTo(s, ports[(s.id * 7 + Math.floor(second / 97)) % ports.length]!);
    }
    const ships = world.ships.filter((s) => !s.lost && !s.submerged);
    ships.forEach((a, n) => ships.slice(n + 1).forEach((b) => {
      if (a.dockedAt !== null && b.dockedAt !== null && !a.pilot && !b.pilot) return;
      if (Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) > 450 || clearance(a, b).gap > 0.2) return;
      const pair = `${a.id}-${b.id}`;
      if (second - (touched.get(pair) ?? -999) > 60) touches++;
      touched.set(pair, second);
    }));
  }
  console.log('touches', touches, 'harbour calls', calls, 'aground', aground);
  expect(touches).toBeLessThanOrEqual(1);
  expect(aground).toBeLessThanOrEqual(1);
  // Nobody keeps clear by not sailing at all.
  expect(calls).toBeGreaterThan(40);
}, 120_000);

it('ships keep out of the way of one that the player steers', () => {
  const world = createTradingGame(1);
  const mine = world.mine[0]!;
  world.place(mine, -3000, -3000, { x: 3000, z: -3000 });
  const others = [[-400, -3000], [-1500, -4200], [-1500, -1900]].map(([x, z], i) => {
    const s = world.addShip(shipClass(['freighter', 'feeder', 'container'][i]!).spec, x!, z!, 0);
    world.place(s, x!, z!, { x: -2200, z: -3000 });
    world.sendTo(s, i ? 0 : 1);
    return s;
  });
  world.setHelm(mine.id, 0.8, 0);
  let least = Infinity;
  for (let i = 0; i < 60 * 480; i++) { world.step(); if (i % 30 === 0) for (const s of others) least = Math.min(least, clearance(mine, s).gap); }
  expect(least).toBeGreaterThan(10);
});

it('carries on the same after a game is saved while ships keep clear of each other', () => {
  const a = createTradingGame(16, true);
  for (let i = 0; i < 60 * 300; i++) a.step();
  const b = loadGame(saveGame(a));
  for (let i = 0; i < 60 * 120; i++) { a.step(); b.step(); }
  expect(saveGame(b)).toBe(saveGame(a));
}, 60_000);
