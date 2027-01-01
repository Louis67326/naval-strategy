import { expect, it } from 'vitest';
import { CARGO_SHIP } from '../src/sim/shipSpec';
import { FREIGHTER_LOOP, World } from '../src/sim/world';

it('keeps the unattended freighter on its loop', () => {
  const world = new World(1);
  const cargo = world.addShip(CARGO_SHIP, 260, -520, 1.4);
  world.setWaypoints(cargo.id, FREIGHTER_LOOP, 1);
  const visited = new Set<number>();
  let furthest = 0;
  for (let i = 0; i < 60 * 60 * 30; i++) {
    world.step();
    visited.add(cargo.waypointIndex);
    furthest = Math.max(furthest, Math.hypot(cargo.position.x, cargo.position.z));
  }
  expect(visited.size).toBe(4);
  expect(furthest).toBeLessThan(2600);
}, 60000);
