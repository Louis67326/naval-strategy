import { describe, expect, it } from 'vitest';
import { Watch, cuesFor, engineOf, humsFor, type Cue, type Scene } from '../src/audio/cues';
import { MOST_HUMS, MOST_VOICES, Voices, carry, earsOf, echoOf, passingPitch } from '../src/audio/mixer';
import { SOUNDS, record, versionsOf, type SoundName } from '../src/audio/recipes';
import { RATE } from '../src/audio/tape';
import { SHIP_CLASSES, shipClass } from '../src/sim/catalog';
import { vec } from '../src/sim/math';
import type { MunitionKind } from '../src/sim/ordnance';
import { createTradingGame, createMilestoneOne, type SimEvent, type World } from '../src/sim/world';

/** Share of a sound's strength that lies in its deep notes, below some 250 hertz. */
function depth(data: Float32Array): number {
  const k = 1 - Math.exp((-2 * Math.PI * 250) / RATE);
  let [a, b, deep, all] = [0, 0, 0, 0];
  for (const v of data) { a += (v - a) * k; b += (a - b) * k; deep += b * b; all += v * v; }
  return deep / all;
}
const strength = (data: Float32Array, from: number, seconds: number): number => {
  let sum = 0;
  const [a, b] = [Math.floor(from * RATE), Math.min(data.length, Math.floor((from + seconds) * RATE))];
  for (let i = a; i < b; i++) sum += data[i]! ** 2;
  return Math.sqrt(sum / Math.max(1, b - a));
};
const sceneOf = (world: World, more: Partial<Scene> = {}): Scene => {
  const ship = world.mine[0] ?? world.ships[0]!;
  return { world, ship, eye: vec(ship.position.x, 60, ship.position.z + 200), right: { x: 1, z: 0 }, warp: 1, quiet: false, night: false, ...more };
};
const LOOPS = new Set<SoundName>(['roar', 'laser', 'rocketFlight', 'jetFlight', 'droneFlight', 'torpedoRun', 'rotor', 'fire', 'flood', 'pumps', 'engineSmall', 'engineLarge', 'engineTurbine', 'engineElectric', 'sails', 'bowWave', 'turret', 'sea', 'wind', 'rain', 'harbour']);

describe('the sounds themselves', () => {
  it('are clean, at full strength, and end without a click', () => {
    let samples = 0;
    for (const name of SOUNDS) for (let v = 0; v < versionsOf(name); v++) {
      const data = record(name, v);
      samples += data.length;
      const top = data.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
      expect(Number.isFinite(top), name).toBe(true);
      expect(top, name).toBeGreaterThan(0.6);
      expect(top, name).toBeLessThanOrEqual(1);
      // A loop is as loud where it starts again as elsewhere; anything else has died away.
      if (LOOPS.has(name)) expect(strength(data, 0, 0.1) / strength(data, data.length / RATE - 0.1, 0.1), name).toBeLessThan(4);
      else expect(Math.abs(data.at(-1)!), name).toBeLessThan(0.01);
    }
    expect(samples * 4).toBeLessThan(32e6); // bytes of memory
  });
  it('the heavier the gun, the longer and deeper it sounds', () => {
    const guns = (['gun35', 'gun76', 'gun127', 'gun406'] as const).map((g) => record(g));
    for (let i = 1; i < guns.length; i++) {
      expect(guns[i]!.length).toBeGreaterThan(guns[i - 1]!.length);
      expect(strength(guns[i]!, 0.5, 0.3)).toBeGreaterThan(strength(guns[i - 1]!, 0.5, 0.3));
      expect(depth(guns[i]!)).toBeGreaterThan(depth(guns[i - 1]!));
    }
  });
  it('every version is the same each time, and different from the others', () => {
    expect(record('gun127', 1)).toEqual(record('gun127', 1));
    expect(record('gun127', 1)).not.toEqual(record('gun127', 2));
  });
});

