import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SEA_STATES, createMilestoneOne } from '../src/sim/world';

it('gives identical results for the same seed and commands', () => {
  const play = (): string => {
    const { world, warship, cargo } = createMilestoneOne(7);
    world.setHelm(warship.id, 1, 0.4);
    world.setAim(warship.id, { kind: 'ship', shipId: cargo.id });
    world.setTrigger(warship.id, true);
    for (let i = 0; i < 1800; i++) world.step();
    return JSON.stringify([warship.position, warship.orientation, cargo.position, world.shells, world.drainEvents()]);
  };
  expect(play()).toBe(play());
});

it('changes sea state gradually', () => {
  const { world } = createMilestoneOne();
  world.setSeaState(2);
  let last = world.waves.sample(0, 0, 0).height; let jump = 0;
  for (let i = 0; i < 60 * 12; i++) {
    world.step();
    const h = world.waves.sample(0, 0, world.time).height;
    jump = Math.max(jump, Math.abs(h - last)); last = h;
  }
  expect(world.waves.windSpeed).toBe(SEA_STATES[2].wind);
  expect(world.waves.gain).toBe(1);
  expect(jump).toBeLessThan(0.15);
});

it('keeps the simulation independent of graphics', () => {
  for (const file of readdirSync('src/sim')) {
    const source = readFileSync(`src/sim/${file}`, 'utf8');
    for (const [, path] of source.matchAll(/from '([^']+)'/g)) expect(path, file).toMatch(/^\.\/\w+$/);
  }
});
