import { expect, it } from 'vitest';
import { detects } from '../src/sim/sensors';
import { createTradingGame, loadGame, saveGame } from '../src/sim/world';
import { cargoValue } from '../src/sim/traffic';

const run = (world: ReturnType<typeof createTradingGame>, seconds: number): void => {
  world.coarse = true;
  world.focusId = 0;
  const until = world.time + seconds;
  while (world.time < until) world.step();
};

it('keeps other companies trading for two hours without accidents or help from the player', () => {
  const world = createTradingGame(5, true);
  const money = world.trade!.money;
  const merchants = world.traffic!.merchants();
  expect(merchants.length).toBe(8);
  expect(world.mine.length).toBe(1);
  const calls = new Map<number, Set<number>>();
  for (let i = 0; i < 720; i++) {
    run(world, 10);
    for (const s of world.traffic!.merchants()) {
      if (s.dockedAt !== null) calls.set(s.id, (calls.get(s.id) ?? new Set()).add(s.dockedAt));
    }
  }
  const events = world.drainEvents();
  expect(events.filter((e) => e.type === 'lost' || e.type === 'aground' || e.type === 'collision')).toEqual([]);
  for (const m of merchants.filter((s) => world.ships.includes(s))) expect(calls.get(m.id)?.size ?? 0, m.name).toBeGreaterThan(1);
  expect(world.trade!.money).toBe(money); // their fuel and cargo are not ours to pay for
  expect(events.some((e) => e.type === 'hit')).toBe(false);
  expect(world.piracy!.wanted).toBe(0);
});

it('never attacks a player who has done nothing wrong', () => {
  const world = createTradingGame(2, true);
  const guard = world.ships.find((s) => s.foreign?.role === 'escort')!;
  expect(guard).toBeDefined();
  world.place(world.mine[0]!, guard.position.x + 600, guard.position.z, guard.position);
  world.drainEvents();
  run(world, 120);
  expect(world.drainEvents().some((e) => e.type === 'fired')).toBe(false);
});

it('shows only what radar can see, and forgets old sightings', () => {
  const world = createTradingGame(3, true);
  const own = world.mine[0]!;
  run(world, 5);
  for (const s of world.ships.filter((x) => x.foreign)) {
    expect(world.contacts!.list.has(s.id)).toBe(detects(world, own, s));
  }
  const target = world.traffic!.merchants().find((s) => s.dockedAt === null)!;
  world.place(own, target.position.x + 2000, target.position.z, target.position);
  world.contacts!.update();
  expect(world.contacts!.list.get(target.id)?.identified).toBe(true);
  const port = world.land!.ports[7]!;
  target.waypoints = null;
  world.place(own, port.centre.x, port.centre.z, target.position);
  if (!detects(world, own, target)) {
    run(world, 300);
    if (!detects(world, own, target)) expect(world.contacts!.list.has(target.id)).toBe(false);
  }
});

it('saves and restores traffic exactly, and adds it to older games', () => {
  const a = createTradingGame(4, true);
  run(a, 200);
  const b = loadGame(saveGame(a));
  expect(saveGame(b)).toBe(saveGame(a));
  run(a, 200); run(b, 200);
  expect(saveGame(b)).toBe(saveGame(a));
  const old = JSON.parse(saveGame(createTradingGame(4)));
  delete old.traffic; delete old.piracy;
  old.version = 3;
  const world = loadGame(JSON.stringify(old));
  expect(world.traffic!.merchants().length).toBe(8);
  expect(world.mine.length).toBe(1);
  for (const m of world.traffic!.merchants()) expect(world.classOf(m).cabins ? m.foreign!.hopes : cargoValue(m.foreign!.cargo)).toBeGreaterThan(0);
});