describe('what is heard', () => {
  const world = createMilestoneOne(1).world;
  const scene = sceneOf(world);
  const foe = world.ships.find((s) => s !== scene.ship)!;
  const at = vec(scene.ship.position.x + 600, 10, scene.ship.position.z);
  const one = (e: SimEvent): SoundName => { const cues = cuesFor(e, scene); expect(cues.length, e.type).toBeGreaterThan(0); return cues[0]!.sound; };

  it('each gun in the game has its own voice', () => {
    const calibres = [...new Set(SHIP_CLASSES.flatMap((c) => (c.spec.guns ?? []).map((g) => g.calibre)))];
    expect(calibres.length).toBeGreaterThanOrEqual(6);
    const voices = calibres.map((calibre) => one({ type: 'fired', shipId: foe.id, position: at, direction: vec(1, 0, 0), calibre }));
    expect(new Set(voices).size).toBe(calibres.length);
  });
  it('every weapon is heard when launched and when it strikes', () => {
    const kinds: MunitionKind[] = ['missile', 'supersonic', 'cruise', 'drone', 'interceptor', 'torpedo', 'heavy', 'hardkill', 'charge', 'scout', 'mine'];
    for (const kind of kinds) { one({ type: 'launched', kind, position: at }); one({ type: 'explosion', kind, shipId: foe.id, position: at }); }
    expect(one({ type: 'explosion', kind: 'torpedo', shipId: foe.id, position: at })).not.toBe(one({ type: 'explosion', kind: 'missile', shipId: foe.id, position: at }));
  });
  it('a hit sounds different on steel, water, land and the own hull', () => {
    const hits = [
      one({ type: 'hit', shipId: foe.id, position: at, calibre: 127 }), one({ type: 'hit', shipId: scene.ship.id, position: at, calibre: 127 }),
      one({ type: 'splash', position: at, calibre: 127 }), one({ type: 'landfall', position: at }),
    ];
    expect(new Set(hits).size).toBe(4);
  });
  it('each danger has its own warning', () => {
    const missile = one({ type: 'incoming', kind: 'missile', shipId: scene.ship.id });
    const torpedo = one({ type: 'incoming', kind: 'torpedo', shipId: scene.ship.id });
    expect(missile).not.toBe(torpedo);
    const watch = new Watch(() => 0.5);
    watch.look(scene, 0);
    scene.ship.damage.fire[2] = 0.6;
    scene.ship.damage.openHole(vec(0, -2, 5), 0.5);
    const cues = watch.look(scene, 1).filter((c) => c.bus === 'warning').map((c) => c.sound);
    expect(cues).toEqual(['alarmFire', 'alarmWater']);
    expect(new Set([missile, torpedo, ...cues, 'alarmGeneral']).size).toBe(5);
    expect(humsFor(scene, []).map((h) => h.sound)).toEqual(expect.arrayContaining(['fire']));
    scene.ship.damage.repairAll();
  });
  it('nobody hears a torpedo that the ship has not noticed', () => {
    const torpedo = { id: 900, kind: 'torpedo', foreign: true, noticed: false, position: at, prevPosition: at, velocity: vec(-20, 0, 0) };
    world.ordnance.items.push(torpedo as never);
    const heard = (): boolean => humsFor(scene, []).some((h) => h.sound === 'torpedoRun');
    expect(heard()).toBe(false);
    torpedo.noticed = true;
    expect(heard()).toBe(true);
    world.ordnance.items.pop();
  });
  it('ships have engines by size and kind', () => {
    const engine = (id: string): SoundName => engineOf(shipClass(id).spec);
    expect(new Set(['coaster', 'tug', 'container', 'destroyer', 'submarine', 'sailer'].map(engine)).size).toBe(5);
    expect(engine('tug')).toBe('engineSmall');
  });
  it('a panel or a pause silences everything that goes on', () => { expect(humsFor({ ...scene, quiet: true }, [])).toEqual([]); });
});

describe('side and distance', () => {
  const ears = earsOf(sceneOf(createTradingGame(3)));
  const from = (x: number, z: number, more: Partial<Cue> = {}): Cue => ({ sound: 'gun127', bus: 'combat', at: vec(ears.at.x + x, 10, ears.at.z + z), loud: 0.8, reach: 900, ...more });
  it('comes from its own side', () => {
    expect(carry(from(800, 0), ears).pan).toBeGreaterThan(0.7);
    expect(carry(from(-800, 0), ears).pan).toBeLessThan(-0.7);
    expect(Math.abs(carry(from(0, -800), ears).pan)).toBeLessThan(0.05);
  });
  it('is fainter, duller and later from far away: flash first, then the sound', () => {
    const list = [200, 1000, 3000, 7000].map((d) => carry(from(0, -d), ears));
    for (let i = 1; i < list.length; i++) {
      expect(list[i]!.gain).toBeLessThan(list[i - 1]!.gain);
      expect(list[i]!.cutoff).toBeLessThan(list[i - 1]!.cutoff);
      expect(list[i]!.wait).toBeGreaterThan(list[i - 1]!.wait);
    }
    expect(list[2]!.wait).toBeCloseTo(8.6, 0);
    expect(carry(from(0, -60), ears).wait).toBe(0);
  });
  it('is muffled under water, except what was made there', () => {
    const under = { ...ears, under: true };
    expect(carry(from(0, -500), under).cutoff).toBeLessThan(500);
    expect(carry(from(0, -500, { wet: true }), under).cutoff).toBeGreaterThan(5000);
  });
  it('comes back from an island, later and fainter than the sound itself', () => {
    const island = { x: ears.at.x - 2500, z: ears.at.z, rx: 900, rz: 900 };
    const cue = from(300, 0, { echo: true, loud: 1, reach: 1500 });
    const back = echoOf(cue, ears, [island])!;
    expect(back.wait).toBeGreaterThan(carry(cue, ears).wait + 3);
    expect(back.gain).toBeLessThan(0.4 * carry(cue, ears).gain);
    expect(back.pan).toBeLessThan(-0.5);
    expect(echoOf(cue, ears, [])).toBeNull();
  });
  it('rises in pitch as it comes and falls as it goes, and what outruns its sound is heard only afterwards', () => {
    const o = vec(0, 0, 0);
    expect(passingPitch(vec(500, 0, 0), vec(-200, 0, 0), o)).toBeGreaterThan(1.5);
    expect(passingPitch(vec(-500, 0, 0), vec(-200, 0, 0), o)).toBeLessThan(0.75);
    expect(passingPitch(vec(500, 0, 0), vec(-850, 0, 0), o)).toBeNull();
  });
});

