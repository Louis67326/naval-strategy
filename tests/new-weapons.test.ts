import { describe, expect, it } from 'vitest';
import * as N from '../src/sim/newWarships';
import * as S from '../src/sim/shipSpec';
import type { ShipSpec, Strike } from '../src/sim/shipSpec';
import type { Ship } from '../src/sim/ship';
import { radarReach } from '../src/sim/sensors';
import { STORE_NAME } from '../src/sim/ordnance';
import { World, createTradingGame, loadGame, saveGame } from '../src/sim/world';

const run = (world: World, seconds: number, until?: () => boolean): boolean => {
  for (let i = 0; i < seconds * 60; i++) { world.step(); if (until?.()) return true; }
  return false;
};
interface Case { from: ShipSpec; at: ShipSpec; kind: Strike; range: number; shots: number; defence?: (target: Ship, world: World) => void; speed?: number; seconds?: number }
/** Hits from so many shots, on average over a few tries. */
function hits(c: Case, tries = 6): number {
  let sum = 0;
  for (let seed = 1; seed <= tries; seed++) {
    const world = new World(seed, 0);
    const shooter = world.addShip(c.from, 0, 0, 0);
    const target = world.addShip(c.at, 0, -c.range, Math.PI / 2);
    world.focusId = 0; // simple physics
    if (target.stores) for (const k of Object.keys(target.stores) as (keyof S.Stores)[]) target.stores[k] = 0;
    target.throttle = target.throttleOrder = c.speed ?? 0.3;
    target.velocity = { x: (c.speed ?? 0.3) * target.spec.maxSpeed, y: 0, z: 0 };
    c.defence?.(target, world);
    const near = (m: { position: { x: number; z: number } }, d: number): boolean => Math.hypot(m.position.x - target.position.x, m.position.z - target.position.z) < d;
    let left = c.shots;
    run(world, c.seconds ?? 420, () => {
      // Its officers use the decoys they have, in good time.
      if (target.stores && (target.stores.chaff || target.stores.noisemakers) && world.ordnance.threats(target).some((m) => near(m, m.kind === 'heavy' ? 900 : 4000))) world.ordnance.decoy(target.id);
      if (left && world.ordnance.launch(shooter.id, c.kind, target.id).ok) left--;
      return target.lost || !left && !world.ordnance.items.length;
    });
    if (!target.lost) expect(left, `${STORE_NAME[c.kind]} not fired: ${world.ordnance.problem(shooter, c.kind, target)}`).toBe(0);
    sum += target.hitsTaken;
  }
  return sum / tries;
}
/** A target that has nothing but the one defence. */
const bare = (spec: ShipSpec, some: Partial<ShipSpec> = {}): ShipSpec => ({ ...spec, closeIn: false, laser: false, guns: [], helicopters: 0, ...some });
const only = (kind: keyof S.Stores) => (t: Ship): void => { t.stores![kind] = t.spec.stores![kind]; };

describe('supersonic missiles', () => {
  const shot = { from: N.STEALTH_CORVETTE, kind: 'supersonic', range: 6000, shots: 4 } as const;
  it('get past interceptors that stop ordinary missiles', () => {
    const plain = hits({ from: S.WARSHIP, kind: 'missiles', range: 6000, shots: 4, at: bare(S.FRIGATE), defence: only('interceptors') });
    const fast = hits({ ...shot, at: bare(S.FRIGATE), defence: only('interceptors') });
    expect(fast).toBeGreaterThan(plain + 1);
  });
  it('are fooled by foil, burnt by lasers, and do not reach far', () => {
    const open = hits({ ...shot, at: bare(S.WARSHIP) });
    const foil = hits({ ...shot, at: bare(S.WARSHIP), defence: only('chaff') });
    const laser = hits({ ...shot, at: bare(S.WARSHIP, { laser: true }) });
    expect(open).toBeGreaterThan(3);
    expect(foil).toBeLessThan(open * 0.7);
    expect(laser).toBeLessThan(open * 0.8);
    const world = new World(1, 0);
    const [a, b] = [world.addShip(N.STEALTH_CORVETTE, 0, 0, 0), world.addShip(S.WARSHIP, 0, -7500, 0)];
    expect(world.ordnance.problem(a, 'supersonic', b)).toBe('Out of range');
  });
});

