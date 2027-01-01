import { describe, expect, it } from 'vitest';
import { DAY_LENGTH, MIDDAY, daylight, phaseAt } from '../src/render/daylight';
import { EFFECTS, ladder } from '../src/render/quality';
import { groundHeight } from '../src/render/terrain';
import { createTradingGame } from '../src/sim/world';

describe('time of day', () => {
  const day = Array.from({ length: 2000 }, (_, i) => daylight(i / 2000));

  it('starts in daylight and comes round again', () => {
    expect(daylight(phaseAt(0)).night).toBe(0);
    expect(phaseAt(DAY_LENGTH)).toBeCloseTo(phaseAt(0), 9);
    expect(daylight(MIDDAY)).toMatchObject({ level: 1, night: 0 });
  });
  it('has the sun up for about two thirds of the time', () => {
    const up = day.filter((d) => d.sun.y > 0).length / day.length;
    expect(up).toBeGreaterThan(0.6);
    expect(up).toBeLessThan(0.75);
  });
  it('never lights the scene from below', () => {
    for (const d of day) if (d.strength > 0.02) expect(d.light.y).toBeGreaterThan(0);
  });
  it('changes without jumps, also where the moon takes over from the sun', () => {
    day.forEach((d, i) => {
      const e = day[(i + 1) % day.length]!;
      for (const key of ['strength', 'level', 'night', 'exposure', 'glow'] as const) expect(Math.abs(d[key] - e[key])).toBeLessThan(0.06);
      expect(Math.abs(d.horizon.r - e.horizon.r)).toBeLessThan(0.03);
      if (d.strength > 0.06 && e.strength > 0.06) expect(d.light.distanceTo(e.light)).toBeLessThan(0.05);
    });
  });
  it('stays light enough at night to see by', () => {
    const darkest = Math.min(...day.map((d) => d.level * d.exposure));
    expect(darkest).toBeGreaterThan(0.1);
    expect(darkest).toBeLessThan(0.3);
  });
});

describe('graphics settings', () => {
  it('gives up light shafts first, then reflections, trees and shadows, and only then sharpness', () => {
    const { rungs, start } = ladder('auto', 2);
    const down = rungs.slice(0, start + 1).reverse();
    expect(down[0]!.effects).toEqual(EFFECTS.high);
    expect(down[1]!.effects.shafts).toBe(0);
    expect(down[2]!.effects.mirror).toBeLessThan(down[1]!.effects.mirror);
    expect(down[3]!.effects.trees).toBeLessThan(down[2]!.effects.trees);
    expect(down[3]!.effects.particles).toBeLessThan(down[2]!.effects.particles);
    expect(down[4]!.effects.shadow).toBeLessThan(down[3]!.effects.shadow);
    expect(new Set(down.slice(0, 5).map((r) => r.ratio)).size).toBe(1);
    expect(down[5]!.ratio).toBeLessThan(down[4]!.ratio);
    for (let i = 1; i < rungs.length; i++) expect(rungs[i]!.ratio).toBeGreaterThanOrEqual(rungs[i - 1]!.ratio);
  });
  it('never draws more pixels than the screen has', () => {
    for (const screen of [1, 1.5, 2]) for (const s of ['auto', 'low', 'medium', 'high'] as const) {
      const { rungs, start } = ladder(s, screen);
      expect(Math.max(...rungs.map((r) => r.ratio))).toBeLessThanOrEqual(screen);
      expect(rungs[start]).toBeDefined();
    }
  });
  it('leaves the effects alone when the player has chosen them', () => {
    for (const s of ['low', 'medium', 'high'] as const) for (const r of ladder(s, 2).rungs) expect(r.effects).toEqual(EFFECTS[s]);
  });
});

describe('drawn ground', () => {
  const land = createTradingGame(3).land!;
  it('agrees with the simulation about what is land and what is sea', () => {
    for (let x = -12000; x <= 12000; x += 370) for (let z = -12000; z <= 12000; z += 370) {
      const real = land.height(x, z);
      const drawn = groundHeight(land, x, z);
      expect(drawn).toBeGreaterThanOrEqual(real - 1e-9);
      if (real < 4) expect(drawn).toBe(real);
    }
  });
  it('leaves harbours level', () => {
    for (const p of land.ports) for (let d = -400; d <= 400; d += 80) {
      const x = p.quay.x - p.seaward.x * 200 + p.seaward.z * d;
      const z = p.quay.z - p.seaward.z * 200 - p.seaward.x * d;
      expect(groundHeight(land, x, z)).toBe(land.height(x, z));
    }
  });
});
