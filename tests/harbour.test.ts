import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES } from '../src/sim/catalog';
import { BERTHS, PIERS, PIER_END, PIER_HALF, berthSpot, fromSea, onBreakwater, toSea } from '../src/sim/harbour';
import { createTradingGame } from '../src/sim/world';

const world = createTradingGame(3);
const { ports } = world.land!;

describe('harbours', () => {
  it('have room for the widest ships side by side, clear of every pier', () => {
    const beam = Math.max(...SHIP_CLASSES.map((c) => c.spec.beam));
    const spots = BERTHS.map((n) => berthSpot(n, beam).along).sort((a, b) => a - b);
    spots.slice(1).forEach((s, i) => expect(s - spots[i]!).toBeGreaterThan(beam + 8));
    for (const s of spots) for (const p of PIERS) expect(Math.abs(s - p)).toBeGreaterThan(beam / 2 + PIER_HALF + 2);
  });
  it('can be reached and left without meeting a breakwater', () => {
    for (const a of ports) for (const b of ports) {
      if (a === b) continue;
      const path = [a.centre, ...world.passage(a.centre, b.centre, [])!];
      for (let i = 1; i < path.length; i++) {
        const [p, q] = [path[i - 1]!, path[i]!];
        const n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 6);
        for (let k = 0; k <= n; k++) for (const port of [a, b]) expect(onBreakwater(port, p.x + ((q.x - p.x) * k) / n, p.z + ((q.z - p.z) * k) / n)).toBe(false);
      }
    }
  });
  it('bring a ship alongside without pushing it through a pier', () => {
    const game = createTradingGame(3);
    const ship = game.mine[0]!;
    const port = game.land!.ports[7]!;
    for (const [out, along] of [[520, -40], [640, 150], [450, 210]] as const) {
      const at = toSea(port, { out, along });
      game.place(ship, at.x, at.z, port.quay);
      for (let i = 0; i < 60; i++) game.step();
      expect(game.dock(ship.id)).toBe(true);
      const berth = berthSpot(ship.berth!, ship.spec.beam);
      let inside = false;
      for (let i = 0; i < 60 * 600; i++) {
        game.step();
        const p = fromSea(port, ship.position.x, ship.position.z);
        if (Math.abs(p.along - berth.along) > 3 && p.out < PIER_END + ship.spec.length / 2 && inside) throw new Error('came out again');
        if (Math.abs(p.along - berth.along) < 1.5 && p.out < PIER_END + 20) inside = true;
      }
      const p = fromSea(port, ship.position.x, ship.position.z);
      expect(Math.abs(p.out - berth.out)).toBeLessThan(2);
      expect(Math.abs(p.along - berth.along)).toBeLessThan(2);
    }
  });
});