describe('cruise missiles', () => {
  it('reach twice as far as any other, but give every defence time', () => {
    const at = bare(S.FRIGATE);
    const shot = { from: N.ARSENAL_SHIP, kind: 'cruise', range: 16_000, shots: 4 } as const;
    const open = hits({ ...shot, at });
    const defended = hits({ ...shot, at, defence: only('interceptors') });
    const plain = hits({ from: S.WARSHIP, kind: 'missiles', range: 6000, shots: 4, at, defence: only('interceptors') });
    expect(open).toBeGreaterThan(3);
    expect(defended).toBeLessThanOrEqual(plain);
    expect(hits({ ...shot, at, shots: 16, defence: only('interceptors') }, 3)).toBeGreaterThan(4); // but a large salvo gets through
  }, 60000);
});

describe('lasers', () => {
  it('stop drones and missiles for nothing, one at a time and only in clear air', () => {
    const at = bare(S.WARSHIP, { laser: true });
    const shot = { from: S.WARSHIP, kind: 'missiles', range: 6000 } as const;
    const two = hits({ ...shot, at, shots: 2 });
    const eight = hits({ ...shot, at, shots: 8 });
    const smoke = hits({ ...shot, at, shots: 2, defence: (t, w) => { w.ordnance.decoys.push({ id: 999, kind: 'smoke', foreign: false, x: t.position.x, z: t.position.z + 600, until: 1e9 }); } });
    expect(two).toBeLessThan(0.7);
    expect(eight).toBeGreaterThan(1.5);
    expect(smoke).toBeGreaterThan(two + 0.4);
  }, 60000);
});

describe('drones', () => {
  it('strike beyond the horizon, and fall to autocannons, lasers and jamming', () => {
    const shot = { from: N.ARSENAL_SHIP, kind: 'drones', range: 11_000, shots: 4 } as const;
    const open = hits({ ...shot, at: bare(S.FRIGATE) });
    const flak = hits({ ...shot, at: bare(S.FRIGATE, { guns: N.GUNBOAT.guns }) });
    const laser = hits({ ...shot, at: bare(S.FRIGATE, { laser: true }) });
    const jam = hits({ ...shot, at: bare(S.FRIGATE, { jammer: true }), defence: (t) => { t.jamming = true; } });
    expect(open).toBeGreaterThan(3);
    for (const n of [flak, laser, jam]) expect(n).toBeLessThan(open * 0.6);
  }, 60000);
});

describe('jammers and smoke', () => {
  it('shake off missiles, and hide a ship from the radar they point at until it comes close', () => {
    const shot = { from: S.WARSHIP, kind: 'missiles', range: 7000, shots: 4 } as const;
    const open = hits({ ...shot, at: bare(S.WARSHIP) }, 10);
    const jam = hits({ ...shot, at: bare(S.WARSHIP, { jammer: true }), defence: (t) => { t.jamming = true; } }, 10);
    const smoke = hits({ ...shot, at: bare(N.STEALTH_CORVETTE), speed: 0, defence: (t, w) => { only('smoke')(t); w.ordnance.smoke(t.id); } }, 10);
    expect(jam).toBeLessThan(open * 0.8);
    expect(smoke).toBeLessThan(open * 0.8);
  }, 60000);
});

