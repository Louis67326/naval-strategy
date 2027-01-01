import { describe, expect, it } from 'vitest';
import { collideShips } from '../src/sim/collision';
import { KNOT, vec } from '../src/sim/math';
import { Ship } from '../src/sim/ship';
import { CARGO_SHIP, WARSHIP } from '../src/sim/shipSpec';
import { WaveField, significantHeight } from '../src/sim/waves';
import { flat, run } from './handling';

const DT = 1 / 60;

describe('waves', () => {
  it('has the wave height the wind should raise, measured at a fixed point', () => {
    const w = new WaveField(12, 1, 3);
    let sum = 0; let sq = 0; const n = 40000;
    for (let i = 0; i < n; i++) { const h = w.sample(50, -20, i * 0.5).height; sum += h; sq += h * h; }
    const hs = 4 * Math.sqrt(sq / n - (sum / n) ** 2);
    expect(hs / significantHeight(12)).toBeGreaterThan(0.9);
    expect(hs / significantHeight(12)).toBeLessThan(1.1);
  });
  it('finds the displaced surface point above a world position', () => {
    const w = new WaveField(14, 1, 3);
    for (let n = 0; n < 50; n++) {
      const x0 = n * 17.3; const z0 = n * -9.1; const t = n * 0.7;
      let x = x0; let y = 0; let z = z0;
      for (const c of w.components) {
        const th = c.k * (c.dirX * x0 + c.dirZ * z0) - c.omega * t + c.phase;
        x -= c.dirX * w.chop * c.amplitude * Math.sin(th);
        z -= c.dirZ * w.chop * c.amplitude * Math.sin(th);
        y += c.amplitude * Math.cos(th);
      }
      expect(Math.abs(w.sample(x, z, t).height - y)).toBeLessThan(0.1);
    }
  });
});

it('reports the heading it was given', () => {
  const s = new Ship(1, WARSHIP, 0, 0, Math.PI / 2);
  expect(s.forward.x).toBeCloseTo(1); // east is +X
  expect(s.heading).toBeCloseTo(Math.PI / 2);
  s.throttleOrder = 1; run(s, 20);
  expect(s.speed / KNOT).toBeGreaterThan(3);
});

it('ships that collide do not pass through each other', () => {
  const a = new Ship(1, WARSHIP, 0, 0, Math.PI / 2);
  const b = new Ship(2, CARGO_SHIP, 250, 5, 0);
  a.throttleOrder = 1;
  let touched = false;
  for (let i = 0; i < 60 * 90; i++) {
    a.step(DT, flat(), 0); b.step(DT, flat(), 0);
    touched = collideShips(a, b) !== null || touched;
    if (i % 60 === 0 && touched) {
      // Bow may not come out of the other side of the freighter.
      const bow = b.toDesign(a.toWorld(vec(75, 0, 0)));
      expect(Math.abs(bow.x) < 76 ? Math.abs(bow.z) : 99).toBeGreaterThan(8);
    }
  }
  expect(touched).toBe(true);
  expect(Math.hypot(b.velocity.x, b.velocity.z)).toBeLessThan(WARSHIP.maxSpeed);
});
