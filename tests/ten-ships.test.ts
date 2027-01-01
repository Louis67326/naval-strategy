import { expect, it } from 'vitest';
import { collideShips } from '../src/sim/collision';
import { newStop } from '../src/sim/fleet';
import { createTradingGame } from '../src/sim/world';

it('a ten-ship fleet runs itself for two hours at a profit, without accidents', () => {
  const world = createTradingGame();
  world.focusId = 0;
  const trade = world.trade!;
  const add = (classId: string, portId: number): number => {
    trade.orders.push({ classId, portId, readyAt: 0 });
    world.step();
    return world.ships.at(-1)!.id;
  };
  const fleet = world.fleet!;
  trade.money = 2_000_000;
  const plan: [number[], string[], string | null][] = [
    [[7, 5], ['freighter', 'freighter'], 'patrol'],
    [[0, 1, 7], ['freighter', 'container'], 'frigate'],
    [[3, 0, 7], ['tanker'], null],
    [[6, 4], ['coaster', 'coaster'], null],
  ];
  const routes = plan.map(([ports, ships, guard]) => {
    const id = fleet.saveRoute(ports.map(newStop)).routeId!;
    for (const s of ships) expect(fleet.assignRoute(add(s, 7), id).ok).toBe(true);
    if (guard) expect(fleet.assignEscort(add(guard, 7), { kind: 'route', id }).ok).toBe(true);
    return fleet.route(id)!;
  });
  fleet.assignRoute(world.ships[0]!.id, routes[0]!.id);
  expect(world.ships.length).toBe(10);
  world.drainEvents();
  const began = performance.now();
  const ticks = 2 * 3600 * 60;
  let touching = 0;
  const atSea = (x: number, z: number): boolean => !world.land!.harbourAt(x, z);
  for (let i = 0; i < ticks; i++) {
    world.step();
    if (i % 300) continue;
    const sailing = world.ships.filter((s) => atSea(s.position.x, s.position.z));
    // Checked on stand-ins, since a contact check pushes ships apart.
    sailing.forEach((a, n) => sailing.slice(n + 1).forEach((b) => { if (collideShips(Object.create(a), Object.create(b))) touching++; }));
  }
  console.log('ms per step', ((performance.now() - began) / ticks).toFixed(4), 'money', Math.round(trade.money));
  const events = world.drainEvents();
  for (const r of routes) console.log(r.name, 'sales', r.sales, 'profit/h', Math.round(fleet.profitPerHour(r) ?? 0));
  const bad = events.filter((e) => e.type === 'collision' || e.type === 'aground' || e.type === 'lost');
  expect(bad).toEqual([]);
  expect(touching).toBeLessThan(6); // of 1440 looks at the whole fleet
  // Everything earned, with cargo still aboard at what it cost.
  const afloat = world.ships.flatMap((s) => trade.hold(s.id)).reduce((a, l) => a + l.paid, 0);
  console.log('worth', Math.round(trade.money + afloat));
  expect(trade.money + afloat).toBeGreaterThan(2_500_000);
  for (const r of routes) expect(r.sales, r.name).toBeGreaterThanOrEqual(1);
}, 60000);
