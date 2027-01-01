import { describe, expect, it } from 'vitest';
import { vec } from '../src/sim/math';
import { Ship } from '../src/sim/ship';
import type { ShipSpec } from '../src/sim/shipSpec';
import { WaveField } from '../src/sim/waves';

const DT = 1 / 60;
export const flat = (): WaveField => { const w = new WaveField(10, 0); w.gain = 0; return w; };
export function run(ship: Ship, seconds: number, waves = flat(), each?: () => void): void {
  for (let i = 0; i < seconds * 60; i++) { ship.step(DT, waves, i * DT); each?.(); }
}

/** Checks every ship class must pass. One file per ship so they run in parallel. */
export const handlingSuite = (name: string, spec: ShipSpec): void => { describe(name, () => {
  it('floats level at its design draft', () => {
    const s = new Ship(1, spec, 0, 0, 0);
    s.position = vec(0, s.position.y + 1.5, 0);
    run(s, 90);
    expect(s.toWorld(vec()).y).toBeCloseTo(0, 1);
    expect(Math.abs(s.roll)).toBeLessThan(0.002);
    expect(Math.abs(s.pitch)).toBeLessThan(0.002);
  });
  it('rolls back upright with a believable period', () => {
    const s = new Ship(1, spec, 0, 0, Math.PI / 2);
    s.orientation = { x: Math.sin(0.1), y: 0, z: 0, w: Math.cos(0.1) };
    const crossings: number[] = [];
    let last = s.roll; let i = 0;
    expect(last).toBeGreaterThan(0.19);
    run(s, 120, flat(), () => {
      if (last > 0 && s.roll <= 0) crossings.push(i * DT);
      last = s.roll; i++;
    });
    const period = crossings[1]! - crossings[0]!;
    expect(period).toBeGreaterThan(7);
    expect(period).toBeLessThan(20);
    expect(Math.abs(s.roll)).toBeLessThan(0.01);
  });
  it('reaches its rated speed and can stop', () => {
    const s = new Ship(1, spec, 0, 0, 0);
    s.throttleOrder = 1;
    run(s, 400);
    expect(s.speed / spec.maxSpeed).toBeGreaterThan(0.97);
    expect(s.speed / spec.maxSpeed).toBeLessThan(1.01);
    s.throttleOrder = -0.4;
    let stopped = false;
    run(s, 400, flat(), () => { stopped ||= s.speed <= 0; });
    expect(stopped).toBe(true);
  });
  it('turns to starboard, heels outward, slows, with a realistic circle', () => {
    const s = new Ship(1, spec, 0, 0, 0);
    s.throttleOrder = 1;
    run(s, 300);
    const x0 = s.position.x;
    s.rudderOrder = 1;
    let heading = s.heading; let turned = 0; let across = 0;
    run(s, Math.max(300, 1.5 * spec.length), flat(), () => { // the largest take their time
      let d = s.heading - heading; if (d < -Math.PI) d += 2 * Math.PI; if (d > Math.PI) d -= 2 * Math.PI;
      turned += d; heading = s.heading;
      if (turned >= Math.PI && !across) across = s.position.x - x0;
    });
    expect(across / spec.length).toBeGreaterThan(2.5);
    expect(across / spec.length).toBeLessThan(7);
    expect(s.roll).toBeLessThan(-0.004);
    expect(s.roll).toBeGreaterThan(-0.3);
    expect(s.speed).toBeLessThan(0.95 * spec.maxSpeed);
  });
  it('does not turn when dead in the water', () => {
    const s = new Ship(1, spec, 0, 0, 1);
    s.rudderOrder = 1;
    run(s, 60);
    expect(s.heading).toBeCloseTo(1, 3);
  });
}); };
