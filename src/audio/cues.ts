import type { Ship } from '../sim/ship';
import { SAILING_FREIGHTER } from '../sim/newMerchants';
import { armed, type ShipSpec } from '../sim/shipSpec';
import type { Vec3 } from '../sim/math';
import type { MunitionKind } from '../sim/ordnance';
import type { SimEvent, World } from '../sim/world';
import type { SoundName } from './recipes';

/** What the player can set the volume of, and warnings, which are always heard. */
export type Bus = 'combat' | 'ship' | 'surroundings' | 'buttons' | 'warning';

export interface Cue {
  sound: SoundName;
  bus: Bus;
  /** Where it comes from, or null for one without a place. */
  at: Vec3 | null;
  loud: number;
  /** Metres at which it is half as loud. */
  reach: number;
  rate?: number;
  /** What is left of it far away, if that is another sound. */
  far?: SoundName;
  /** Loud enough to come back from islands. */
  echo?: boolean;
  /** Made under water, where it carries far and fast. */
  wet?: boolean;
  /** Dulls the other sounds for a moment when close: 0 to 1. */
  stun?: number;
}
/** A sound that goes on for as long as it is asked for. */
export interface Hum extends Omit<Cue, 'far' | 'echo' | 'stun'> {
  /** The same one from frame to frame. */
  key: string;
  /** How what makes it moves, which changes its pitch. */
  velocity?: Vec3;
}

/** What is heard, and from where. */
export interface Scene {
  world: World;
  ship: Ship;
  /** Place of the camera and its right-hand side. */
  eye: Vec3;
  right: { x: number; z: number };
  /** How many times faster than life. */
  warp: number;
  /** Nothing moves, or a panel covers everything. */
  quiet: boolean;
  night: boolean;
}

/** How loud each warning has to be to come through without hurting. */
const ALARMS: Partial<Record<SoundName, number>> = { alarmMissile: 0.2, alarmTorpedo: 0.2, alarmWater: 0.2, alarmFire: 0.42, alarmGeneral: 0.42 };
const own = (s: Scene, id: number): boolean => s.ship.id === id;
const gunOf = (calibre: number): { sound: SoundName; loud: number; reach: number; far: SoundName } =>
  calibre > 300 ? { sound: 'gun406', loud: 1, reach: 1500, far: 'farBig' }
    : calibre === 210 ? { sound: 'railgun', loud: 0.95, reach: 1100, far: 'farBig' }
      : calibre === 160 ? { sound: 'rockets', loud: 0.75, reach: 700, far: 'farSmall' }
        : calibre > 100 ? { sound: 'gun127', loud: 0.8, reach: 900, far: 'farSmall' }
          : calibre > 50 ? { sound: 'gun76', loud: 0.65, reach: 700, far: 'farSmall' }
            : { sound: 'gun35', loud: 0.42, reach: 420, far: 'farSmall' };
const LAUNCHES: Record<MunitionKind, [SoundName, loud: number, reach: number]> = {
  missile: ['launch', 0.75, 700], supersonic: ['launchFast', 0.9, 900], cruise: ['launch', 0.65, 600], interceptor: ['launchFast', 0.7, 600],
  drone: ['catapult', 0.5, 250], scout: ['catapult', 0.5, 250], torpedo: ['launchTube', 0.6, 300], heavy: ['launchTube', 0.7, 320],
  hardkill: ['launchTube', 0.45, 260], charge: ['thump', 0.6, 350], mine: ['splashSmall', 0.5, 200],
};
const UNDER: ReadonlySet<MunitionKind> = new Set(['torpedo', 'heavy', 'charge', 'mine', 'hardkill']);

