import { describe, expect, it } from 'vitest';
import { TRAIL, plume, strew } from '../src/render/plume';
import { SHIP_CLASSES } from '../src/sim/catalog';

const WIND = { x: 5, z: 2 };
/** Distance from the funnel to the far edge of every puff in the air, after a minute under way. */
function trail(length: number, speed: number, heading: number, warp: number, fps: number): number[] {
  const v = { x: speed * Math.sin(heading), z: -speed * Math.cos(heading) };
  const puff = plume(length, Math.hypot(v.x - WIND.x, v.z - WIND.z), 1, false);
  const born: number[] = [];
  const step = warp / fps;
  let owed = 0;
  let now = 0;
  while (now < 60) {
    now += step;
    owed = strew(owed, puff.rate, step, (share) => born.push(now - step * (1 - share)));
  }
  return born.filter((b) => now - b < puff.life).map((b) => {
    const age = now - b;
    // It leaves the funnel going straight up, and the wind takes hold of it bit by bit.
    const slowed = (1 - Math.exp(-0.55 * age)) / 0.55;
    const x = WIND.x * (age - slowed) - v.x * age;
    const z = WIND.z * (age - slowed) - v.z * age;
    return Math.hypot(x, z) + (1.5 + puff.grow * age) / 2;
  });
}

describe('funnel smoke', () => {
  it.each([1, 5, 15, 30])('is never longer than it should be at %ix', (warp) => {
    for (const { spec } of SHIP_CLASSES) for (const share of [0, 0.3, 1]) for (const heading of [0, 1.5, 3, 4.5]) for (const fps of [15, 60]) {
      const puffs = trail(spec.length, spec.maxSpeed * share, heading, warp, fps);
      expect(Math.max(...puffs)).toBeLessThan((TRAIL + 0.1) * spec.length);
    }
  });
  it('is as long and as dense at every speed of time', () => {
    const [slow, ...fast] = [1, 5, 15, 30].map((warp) => trail(144, 8, 0, warp, 60));
    for (const puffs of fast) {
      expect(Math.max(...puffs)).toBeCloseTo(Math.max(...slow!), -1);
      expect(Math.abs(puffs.length - slow!.length)).toBeLessThan(4);
    }
  });
  it('is laid evenly, without gaps where a frame ended', () => {
    const puffs = trail(144, 8, 0, 30, 20).sort((a, b) => a - b);
    const gaps = puffs.slice(1).map((p, i) => p - puffs[i]!);
    expect(Math.max(...gaps)).toBeLessThan(3);
  });
});
