import { expect, it } from 'vitest';
import { createTradingGame } from '../src/sim/world';
import { deals } from '../src/ui/deals';
import { advise, type Screen, type Step } from '../src/ui/guide';

/** Somebody who does exactly what the guide says, taking eight seconds over each step. */
it('leads a new player to a first profit within five minutes', () => {
  for (const seed of [1, 2, 3]) {
    const world = createTradingGame(seed, true);
    const ship = world.mine[0]!;
    world.focusId = ship.id;
    world.coarse = true;
    const screen: Screen = { port: true, map: false, chosen: null, warp: 1 };
    const steps: Step[] = [];
    let seconds = 0;
    let sold = false;
    const start = world.trade!.money;
    while (!sold && seconds < 300) {
      const a = advise(world, ship, screen, false);
      if (a.step !== steps.at(-1)) steps.push(a.step);
      const wait = a.step === 'wait' ? 1 : 8;
      const until = world.time + wait * screen.warp;
      while (world.time < until) world.step();
      seconds += wait;
      const good = world.trade!.hold(ship.id)[0]?.good ?? 0;
      const best = deals(world, ship)[0];
      if (a.step === 'buy') expect(world.buyGoods(ship.id, best!.good!, best!.tonnes).ok).toBe(true);
      else if (a.step === 'sail') { expect(world.setCourse(ship.id, best!.portId).ok).toBe(true); screen.port = false; }
      else if (a.step === 'map') { screen.port = false; screen.map = true; }
      else if (a.step === 'pick') screen.chosen = a.portId;
      else if (a.step === 'send') { expect(world.setCourse(ship.id, screen.chosen!).ok).toBe(true); screen.map = false; }
      else if (a.step === 'time') screen.warp = { 1: 5, 5: 15 }[screen.warp] ?? 15;
      else if (a.step === 'open') screen.port = true;
      else if (a.step === 'sell') sold = world.sellGoods(ship.id, good, world.trade!.loaded(ship.id)).ok;
      if (ship.dockedAt !== null && a.step === 'wait') { screen.warp = 1; screen.port = true; }
    }
    expect(sold).toBe(true);
    expect(world.trade!.money).toBeGreaterThan(start * 1.2);
    expect(steps).toEqual(['buy', 'sail', 'time', 'wait', 'sell']);
  }
});