/** Something that has just happened in the game, as it sounds. */
export function cuesFor(event: SimEvent, scene: Scene): Cue[] {
  const mine = 'shipId' in event && own(scene, event.shipId);
  const fleet = 'shipId' in event && scene.world.ships.some((s) => s.id === event.shipId && !s.foreign);
  const warn = (sound: SoundName): Cue[] => [{ sound, bus: 'warning', at: null, loud: ALARMS[sound] ?? 0.4, reach: 1 }];
  switch (event.type) {
    case 'fired': return [{ ...gunOf(event.calibre), bus: 'combat', at: event.position, echo: event.calibre > 50 }];
    case 'launched': { const [sound, loud, reach] = LAUNCHES[event.kind]; return [{ sound, loud, reach, bus: 'combat', at: event.position, echo: loud > 0.7 }]; }
    case 'hit': {
      if (mine) return [{ sound: 'hitOwn', bus: 'combat', at: event.position, loud: 0.95, reach: 400, stun: event.calibre > 200 ? 0.8 : event.calibre < 50 ? 0 : 0.35 }];
      return [{ sound: 'hitSteel', bus: 'combat', at: event.position, loud: event.calibre > 200 ? 0.9 : event.calibre < 50 ? 0.3 : 0.6, reach: 700, far: 'farSmall', rate: event.calibre > 200 ? 0.8 : 1 }];
    }
    case 'explosion': {
      const wet = UNDER.has(event.kind);
      const light = event.kind === 'drone' || event.kind === 'charge' ? 0.75 : 1;
      const cue: Cue = { sound: wet ? 'explosionUnder' : 'explosion', bus: 'combat', at: event.position, loud: light, reach: 1300, far: 'farBig', echo: true, wet, stun: light };
      return mine ? [cue, { sound: 'hitOwn', bus: 'combat', at: event.position, loud: 0.8, reach: 400, rate: 0.8 }] : [cue];
    }
    case 'splash': {
      const calibre = event.calibre ?? 100;
      return [{ sound: calibre > 200 ? 'splashBig' : calibre < 60 ? 'splashSmall' : 'splash', bus: 'combat', at: event.position, loud: calibre > 200 ? 0.75 : calibre < 60 ? 0.2 : 0.45, reach: 300 }];
    }
    case 'landfall': return [{ sound: 'hitLand', bus: 'combat', at: event.position, loud: 0.7, reach: 700, far: 'farSmall' }];
    case 'burst': return [{ sound: 'airburst', bus: 'combat', at: event.position, loud: 0.6, reach: 700, far: 'farSmall' }];
    case 'depthcharge': return [{ sound: 'explosionUnder', bus: 'combat', at: event.position, loud: 0.85, reach: 900, far: 'farBig', wet: true, stun: 0.5 }];
    case 'decoy': return [{ sound: event.kind === 'chaff' ? 'pop' : event.kind === 'noise' ? 'bubbles' : 'hiss', bus: 'combat', at: event.position, loud: 0.5, reach: 300, wet: event.kind === 'noise' }];
    case 'collision': return own(scene, event.otherId) || mine ? [{ sound: 'crunch', bus: 'combat', at: null, loud: 0.8, reach: 1 }] : [];
    case 'aground': return mine ? [{ sound: 'grind', bus: 'combat', at: null, loud: 0.8, reach: 1 }, ...warn('alarmGeneral')] : [];
    case 'incoming': return fleet ? warn(event.kind === 'torpedo' || event.kind === 'heavy' || event.kind === 'charge' ? 'alarmTorpedo' : 'alarmMissile') : [];
    case 'news': return event.urgent ? warn('alarmGeneral') : [];
    case 'lost': {
      const at = scene.world.ships.find((s) => s.id === event.shipId)?.position;
      return at ? [{ sound: 'breakup', bus: 'combat', at, loud: 0.95, reach: 700, wet: true }] : [];
    }
    case 'sunk': return mine ? [{ sound: 'bubbles', bus: 'combat', at: null, loud: 0.6, reach: 1, rate: 0.6 }] : [];
    case 'sold': return [{ sound: 'coins', bus: 'buttons', at: null, loud: 0.4, reach: 1 }];
    case 'delivered': return [{ sound: 'done', bus: 'buttons', at: null, loud: 0.45, reach: 1 }];
    // Kept going for as long as they last, by `hums`.
    case 'beam': case 'tracer': return [];
    case 'docked': case 'advance': case 'alongside': case 'removed': return [];
  }
}

