import { expect, it } from 'vitest';
import { CARGO_SHIP, WARSHIP } from '../src/sim/shipSpec';
import { World } from '../src/sim/world';

it('sinks a freighter by gunfire in a believable time, armour-piercing at the waterline', () => {
  const world = new World(5, 0);
  const a = world.addShip(WARSHIP, 0, 0, 0.9);
  const b = world.addShip(CARGO_SHIP, 0, -1500, Math.PI / 2);
  world.setShell(a.id, 'AP');
  world.setAim(a.id, { kind: 'ship', shipId: b.id });
  world.setTrigger(a.id, true);
  let seconds = 0;
  while (!b.lost && seconds < 1500) { for (let i = 0; i < 60; i++) world.step();
    seconds++;
  }
  expect(b.lost).toBe(true);
  expect(seconds).toBeGreaterThan(60);
  expect(seconds).toBeLessThan(900);
});
