import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { createTradingGame, loadGame, saveGame } from '../src/sim/world';

it('a trawler fills its hold, sells the catch and goes out again, until few fish are left', () => {
  const world = createTradingGame(3);
  world.coarse = true;
  world.focusId = 0;
  world.trade!.money = 1e6;
  const ship = world.berthNew(shipClass('trawler').spec, 7);
  const { jobs } = world.support!;
  const [first] = world.support!.options(ship);
  expect(first!.text).toContain('plenty of fish');
  expect(world.support!.assign(ship.id, first!.targetId).ok).toBe(true);
  let sold = 0;
  let copied = false;
  const ground = jobs.grounds.find((g) => first!.text.startsWith(g.name))!;
  let fewest = 1;
  for (let i = 0; i < 60 * 60 * 40; i++) {
    world.step();
    if (i % 60) continue;
    fewest = Math.min(fewest, ground.fish);
    for (const e of world.drainEvents()) if (e.type === 'sold') sold++;
    if (!copied && ship.duty?.kind === 'service' && ship.duty.busy) { copied = true; expect(saveGame(loadGame(saveGame(world)))).toBe(saveGame(world)); }
  }
  expect(copied).toBe(true);
  expect(sold).toBeGreaterThanOrEqual(2);
  expect(world.trade!.money).toBeGreaterThan(1e6 + 100_000);
  expect(fewest).toBeLessThan(0.98);
  // A fleet can empty it, and then the catch is poor.
  ground.fish = 0;
  expect(world.support!.options(ship).find((o) => o.targetId === first!.targetId)!.text).toContain('few fish left');
  // Left alone, they come back.
  ground.fish = 0.1;
  for (let i = 0; i < 3600; i++) jobs.tick();
  expect(ground.fish).toBeGreaterThan(0.5);
}, 60_000);