/** Which engine a ship has, by size and kind. */
export function engineOf(spec: ShipSpec): SoundName {
  if (spec.submarine) return 'engineElectric';
  if (spec === SAILING_FREIGHTER) return 'sails';
  if (spec.length < 75) return 'engineSmall';
  return armed(spec) || spec.maxSpeed > 15 ? 'engineTurbine' : 'engineLarge';
}
/** Large ships run slowly and deep. */
const pitchOf = (spec: ShipSpec): number => Math.min(1.35, Math.max(0.62, (130 / spec.length) ** 0.35));
const pace = (ship: Ship): number => Math.min(1.2, Math.abs(ship.speed) / ship.spec.maxSpeed);
const LULL = { fine: 0, cloudy: 0.25, fog: 0, rain: 0.5, storm: 1 } as const;
const FLIGHTS: Partial<Record<MunitionKind, [SoundName, loud: number, reach: number, rate: number]>> = {
  missile: ['rocketFlight', 0.85, 320, 1], supersonic: ['rocketFlight', 1, 480, 0.8], cruise: ['jetFlight', 0.6, 300, 1], interceptor: ['rocketFlight', 0.5, 260, 1.3],
  drone: ['droneFlight', 0.5, 220, 1], scout: ['droneFlight', 0.4, 180, 1.15], torpedo: ['torpedoRun', 0.55, 450, 1], heavy: ['torpedoRun', 0.65, 550, 0.8], hardkill: ['torpedoRun', 0.45, 350, 1.25],
};

/** Everything that goes on sounding at this moment. `firing` are close-in guns and lasers at work. */
export function humsFor(scene: Scene, firing: readonly { key: string; at: Vec3; laser: boolean }[]): Hum[] {
  const { world, ship, quiet } = scene;
  if (quiet) return [];
  const hums: Hum[] = [];
  const add = (key: string, sound: SoundName, bus: Bus, at: Vec3 | null, loud: number, reach = 200, more: Partial<Hum> = {}): void => { if (loud > 0.004) hums.push({ key, sound, bus, at, loud, reach, ...more }); };
  const { damage } = ship;

  // ---- The ship being steered ----
  const engine = (s: Ship): number => (s.lost ? 0 : s.dockedAt !== null && !s.pilot ? 0.1 : 0.25 + 0.75 * Math.abs(s.throttle));
  const power = engine(ship) * (damage.output('engine') > 0 ? 1 : 0.15);
  const sound = engineOf(ship.model);
  add('engine', sound, 'ship', ship.position, (sound === 'engineElectric' ? 0.14 : 0.3) * power, 160, { rate: pitchOf(ship.spec) * (sound === 'sails' ? 1 : 0.72 + 0.5 * power) });
  add('bow', 'bowWave', 'ship', ship.position, ship.lost ? 0 : 0.3 * pace(ship) ** 1.4, 160, { rate: 0.8 + 0.3 * pace(ship), wet: ship.submerged });
  const fire = damage.fire.reduce((a, b) => a + b, 0);
  add('fire', 'fire', 'ship', ship.position, ship.lost ? 0 : 0.5 * Math.min(1, fire * 1.5), 200);
  const open = damage.holes.length > 0 && !ship.lost;
  const water = damage.water.reduce((a, b) => a + b, 0);
  add('flood', 'flood', 'ship', ship.position, open && water > 0 ? 0.35 : 0, 150);
  add('pumps', 'pumps', 'ship', ship.position, water > 1 && !ship.lost ? 0.16 * damage.output('pumps') : 0, 130);
  const arm = world.weapons(ship.id);
  const turning = arm?.guns.filter((g) => g.status === 'turning').sort((a, b) => b.spec.calibre - a.spec.calibre)[0];
  add('turret', 'turret', 'ship', ship.position, turning && scene.warp === 1 ? 0.14 + 0.1 * Math.min(1, turning.spec.calibre / 400) : 0, 150, { rate: turning && turning.spec.calibre > 200 ? 0.7 : 1.1 });

  // ---- Others ----
  const away = (p: Vec3): number => Math.hypot(p.x - ship.position.x, p.z - ship.position.z);
  for (const s of world.ships.filter((o) => o !== ship && !o.lost && !o.submerged && away(o.position) < 900).sort((a, b) => away(a.position) - away(b.position)).slice(0, 2)) {
    add(`engine${s.id}`, engineOf(s.model), 'surroundings', s.position, 0.3 * engine(s), 130, { rate: pitchOf(s.spec) * (0.72 + 0.5 * engine(s)) });
  }
  for (const h of world.air.aloft) {
    const jet = world.ships.find((s) => s.id === h.homeId)?.spec.jets;
    add(`rotor${h.id}`, jet ? 'jetFlight' : 'rotor', 'combat', h.position, 0.6, jet ? 450 : 260);
  }
  for (const m of world.ordnance.items) {
    const flight = FLIGHTS[m.kind];
    // Nobody hears a weapon that the lookouts do not know of yet.
    if (!flight || (m.foreign && !m.noticed && m.kind !== 'interceptor' && m.kind !== 'hardkill')) continue;
    const [name, loud, reach, rate] = flight;
    const wet = UNDER.has(m.kind);
    // Torpedoes are heard through sonar or the hull, not in the air.
    add(`flight${m.id}`, name, 'combat', m.position, wet && !ship.submerged ? loud * (ship.spec.sonar ? 0.6 : 0.3) : loud, reach, { rate, wet, velocity: m.velocity });
  }
  for (const f of firing) add(f.key, f.laser ? 'laser' : 'roar', 'combat', f.at, f.laser ? 0.25 : 0.45, f.laser ? 200 : 600);

  // ---- Sea and sky ----
  const gale = LULL[world.weather?.kind ?? 'fine'];
  add('sea', 'sea', 'surroundings', null, 0.13 + 0.1 * world.seaState);
  add('wind', 'wind', 'surroundings', null, 0.03 + 0.06 * world.seaState + 0.16 * gale, 1, { rate: 0.85 + 0.35 * gale });
  add('rain', 'rain', 'surroundings', null, { fine: 0, cloudy: 0, fog: 0, rain: 0.13, storm: 0.22 }[world.weather?.kind ?? 'fine']);
  const port = nearestPort(scene);
  if (port && port.away < 2500) add('harbour', 'harbour', 'surroundings', port.at, 0.45, 450);
  return hums;
}

