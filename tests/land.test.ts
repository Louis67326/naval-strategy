import { expect, it } from 'vitest';
import { HARBOUR_RADIUS, Land } from '../src/sim/land';
import { Navigator } from '../src/sim/navigation';

const land = new Land();
const navigator = new Navigator(land);

it('gives every port a quay on the shore and deep harbour water', () => {
  for (const p of land.ports) {
    expect(Math.abs(land.height(p.quay.x, p.quay.z)), p.name).toBeLessThan(1);
    expect(land.height(p.centre.x, p.centre.z), p.name).toBeLessThan(-20);
    expect(land.shoreDistance(p.centre.x, p.centre.z), p.name).toBeGreaterThan(260);
    for (const q of land.ports) {
      if (q !== p) expect(Math.hypot(p.centre.x - q.centre.x, p.centre.z - q.centre.z)).toBeGreaterThan(4 * HARBOUR_RADIUS);
    }
  }
});

it('finds a sea route between every pair of ports that stays off the land', () => {
  for (const a of land.ports) for (const b of land.ports) {
    if (a === b) continue;
    const path = navigator.route(a.centre, b.centre)!;
    expect(path, `${a.name} to ${b.name}`).not.toBeNull();
    expect(path.at(-1)).toEqual(b.centre);
    let from = a.centre;
    for (const to of path) {
      for (let f = 0; f <= 1; f += 0.02) {
        expect(land.shoreDistance(from.x + (to.x - from.x) * f, from.z + (to.z - from.z) * f)).toBeGreaterThan(150);
      }
      from = to;
    }
  }
});
