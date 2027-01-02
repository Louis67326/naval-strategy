import { expect, it } from 'vitest';
import { flash, searchlightSpot } from '../src/render/lamps';
import { shapeOf } from '../src/render/shipModel';
import { SHIP_CLASSES } from '../src/sim/catalog';
import { armed } from '../src/sim/shipSpec';

it('every warship has a searchlight that stands on the ship, above the deck and clear of the radar', () => {
  for (const { id, spec } of SHIP_CLASSES) {
    const spot = searchlightSpot(spec);
    if (!armed(spec) || spec.submarine) { expect(spot, id).toBeNull(); continue; }
    expect(spot, id).not.toBeNull();
    expect(spot!.y, id).toBeGreaterThan(spec.freeboard);
    expect(Math.abs(spot!.x), id).toBeLessThan(spec.length / 2);
    const { radar } = shapeOf(spec);
    if (radar) expect(Math.hypot(spot!.x - radar[0], spot!.z - radar[2]), id).toBeGreaterThanOrEqual(4);
  }
});

it('a lighthouse flashes twice and is dark in between', () => {
  const light = Array.from({ length: 90 }, (_, i) => flash(i / 10));
  const starts = light.filter((v, i) => v >= 0.5 && light[(i + 89) % 90]! < 0.5).length;
  expect(starts).toBe(2);
  expect(light.filter((v) => v < 0.05).length).toBeGreaterThan(40);
});