export function nearestPort({ world, ship }: Scene): { at: Vec3; away: number } | null {
  let best: { at: Vec3; away: number } | null = null;
  for (const p of world.land?.ports ?? []) {
    const away = Math.hypot(p.centre.x - ship.position.x, p.centre.z - ship.position.z);
    if (!best || away < best.away) best = { at: { x: p.centre.x, y: 5, z: p.centre.z }, away };
  }
  return best;
}

/** Hears what changes from one frame to the next: reloading, a horn, groaning steel, gulls, thunder and warnings that go on. */
export class Watch {
  private ship: Ship | null = null;
  private docked: number | null = null;
  private loading: boolean[] = [];
  private burning = false;
  private flooding = false;
  private readonly due = new Map<string, number>();
  private firing = new Map<string, { at: Vec3; laser: boolean; until: number }>();
  private passed = new Set<number>();

  constructor(private readonly random: () => number = Math.random) {}

  /** True about every so many seconds, at random moments. */
  private now(what: string, clock: number, least: number, most: number): boolean {
    const due = this.due.get(what);
    if (due !== undefined && clock < due) return false;
    this.due.set(what, clock + least + (most - least) * this.random());
    return due !== undefined;
  }

  /** Close-in guns and lasers report each burst; together they make one long sound. */
  heard(event: SimEvent, clock: number): void {
    if (event.type !== 'tracer' && event.type !== 'beam') return;
    const laser = event.type === 'beam';
    const { x, z } = event.position;
    const key = `${event.type}${Math.round(x / 150)},${Math.round(z / 150)}`;
    // A ship on the move does not begin another one in the next square.
    const near = [...this.firing].find(([, f]) => f.laser === laser && Math.hypot(f.at.x - x, f.at.z - z) < 150)?.[0] ?? key;
    this.firing.set(near, { at: event.position, laser, until: clock + 0.3 });
  }
  bursts(clock: number): { key: string; at: Vec3; laser: boolean }[] {
    for (const [key, f] of this.firing) if (f.until < clock) this.firing.delete(key);
    return [...this.firing].map(([key, f]) => ({ key, at: f.at, laser: f.laser }));
  }

