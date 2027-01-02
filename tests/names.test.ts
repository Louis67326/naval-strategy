import { expect, it } from 'vitest';
import { freshName } from '../src/sim/names';
import { createTradingGame, loadGame, saveGame } from '../src/sim/world';

const names = (world: ReturnType<typeof createTradingGame>): string[] => [...world.ships.map((s) => s.name), ...world.navy!.hulls.map((h) => h.name)];

it('gives every ship a name of its own, the player\'s, other companies\' and the navy\'s', () => {
  const world = createTradingGame(5, true);
  for (let i = 0; i < 12; i++) world.trade!.orders.push({ classId: i % 3 ? 'coaster' : 'frigate', portId: 0, readyAt: 0 });
  for (let i = 0; i < 60; i++) world.step();
  const all = names(world);
  expect(all.length).toBeGreaterThan(25);
  expect(new Set(all).size).toBe(all.length);
  for (const n of all) expect(n).not.toMatch(/\d|escort/);
  expect(world.rename(world.mine[0]!.id, all.at(-1)!.toUpperCase()).ok).toBe(false);
});

it('never runs out of names', () => {
  const taken = new Set<string>();
  for (let i = 0; i < 400; i++) taken.add(freshName(i % 2 === 0, taken, i));
  expect(taken.size).toBe(400);
});

it('gives proper names to escorts and navy ships in old saves, and leaves the player\'s alone', () => {
  const world = createTradingGame(5, true);
  const data = JSON.parse(saveGame(world));
  data.version = 11;
  data.ships[0].name = 'Coaster 1';
  const escort = data.ships.find((s: { foreign?: { role: string } }) => s.foreign?.role === 'escort');
  escort.name = "Solway's escort";
  data.navy.hulls.forEach((h: { name: string }, i: number) => { h.name = `Navy frigate ${i + 1}`; });
  const loaded = loadGame(JSON.stringify(data));
  expect(loaded.mine[0]!.name).toBe('Coaster 1');
  const all = names(loaded);
  expect(new Set(all).size).toBe(all.length);
  expect(all.some((n) => /escort|Navy/.test(n))).toBe(false);
});