describe('heavy torpedoes', () => {
  it('sink what ordinary ones only damage, and are stopped by floats and small torpedoes', () => {
    const shot = { from: N.TORPEDO_BOAT, kind: 'heavy', range: 3000, shots: 2, speed: 0.4 } as const;
    const open = hits({ ...shot, at: bare(S.CRUISER) });
    const floats = hits({ ...shot, at: bare(S.CRUISER), defence: only('noisemakers') });
    const small = hits({ ...shot, at: bare(N.AIR_DEFENCE), defence: only('hardkill') });
    expect(open).toBeGreaterThan(1.7);
    expect(floats).toBeLessThan(open * 0.75);
    expect(small).toBeLessThan(open * 0.7);
    const water = (spec: ShipSpec, kind: Strike): number => {
      const world = new World(2, 0);
      const a = world.addShip(spec, 0, 0, 0);
      const t = world.addShip(bare(S.CONTAINER_SHIP), 0, -1500, Math.PI / 2);
      world.ordnance.launch(a.id, kind, t.id);
      run(world, 200, () => t.hitsTaken > 0);
      return t.damage.holes.reduce((n, h) => n + h.area, 0);
    };
    expect(water(N.TORPEDO_BOAT, 'heavy')).toBeGreaterThan(1.5 * water(S.FRIGATE, 'torpedoes'));
  }, 60000);
});

describe('depth charges', () => {
  const shot = { from: N.SUBMARINE_HUNTER, at: S.SUBMARINE, kind: 'charges', range: 900, shots: 4, speed: 0.15, seconds: 120 } as const;
  const dive = (depth: number) => (t: Ship): void => { t.depthOrder = depth; t.position = { ...t.position, y: t.centreOfGravity.y - depth }; };
  it('hurt submarines close by, above the boundary more than below it', () => {
    const shallow = hits({ ...shot, defence: dive(40) }, 10);
    const deep = hits({ ...shot, defence: dive(100) }, 10);
    const turning = hits({ ...shot, speed: 0.9, range: 2200, defence: (t) => { dive(40)(t); t.rudderOrder = 1; } }, 10);
    expect(shallow).toBeGreaterThan(2.5);
    expect(deep).toBeLessThan(shallow * 0.7);
    expect(turning).toBeLessThan(shallow * 0.7);
  }, 60000);
  it('are no use against ships', () => {
    const world = new World(1, 0);
    const [a, b] = [world.addShip(N.SUBMARINE_HUNTER, 0, 0, 0), world.addShip(S.FRIGATE, 0, -900, 0)];
    expect(world.ordnance.problem(a, 'charges', b)).toBe('Only for submarines');
  });
});

describe('guns', () => {
  /** Shells that hit in a minute of fire at one range, and the state the target is left in. */
  const shoot = (from: ShipSpec, at: ShipSpec, range: number, speed = 0.3, seconds = 60): { hits: number; wreck: number; fired: number } => {
    const world = new World(3, 0);
    const a = world.addShip(from, 0, 0, Math.PI / 2);
    const t = world.addShip(at, 0, -range, Math.PI / 2);
    world.focusId = 0;
    t.throttle = t.throttleOrder = speed;
    t.velocity = { x: speed * t.spec.maxSpeed, y: 0, z: 0 };
    world.setAim(a.id, { kind: 'ship', shipId: t.id });
    world.setTrigger(a.id, true);
    let fired = 0;
    run(world, seconds, () => { fired += world.drainEvents().filter((e) => e.type === 'fired').length; return false; });
    return { hits: t.hitsTaken, wreck: t.damage.wreck.reduce((x, y) => x + y, 0), fired };
  };
  it('autocannons riddle boats close by and do nothing from a distance or to a large ship', () => {
    const near = shoot(N.GUNBOAT, S.MISSILE_BOAT, 1200);
    const patrol = shoot(S.PATROL_SHIP, S.MISSILE_BOAT, 1200);
    const large = shoot(N.GUNBOAT, S.BATTLESHIP, 1200);
    expect(near.wreck).toBeGreaterThan(patrol.wreck);
    expect(large.wreck).toBeLessThan(near.wreck * 0.6);
    expect(shoot(N.GUNBOAT, S.MISSILE_BOAT, 3200).fired).toBe(0);
  });
  it('rockets come down over a wide area, and miss fast ships', () => {
    const slow = shoot(N.ROCKET_SHIP, S.TANKER, 4000, 0.3, 120);
    const fast = shoot(N.ROCKET_SHIP, S.MISSILE_BOAT, 4000, 1, 120);
    expect(slow.hits).toBeGreaterThan(3);
    expect(fast.hits).toBeLessThan(slow.hits * 0.4);
  });
  it('a railgun goes through armour from far off, and is silent without its engine', () => {
    const rail = shoot({ ...N.RAILGUN_CRUISER, guns: N.RAILGUN_CRUISER.guns!.slice(0, 1) }, S.BATTLESHIP, 12_000, 0.3, 90);
    const gun = shoot(S.WARSHIP, S.BATTLESHIP, 4000, 0.3, 90);
    expect(rail.hits).toBeGreaterThanOrEqual(3);
    expect(rail.wreck / rail.hits).toBeGreaterThan(3 * (gun.wreck / gun.hits));
    const world = new World(1, 0);
    const a = world.addShip(N.RAILGUN_CRUISER, 0, 0, 0);
    const t = world.addShip(S.BATTLESHIP, 0, -9000, 0);
    world.setAim(a.id, { kind: 'ship', shipId: t.id });
    a.damage.systems.find((s) => s.id === 'engine')!.health = 0;
    run(world, 1);
    expect(world.weapons(a.id)!.guns[0]!.status).toBe('damaged');
  });
});