  /** `clock` is real time in seconds. */
  look(scene: Scene, clock: number): Cue[] {
    const { world, ship } = scene;
    const cues: Cue[] = [];
    const add = (sound: SoundName, bus: Bus, at: Vec3 | null, loud: number, reach = 300, more: Partial<Cue> = {}): void => { cues.push({ sound, bus, at, loud, reach, ...more }); };
    const same = this.ship === ship;
    const { damage } = ship;
    const guns = world.weapons(ship.id)?.guns ?? [];
    const fire = !ship.lost && damage.fire.some((f) => f > 0.05);
    const flood = !ship.lost && damage.holes.length > 0;
    if (same && !scene.quiet) {
      // Large guns take time to load, and the last clank says that they are ready.
      guns.forEach((g, i) => { if (this.loading[i] && g.cooldown === 0 && g.spec.calibre > 50 && scene.warp === 1) add('reload', 'ship', ship.position, 0.3, 120, { rate: g.spec.calibre > 200 ? 0.75 : 1.1 }); });
      if (fire && !this.burning) add('alarmFire', 'warning', null, ALARMS.alarmFire!);
      if (flood && !this.flooding) add('alarmWater', 'warning', null, ALARMS.alarmWater!);
      // One blast on leaving port. Large ships have deep voices.
      if (this.docked !== null && ship.dockedAt === null && !ship.spec.submarine) add('horn', 'ship', ship.position, 0.5, 700, { rate: Math.min(1.7, Math.max(0.7, (120 / ship.spec.length) ** 0.45)), echo: true });
      const threats = world.ordnance.threats(ship);
      if (threats.length && this.now('threat', clock, 3.5, 3.5)) add(threats.some((m) => !UNDER.has(m.kind)) ? 'alarmMissile' : 'alarmTorpedo', 'warning', null, 0.12);
      if (!threats.length) this.due.delete('threat');
      const weight = damage.water.reduce((a, b) => a + b, 0) / damage.capacity.reduce((a, b) => a + 2 * b, 0);
      if (!ship.lost && (weight > 0.12 || Math.abs(ship.roll) > 0.3) && this.now('groan', clock, 5, 14)) add('groan', 'ship', ship.position, 0.25 + Math.min(0.4, weight), 200);
      if (ship.pinging && !ship.lost && this.now('ping', clock, 3.5, 3.5)) add('ping', 'ship', ship.position, 0.28, 300, { wet: true });
      const port = nearestPort(scene);
      if (port && port.away < 2200 && !scene.night && world.weather?.kind !== 'storm' && this.now('gull', clock, 4, 16)) {
        add('gull', 'surroundings', { x: ship.position.x + 500 * (this.random() - 0.5), y: 40, z: ship.position.z + 500 * (this.random() - 0.5) }, 0.22, 200);
      }
      if (world.weather?.kind === 'storm' && this.now('thunder', clock, 9, 32)) {
        const a = 2 * Math.PI * this.random();
        const r = 500 + 5000 * this.random();
        add('thunder', 'surroundings', { x: ship.position.x + r * Math.cos(a), y: 800, z: ship.position.z + r * Math.sin(a) }, 0.85, 2200);
      }
      // Shells that pass close overhead.
      for (const s of world.shells) {
        if (s.ownerId === ship.id || s.calibre < 50 || this.passed.has(s.id)) continue;
        if (Math.hypot(s.position.x - ship.position.x, s.position.y - ship.position.y, s.position.z - ship.position.z) > 220) continue;
        this.passed.add(s.id);
        add('passing', 'combat', s.position, 0.5, 200, { rate: s.calibre > 200 ? 0.7 : 1 });
      }
      if (this.passed.size > 200) this.passed.clear();
    }
    this.ship = ship;
    this.docked = ship.dockedAt;
    this.loading = guns.map((g) => g.cooldown > 0);
    this.burning = fire;
    this.flooding = flood;
    return cues;
  }
}
