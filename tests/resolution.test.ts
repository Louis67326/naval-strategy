import { expect, it } from 'vitest';
import { Governor } from '../src/render/resolution';

const play = (g: Governor<number>, seconds: number, cost: () => number): void => {
  for (let t = 0; t < seconds * 1000;) { const ms = cost(); g.frame(ms); t += ms; }
};

it('drops resolution until 60 fps is reached, then stays there', () => {
  const g = new Governor([0.75, 1, 1.25, 1.5, 2], 4);
  const cost = (): number => Math.max(16.7, 12 * g.current ** 2);
  play(g, 30, cost);
  expect(g.current).toBe(1);
  play(g, 60, cost);
  expect(g.current).toBe(1);
});
it('rises when there is time to spare', () => {
  const g = new Governor([1, 1.5, 2], 1);
  play(g, 20, () => 16.7);
  expect(g.current).toBe(2);
});
it('does not ruin the picture when the browser itself is capped at 30 fps', () => {
  const g = new Governor([0.75, 1, 1.5, 2], 2);
  play(g, 30, () => 33.3);
  expect(g.current).toBe(1.5);
});
