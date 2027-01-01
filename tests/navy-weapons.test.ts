import { describe, expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import type { Ship } from '../src/sim/ship';
import { createTradingGame, loadGame, saveGame, type SimEvent, type World } from '../src/sim/world';

/** One of ours and a navy ship on open water, 5 km apart, with the law after us or not. */
function scene(mine: string, theirs: string, wanted: number, seed = 1): { world: World; ship: Ship; navy: Ship } {
  const world = createTradingGame(seed, false);
  world.focusId = 0;
  const { land } = world;
  let at = { x: 0, z: 0 };
  for (let x = -20_000; x <= 20_000; x += 1000) for (let z = -20_000; z <= 20_000; z += 1000) {
    if (land!.shoreDistance(x, z) > land!.shoreDistance(at.x, at.z)) at = { x, z };
  }
  const ship = world.berthNew(shipClass(mine).spec, 7);
  world.place(ship, at.x, at.z, { x: at.x + 1, z: at.z });
  const navy = world.berthNew(shipClass(theirs).spec, 7);
  world.place(navy, at.x - 2500, at.z, at);
  navy.foreign = {
    company: 'Navy', role: 'navy', cargo: [], bound: null, nextAt: 0, courage: 9, fear: 0, threats: 0,
    surrendered: false, robbed: false, prey: null, retiring: false,
  };
  world.piracy!.restore({ wanted, outlaws: wanted ? [ship.id] : [], alarm: wanted ? at : null, navyAt: 1e9, hotUntil: 1e9 });
  return { world, ship, navy };
}
function watch(world: World, seconds: number, until?: () => boolean): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < seconds * 60 && !until?.(); i++) { world.step(); all.push(...world.drainEvents()); }
  return all;
}

describe('the navy and its weapons', () => {
  it('leaves honest ships alone', () => {
    for (const theirs of ['destroyer', 'submarine']) {
      const { world, ship } = scene('freighter', theirs, 0);
      expect(watch(world, 240).some((e) => e.type === 'launched' || e.type === 'fired')).toBe(false);
      expect(ship.hitsTaken).toBe(0);
    }
  });
  it('uses guns against small offenders and everything against the worst', () => {
    const mild = scene('destroyer', 'frigate', 2);
    const some = watch(mild.world, 150, () => mild.world.piracy!.wanted >= 3);
    expect(some.some((e) => e.type === 'fired')).toBe(true);
    expect(some.some((e) => e.type === 'launched')).toBe(false);
    expect(mild.navy.stores!.missiles).toBe(4);
    const hard = scene('destroyer', 'frigate', 4);
    watch(hard.world, 200, () => hard.navy.stores!.missiles < 4);
    expect(hard.navy.stores!.missiles).toBeLessThan(4);
  });
  it('never hits the innocent ship beside the guilty one', () => {
    const { world, ship, navy } = scene('patrol', 'destroyer', 5);
    const friend = world.berthNew(shipClass('container').spec, 7);
    world.place(friend, navy.position.x + 1500, navy.position.z + 60, ship.position); // right in the line of fire
    for (let n = 0; n < 4; n++) {
      world.ordnance.launch(navy.id, 'missiles', ship.id);
      watch(world, 2.1);
    }
    watch(world, 25);
    expect(friend.hitsTaken).toBe(0);
  });
  it('hunts a submarine with sonar and torpedoes', () => {
    const { world, ship, navy } = scene('submarine', 'frigate', 4);
    world.setDepth(ship.id, 40);
    ship.position = { ...ship.position, y: ship.centreOfGravity.y - 40 };
    world.setHelm(ship.id, 0.8, 0);
    let pinged = false;
    watch(world, 600, () => { pinged ||= navy.pinging; return navy.stores!.torpedoes < 4; });
    expect(pinged).toBe(true);
    expect(navy.stores!.torpedoes).toBeLessThan(4);
  });
  it('sends submarines that fire from under water', () => {
    const { world, ship, navy } = scene('destroyer', 'submarine', 5);
    world.place(navy, ship.position.x - 5000, ship.position.z, ship.position);
    world.setHelm(ship.id, 0.1, 0);
    watch(world, 600, () => navy.stores!.torpedoes < 10);
    expect(navy.stores!.torpedoes).toBeLessThan(10);
    expect(navy.submerged).toBe(true);
  });
  it('warns of what is coming, and officers use decoys by themselves', () => {
    const { world, ship, navy } = scene('patrol', 'destroyer', 5);
    world.place(ship, navy.position.x + 6000, navy.position.z, navy.position);
    expect(world.ordnance.launch(navy.id, 'missiles', ship.id).ok).toBe(true);
    const seen = watch(world, 30);
    expect(seen.some((e) => e.type === 'incoming' && e.shipId === ship.id)).toBe(true);
    expect(ship.stores!.chaff).toBeLessThan(4);
  });
});