/** An empty stretch of sea in a game with companies, a navy and the player. */
function open(): { world: World; x: number; z: number } {
  const world = createTradingGame(5);
  for (const [x, z] of [[9500, -9500], [9500, 9500], [-9500, 9500]] as const) {
    if (world.land!.shoreDistance(x, z) > 1500 && world.land!.ports.every((p) => Math.hypot(p.centre.x - x, p.centre.z - z) > 4000)) return { world, x, z };
  }
  throw new Error('No open sea');
}
/** Somebody else's ship, which sails where it is put. */
function stranger(world: World, spec: ShipSpec, x: number, z: number, heading: number, speed = 6): Ship {
  const ship = world.addShip(spec, x, z, heading);
  ship.foreign = { company: 'Free Traders', role: 'merchant', cargo: [{ good: 0, tonnes: 900 }] as never, bound: null, nextAt: 1e9, courage: 0.5, fear: 0, threats: 0, surrendered: false, robbed: false, prey: null, retiring: false };
  ship.duty = null;
  ship.velocity = { x: Math.sin(heading) * speed, y: 0, z: -Math.cos(heading) * speed };
  ship.throttle = ship.throttleOrder = speed / spec.maxSpeed;
  return ship;
}

describe('mines', () => {
  it('sink what runs onto them, leave the ships of the player alone, and are a crime', () => {
    const { world, x, z } = open();
    const layer = world.addShip(N.MINELAYER, x, z, 0);
    expect(world.mines.lay(layer.id).ok).toBe(true);
    expect(world.mines.lay(layer.id).ok).toBe(false); // too close to the last
    const mine = world.mines.list.find((m) => m.ownerId === layer.id)!;
    Object.assign(mine, { x, z: z - 400, armedAt: 0 });
    const own = world.addShip(S.WARSHIP, x, z - 800, Math.PI);
    own.velocity = { x: 0, y: 0, z: 10 };
    own.throttle = own.throttleOrder = 0.6;
    run(world, 60);
    expect(own.hitsTaken).toBe(0);
    expect(world.mines.list).toContain(mine);
    const victim = stranger(world, S.COASTER, x, z - 500, Math.PI); // near, since a merchant soon bears away from a warship
    const before = world.piracy!.wanted;
    run(world, 120, () => victim.hitsTaken > 0);
    expect(victim.hitsTaken).toBe(1);
    expect(world.piracy!.wanted).toBeGreaterThan(before);
  });
  it('cannot be laid at a harbour, and a minehunter lifts them', () => {
    const { world, x, z } = open();
    const port = world.land!.ports[0]!;
    const layer = world.addShip(N.MINELAYER, port.centre.x, port.centre.z, 0);
    expect(world.mines.problem(layer)).toBe('Too near a harbour');
    world.mines.list = [1, 2, 3].map((i) => ({ id: 9000 + i, ownerId: i === 3 ? null : layer.id, x: x + i * 100, z, armedAt: 0, passed: [], known: false, lifted: 0 }));
    const hunter = world.addShip(N.MINEHUNTER, x, z + 200, 0);
    const money = world.trade!.money;
    run(world, 60, () => { hunter.velocity = { x: 0, y: 0, z: 0 }; return !world.mines.list.length; });
    expect(world.mines.list).toHaveLength(0);
    expect(world.trade!.money).toBeGreaterThan(money + 20_000);
  });
  it('nobody but the player ever lays any, and the navy clears them only with a minehunter it has bought', () => {
    const world = createTradingGame(5);
    world.mines.list = [{ id: 9001, ownerId: 0, x: 1180, z: 3070, armedAt: 0, passed: [], known: true, lifted: 0 }];
    const navy = (): Ship[] => world.ships.filter((s) => s.foreign?.role === 'navy');
    run(world, 30);
    expect(navy()).toHaveLength(0);
    world.navy!.hulls.push({ ...structuredClone(world.navy!.hulls[0]!), classId: 'minehunter', stores: S.load(N.MINEHUNTER.stores!), shells: 50, readyAt: 0, repairs: 0 });
    run(world, 30);
    expect(navy().map((s) => s.spec.name)).toEqual(['Minehunter']);
    run(world, 900, () => !world.mines.list.length);
    expect(world.mines.list).toHaveLength(0);
    expect(world.piracy!.wanted).toBe(0);
  }, 60000);
});

