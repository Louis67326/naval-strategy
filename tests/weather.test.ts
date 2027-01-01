import { expect, it } from 'vitest';
import { WEATHER } from '../src/sim/weather';
import { createTradingGame, loadGame, saveGame } from '../src/sim/world';

it('changes by itself, starts fine and sees every kind in time', () => {
  const world = createTradingGame(2);
  const w = world.weather!;
  w.changing = true;
  const seen: string[] = [w.kind];
  for (let t = 0; t < 400_000; t += 20) {
    world.tick += 1200;
    w.step();
    if (w.kind !== seen.at(-1)) { expect(WEATHER[seen.at(-1) as 'fine'].next).toHaveProperty(w.kind); seen.push(w.kind); }
    expect(world.seaState).toBe(WEATHER[w.kind].sea);
    if (t < 1400) expect(w.kind).toBe('fine');
  }
  expect(new Set(seen).size).toBe(5);
  expect(seen.filter((k) => k === 'storm').length).toBeLessThan(seen.length / 4);
});

it('can be turned off, and is saved', () => {
  const world = createTradingGame(2, true);
  world.weather!.become('storm');
  expect(loadGame(saveGame(world)).weather!.save()).toEqual(world.weather!.save());
  world.weather!.setChanging(false);
  expect(world.weather!.kind).toBe('fine');
  expect(world.seaState).toBe(0);
});
