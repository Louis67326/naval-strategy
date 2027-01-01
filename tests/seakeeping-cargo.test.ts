import { expect, it } from 'vitest';
import { vec } from '../src/sim/math';
import { Ship } from '../src/sim/ship';
import { CARGO_SHIP as SPEC } from '../src/sim/shipSpec';
import { WaveField } from '../src/sim/waves';

// Separate file per ship so the long runs go in parallel.
it.each([0, 1, 2.6])('cargo ship survives ten minutes of rough sea on heading %f', (heading) => {
  const waves = new WaveField(14, 1, 3);
  const ship = new Ship(1, SPEC, 0, 0, heading);
  ship.throttleOrder = 0.7;
  let roll = 0;
  let pitch = 0;
  let sunk = 0;
  for (let i = 0; i < 600 * 60; i++) {
    ship.step(1 / 60, waves, i / 60);
    roll = Math.max(roll, Math.abs(ship.roll));
    pitch = Math.max(pitch, Math.abs(ship.pitch));
    sunk = Math.min(sunk, ship.toWorld(vec()).y);
  }
  expect(roll).toBeGreaterThan(0.01);
  expect(roll).toBeLessThan(0.45);
  expect(pitch).toBeLessThan(0.2);
  expect(sunk).toBeGreaterThan(-5);
}, 60000);