describe('aircraft', () => {
  it('a boarding party flies to a ship that has surrendered', () => {
    const { world, x, z } = open();
    const ship = world.addShip(N.SUBMARINE_HUNTER, x, z, 0);
    const prey = stranger(world, S.COASTER, x, z - 3000, 0, 0);
    expect(world.air.board(ship.id, prey.id).ok).toBe(false);
    prey.foreign!.surrendered = true;
    expect(world.air.board(ship.id, prey.id).ok).toBe(true);
    expect(run(world, 150, () => { prey.velocity = { x: 0, y: 0, z: 0 }; return world.air.over(ship.id, prey.id); })).toBe(true);
    const money = world.trade!.money;
    expect(world.piracy!.takeMoney(ship.id, prey.id).ok).toBe(true);
    expect(world.trade!.money).toBeGreaterThan(money);
  });
  it('jets strike far away and come home', () => {
    const world = new World(4, 0);
    const ship = world.addShip(N.AIRCRAFT_CARRIER, 0, 0, 0);
    const target = world.addShip(bare(S.CRUISER), 0, -15_000, 0);
    world.focusId = 0;
    target.stores!.interceptors = target.stores!.chaff = 0;
    for (let i = 0; i < 2; i++) expect(world.ordnance.launch(ship.id, 'missiles', target.id).ok).toBe(true);
    expect(world.air.ready(ship)).toBe(4);
    run(world, 400, () => !world.air.aloft.length && !world.ordnance.items.length);
    expect(target.hitsTaken).toBe(2);
    expect(world.air.aloft).toHaveLength(0);
    expect(ship.stores!.missiles).toBe(22);
  });
  it('a scout drone shows what is beyond the horizon and flies home', () => {
    const { world, x, z } = open();
    const ship = world.addShip(N.ARSENAL_SHIP, x, z, 0);
    const spot = { x: x + 4000, z };
    const other = stranger(world, S.COASTER, spot.x + 5000, z, 0, 0);
    expect(world.ordnance.sees(other)).toBe(false);
    expect(world.ordnance.scout(ship.id, spot).ok).toBe(true);
    expect(run(world, 200, () => { ship.velocity = other.velocity = { x: 0, y: 0, z: 0 }; return world.ordnance.sees(other); })).toBe(true);
    expect(run(world, 800, () => { ship.velocity = { x: 0, y: 0, z: 0 }; return !world.ordnance.items.length; })).toBe(true);
    expect(ship.stores!.drones).toBe(6);
  }, 60000);
});