describe('weapons in the trading game', () => {
  it('count as crimes when used on a merchant', () => {
    const { world, ship, navy } = scene('destroyer', 'freighter', 0);
    Object.assign(navy.foreign!, { role: 'merchant', courage: 0.5 });
    expect(world.ordnance.launch(ship.id, 'missiles', navy.id).message).toBe('Contact lost');
    watch(world, 2);
    expect(world.ordnance.launch(ship.id, 'missiles', navy.id).ok).toBe(true);
    expect(world.piracy!.wanted).toBeGreaterThan(0.2);
    watch(world, 30);
    expect(navy.hitsTaken).toBe(1);
    expect(navy.foreign!.surrendered).toBe(true);
  });
  it('cost money to replace, in port', () => {
    const world = createTradingGame();
    world.trade!.money = 1_000_000;
    const ship = world.berthNew(shipClass('frigate').spec, 7);
    expect(world.rearm(ship.id).ok).toBe(false);
    ship.stores!.missiles -= 2;
    ship.stores!.chaff = 0;
    expect(world.ordnance.rearmCost(ship.id)).toBe(178_000);
    expect(world.rearm(ship.id).ok).toBe(true);
    expect(world.trade!.money).toBe(822_000);
    expect(ship.stores).toEqual(ship.spec.stores);
  });
  it('carry on exactly after saving with weapons in flight and a submarine under water', () => {
    const { world: a, ship, navy } = scene('submarine', 'destroyer', 5);
    a.setDepth(ship.id, 30);
    watch(a, 20);
    a.ordnance.launch(navy.id, 'torpedoes', ship.id);
    a.ordnance.launch(ship.id, 'torpedoes', navy.id);
    a.ordnance.decoy(ship.id);
    watch(a, 5);
    expect(a.ordnance.items.length).toBeGreaterThan(0);
    for (const s of a.ships) a.setTrigger(s.id, false);
    a.shells = [];
    const b = loadGame(saveGame(a));
    expect(b.ship(ship.id).depth).toBeCloseTo(ship.depth, 6);
    watch(a, 1); watch(b, 1);
    expect(b.ordnance.save()).toEqual(a.ordnance.save());
  });
  it('are added to ships from older saves', () => {
    const world = createTradingGame();
    const id = world.berthNew(shipClass('destroyer').spec, 7).id;
    const old = JSON.parse(saveGame(world));
    old.version = 3;
    delete old.ordnance; delete old.traffic; delete old.piracy;
    for (const s of old.ships) {
      for (const f of ['backing', 'stores', 'depthOrder', 'pinging', 'foreign', 'course']) delete s[f];
      if (s.id === id) s.damage.systems.length = 5; // engine, steering, pumps and two guns
    }
    const back = loadGame(JSON.stringify(old)).ship(id);
    expect(back.stores!.missiles).toBe(8);
    expect(back.damage.output('sensors')).toBe(1);
    expect(back.backing).toBe(0);
  });
});
