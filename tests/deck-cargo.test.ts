import { expect, it } from 'vitest';
import { containersFor } from '../src/render/deckCargo';
import { shapesOf } from '../src/render/shipModel';
import { SHIP_CLASSES, bulkIn, shipClass } from '../src/sim/catalog';
import { GOODS } from '../src/sim/market';
import { createTradingGame } from '../src/sim/world';

/** Ships whose whole cargo stands on deck in containers. */
const BOXES = ['feeder', 'freighter', 'shortsea', 'container', 'nuclear', 'giant'];

it.each(BOXES)('%s shows exactly as many containers as it has cargo aboard', (id) => {
  const type = shipClass(id);
  const deck = shapesOf(type.spec).deck!;
  expect(deck.count).toBeGreaterThan(50);
  const world = createTradingGame(1);
  const ship = world.berthNew(type.spec, world.land!.ports.find((p) => p.maxLength >= type.spec.length)!.id);
  expect(containersFor(deck.count, world.laden(ship))).toBe(0);
  for (const good of [0, 1]) for (const share of [0.1, 0.25, 0.5, 0.75, 1]) {
    world.trade!.seize(ship.id, [{ good, tonnes: Math.round((type.capacity * share) / bulkIn(type, good)), paid: 0 }]);
    const shown = containersFor(deck.count, world.laden(ship));
    expect(Math.abs(shown / deck.count - share), `${GOODS[good]!.name} ${share}`).toBeLessThan(0.5 / deck.count + 0.001);
    world.trade!.forget(ship.id);
  }
});
it('counts other companies\' ships the same way', () => {
  const world = createTradingGame(1, true);
  const ship = world.traffic!.launch(world.companies!.list[0]!, 'freighter');
  ship.foreign!.cargo = [{ good: 0, tonnes: 1200, paid: 0 }];
  expect(world.laden(ship)).toBeCloseTo(0.1, 5);
  expect(containersFor(200, world.laden(ship))).toBe(20);
});
it('never leaves a container hanging in the air', () => {
  for (const { spec } of SHIP_CLASSES) {
    const { deck } = shapesOf(spec);
    if (!deck) continue;
    expect(deck.corners).toHaveLength(deck.count + 1);
    const at = deck.whole.attributes.position!;
    const placed: { x: number; y: number; z: number }[] = [];
    for (let n = 0; n < deck.count; n++) {
      let [x0, x1, y, z0, z1] = [1e9, -1e9, 1e9, 1e9, -1e9];
      for (let i = deck.corners[n]!; i < deck.corners[n + 1]!; i++) { x0 = Math.min(x0, at.getX(i)); x1 = Math.max(x1, at.getX(i)); y = Math.min(y, at.getY(i)); z0 = Math.min(z0, at.getZ(i)); z1 = Math.max(z1, at.getZ(i)); }
      const box = { x: (x0 + x1) / 2, y, z: (z0 + z1) / 2 };
      const column = placed.filter((p) => Math.abs(p.x - box.x) < 1 && Math.abs(p.z - box.z) < 1);
      // Each one stands on the one before it in its stack.
      if (column.length) expect(Math.abs(box.y - Math.max(...column.map((p) => p.y)) - 2.65), spec.name).toBeLessThan(0.3);
      placed.push(box);
    }
  }
});