it('everything new is kept in saved games, and older games still load', () => {
  const { world, x, z } = open();
  const ship = world.addShip(N.STEALTH_CORVETTE, x, z, 0);
  const arsenal = world.addShip(N.ARSENAL_SHIP, x + 400, z, 0);
  const layer = world.addShip(N.MINELAYER, x - 400, z, 0);
  world.ordnance.setJamming(ship.id, true);
  world.ordnance.smoke(ship.id);
  world.ordnance.scout(arsenal.id, null);
  world.mines.lay(layer.id);
  run(world, 20);
  const copy = loadGame(saveGame(world));
  expect(saveGame(copy)).toBe(saveGame(world));
  run(world, 20); run(copy, 20);
  expect(saveGame(copy)).toBe(saveGame(world));
  const old = JSON.parse(saveGame(createTradingGame(3)));
  old.version = 12;
  delete old.mines;
  const fewer = (s: Record<string, number> | null): void => { if (s) for (const k of ['supersonic', 'cruise', 'drones', 'heavy', 'hardkill', 'charges', 'mines', 'smoke']) delete s[k]; };
  for (const s of old.ships) fewer(s.stores);
  for (const h of old.navy.hulls) fewer(h.stores);
  const again = loadGame(JSON.stringify(old));
  for (const s of again.ships) if (s.stores) expect(Object.values(s.stores).every(Number.isFinite)).toBe(true);
  for (const h of again.navy!.hulls) if (h.stores) expect(h.stores.mines).toBe(0);
  run(again, 10);
});

describe('counters', () => {
  it('a jammer hides a ship only towards the nearest warship, and not from close by', () => {
    const world = new World(1, 0);
    const ship = world.addShip(N.STEALTH_CORVETTE, 0, 0, 0);
    const [ahead, aside] = [world.addShip(S.FRIGATE, 0, -6000, 0), world.addShip(S.FRIGATE, 8000, 0, 0)];
    for (const s of [ahead, aside]) s.foreign = { role: 'navy', prey: null } as never;
    const was = [ahead, aside].map((s) => radarReach(world, s, ship));
    world.ordnance.setJamming(ship.id, true);
    const now = [ahead, aside].map((s) => radarReach(world, s, ship));
    expect(now[0]).toBeLessThan(0.7 * was[0]!);
    expect(now[0]).toBeGreaterThan(1000);
    expect(now[1]).toBe(was[1]);
    expect(was[0]).toBeLessThan(0.75 * radarReach(world, ahead, world.addShip(S.CORVETTE, 0, 300, 0)));
  });
  it('warships that are after the player shoot down a boarding helicopter, and others do not', () => {
    const lost = (angry: boolean): boolean => {
      const { world, x, z } = open();
      const ship = world.addShip(N.SUBMARINE_HUNTER, x, z, 0);
      const prey = stranger(world, S.COASTER, x, z - 4500, 0, 0);
      const guard = stranger(world, S.FRIGATE, x + 500, z - 4500, 0, 0);
      prey.foreign!.surrendered = true;
      guard.foreign!.role = 'escort';
      world.air.board(ship.id, prey.id);
      return run(world, 170, () => {
        for (const s of [prey, guard]) s.velocity = { x: 0, y: 0, z: 0 };
        guard.foreign!.prey = angry ? ship.id : null;
        return world.air.ready(ship) === 0 && !world.air.aloft.length;
      });
    };
    expect(lost(true)).toBe(true);
    expect(lost(false)).toBe(false);
  }, 60000);
  it('slow ships mostly hear a mine in time, fast ones never', () => {
    const struck = (speed: number): number => {
      let n = 0;
      for (let i = 0; i < 8; i++) {
        const { world, x, z } = open();
        for (let k = 0; k < i; k++) world.rng.next();
        world.mines.list = [{ id: 9001, ownerId: 0, x, z, armedAt: 0, passed: [], known: false, lifted: 0 }];
        const s = stranger(world, S.COASTER, x, z + 380, 0, speed);
        run(world, 420 / speed, () => { s.velocity = { x: 0, y: 0, z: -speed }; return s.hitsTaken > 0; });
        n += s.hitsTaken;
      }
      return n;
    };
    expect(struck(6)).toBe(8);
    expect(struck(4)).toBeLessThan(4);
  }, 60000);
});