describe('no more at once than an iPad can play', () => {
  it.each([1, 4, 15])('in a storm of sounds at %i times the speed', (warp) => {
    const voices = new Voices();
    let played = 0;
    let most = 0;
    for (let i = 0; i < 6000; i++) {
      const now = i / 100;
      if (voices.ask(`sound${i % 37}`, 0.05 + ((i * 7919) % 100) / 110, (i % 50) / 25, 2.5, now, warp)) played++;
      if (i % 97 === 0) expect(voices.ask('alarmMissile', 0.5, 0, 1.5, now, warp, true) !== null || i % 194 !== 0, 'a warning is always heard').toBe(true);
      most = Math.max(most, voices.playing(now));
    }
    expect(most).toBeLessThanOrEqual(MOST_VOICES);
    expect(played).toBeGreaterThan(60);
  });
  it('fewer sounds a second when time is sped up', () => {
    const count = (warp: number): number => { const v = new Voices(); let n = 0; for (let i = 0; i < 3000; i++) if (v.ask(`s${i % 60}`, 0.9, 0, 0.1, i / 100, warp)) n++; return n; };
    expect(count(15)).toBeLessThan(0.5 * count(1));
    expect(count(15)).toBeGreaterThan(30);
  });
  it('a loud sound takes the place of the faintest', () => {
    const v = new Voices();
    const ids = Array.from({ length: MOST_VOICES }, (_, i) => v.ask(`s${i}`, i === 5 ? 0.1 : 0.5, 0, 9, i, 1)!.id);
    expect(v.ask('quiet', 0.05, 0, 9, 20, 1) === null || v.playing(20) <= MOST_VOICES).toBe(true);
    const full = new Voices();
    for (let i = 0; i < MOST_VOICES; i++) full.ask(`s${i}`, i === 5 ? 0.1 : 0.5, 0, 30, i, 1);
    expect(full.ask('loud', 0.9, 0, 3, 19, 1)!.instead).toEqual([ids[5]]);
  });
  it('a real battle keeps within both limits', () => {
    const world = createMilestoneOne(4).world;
    const scene = sceneOf(world);
    const watch = new Watch(() => 0.5);
    const voices = new Voices();
    const foe = world.ships.find((s) => s !== scene.ship)!;
    world.setAim(scene.ship.id, { kind: 'ship', shipId: foe.id });
    world.setTrigger(scene.ship.id, true);
    world.setHelm(scene.ship.id, 0.7, 0);
    world.ordnance.drill(scene.ship.id);
    const names = new Set<string>();
    let hums = 0;
    for (let i = 0; i < 60 * 90; i++) {
      world.step();
      const clock = i / 60;
      const ears = earsOf(scene);
      const events = world.drainEvents();
      for (const e of events) watch.heard(e, clock);
      for (const cue of [...events.flatMap((e) => cuesFor(e, scene)), ...watch.look(scene, clock)]) {
        const h = carry(cue, ears);
        if (voices.ask(cue.sound, h.gain, h.wait, 2, clock, 1, cue.bus === 'warning')) names.add(cue.sound);
      }
      for (const h of humsFor(scene, watch.bursts(clock))) names.add(h.sound);
      hums = Math.max(hums, humsFor(scene, watch.bursts(clock)).length);
      expect(voices.playing(clock)).toBeLessThanOrEqual(MOST_VOICES);
    }
    for (const name of ['gun127', 'reload', 'alarmMissile', 'alarmTorpedo', 'rocketFlight', 'torpedoRun', 'sea', 'bowWave']) expect([...names]).toContain(name);
    expect(hums).toBeLessThan(2.5 * MOST_HUMS);
  });
});
