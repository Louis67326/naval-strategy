import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES, bulkIn, shipClass, type ShipClass } from '../src/sim/catalog';
import { Land } from '../src/sim/land';
import { GOODS, goodIndex, type GoodId } from '../src/sim/market';
import { KNOT } from '../src/sim/math';
import { noise } from '../src/sim/ordnance';
import { Ship } from '../src/sim/ship';
import { type StoreKind } from '../src/sim/shipSpec';
import { UPGRADES, upgradeText, upgradedClass } from '../src/sim/upgrades';
import { createTradingGame, loadGame, saveGame } from '../src/sim/world';

const carries = (c: ShipClass, id: GoodId): number => (c.group !== 'cargo' || c.refuses.includes(id) ? 0 : c.capacity / bulkIn(c, goodIndex(id)));
const knots = (c: ShipClass): number => c.spec.maxSpeed / KNOT;
const ports = new Land().ports;
const fits = (c: ShipClass): number => ports.filter((p) => p.maxLength >= c.spec.length).length;
const stores = (c: ShipClass, k: StoreKind): number => c.spec.stores?.[k] ?? 0;
const quiet = (c: ShipClass): number => { const s = new Ship(1, c.spec, 0, 0, 0); s.velocity = { x: 0, y: 0, z: -4 }; return 1 / noise(s); };
const firepower = (c: ShipClass): number => (c.spec.guns ?? []).reduce((a, g) => a + (g.barrels * (g.calibre / 127) ** 2) / g.reload, 0);

/** One job for each ship, and how well any ship does it. Zero if it cannot. */
const JOBS: Record<string, (c: ShipClass) => number> = {
  barge: (c) => (carries(c, 'grain') ? 1 / c.price : 0),
  coaster: (c) => (carries(c, 'grain') >= 3000 ? 1 / c.price : 0),
  sailer: (c) => (c.group === 'cargo' && !c.fuel ? 1 / c.price : 0),
  cement: (c) => carries(c, 'cement') / c.price,
  feeder: (c) => (fits(c) === ports.length ? carries(c, 'steel') * knots(c) : 0),
  freighter: (c) => carries(c, 'electronics') / c.price,
  timber: (c) => carries(c, 'timber') / c.price,
  courier: (c) => (c.group === 'cargo' ? knots(c) : 0),
  livestock: (c) => carries(c, 'livestock'),
  bulk: (c) => carries(c, 'grain') / c.price,
  shortsea: (c) => (c.price < 1e6 ? carries(c, 'electronics') * knots(c) : 0),
  heavylift: (c) => (c.price < 2e6 ? carries(c, 'machinery') : 0),
  chemical: (c) => carries(c, 'chemicals'),
  fueltanker: (c) => carries(c, 'fuel') / c.price,
  ore: (c) => (carries(c, 'coal') > 50000 ? carries(c, 'coal') / c.price : 0),
  nuclear: (c) => (knots(c) > 28 ? carries(c, 'electronics') : 0),
  reefer: (c) => carries(c, 'food'),
  tanker: (c) => carries(c, 'oil') / c.price,
  carcarrier: (c) => (c.price < 2e6 ? carries(c, 'vehicles') * knots(c) : 0) / c.turnaround,
  gas: (c) => carries(c, 'gas') / c.price,
  giantgas: (c) => carries(c, 'gas'),
  ferry: (c) => (c.cabins ?? 0) / c.price,
  fastferry: (c) => (c.cabins ? knots(c) : 0),
  cruise: (c) => c.cabins ?? 0,
  liner: (c) => c.comfort ?? 0,
  trawler: (c) => (c.group === 'fishing' ? 1 / c.price : 0),
  factorytrawler: (c) => Number(!!c.freezes),
  fireboat: (c) => Number(c.spec.work === 'fight'),
  survey: (c) => Number(c.spec.work === 'survey'),
  dredger: (c) => Number(c.spec.work === 'dredge'),
  repair: (c) => Number(c.spec.work === 'mend'),
  halfsub: (c) => Number(c.spec.work === 'carry'),
  container: (c) => (knots(c) > 20 ? carries(c, 'machinery') / c.price : 0),
  supertanker: (c) => carries(c, 'oil'),
  giant: (c) => carries(c, 'electronics') * knots(c),
  tug: (c) => Number(c.spec.work === 'tow'),
  salvage: (c) => Number(c.spec.work === 'salvage'),
  supply: (c) => Number(c.spec.work === 'supply'),
  gunboat: (c) => (c.spec.guns?.length ? 1 / c.price : 0),
  patrol: (c) => (c.spec.guns?.some((g) => (g.reach ?? 1e5) > 5000) ? 1 / c.price : 0),
  minehunter: (c) => Number(!!c.spec.mineSonar),
  torpedoboat: (c) => (stores(c, 'heavy') * knots(c)) / c.price,
  rocketship: (c) => (c.spec.guns ?? []).reduce((a, g) => a + g.barrels, 0),
  minelayer: (c) => stores(c, 'mines'),
  stealth: (c) => stores(c, 'supersonic') / (c.spec.stealth ?? 1),
  hunter: (c) => (c.spec.sonar ?? 0) * stores(c, 'charges') * Number(!!c.spec.boarders),
  airdefence: (c) => Number(!!c.spec.laser) * stores(c, 'interceptors'),
  railcruiser: (c) => Math.max(0, ...(c.spec.guns ?? []).map((g) => g.reach ?? 0)),
  arsenal: (c) => stores(c, 'cruise'),
  missilesub: (c) => (c.spec.submarine ? stores(c, 'cruise') : 0),
  aircraftcarrier: (c) => (c.spec.jets ? c.spec.helicopters! : 0),
  missileboat: (c) => stores(c, 'missiles') * knots(c) / c.price,
  corvette: (c) => (c.spec.submarine ? 0 : ((c.spec.sonar ?? 0) * stores(c, 'torpedoes')) / c.price),
  smallsub: (c) => (c.spec.submarine ? quiet(c) / c.price : 0),
  frigate: (c) => (stores(c, 'missiles') && stores(c, 'torpedoes') && stores(c, 'interceptors') ? 1 / c.price : 0),
  submarine: (c) => (c.spec.submarine ? stores(c, 'torpedoes') * knots(c) : 0),
  destroyer: (c) => (c.price < 5e6 ? firepower(c) + stores(c, 'missiles') + stores(c, 'interceptors') : 0),
  cruiser: (c) => stores(c, 'interceptors') * (c.spec.shield?.reach ?? 6500),
  carrier: (c) => (c.spec.jets ? 0 : c.spec.helicopters ?? 0),
  battleship: (c) => firepower(c) * (1 + (c.spec.armour ?? 0)),
};

describe('every ship', () => {
  it('is the best choice for some job', () => {
    expect(SHIP_CLASSES).toHaveLength(60);
    for (const c of SHIP_CLASSES) {
      const job = JOBS[c.id]!;
      const rivals = SHIP_CLASSES.filter((o) => o !== c && job(o) >= job(c)).map((o) => o.id);
      expect(job(c), c.id).toBeGreaterThan(0);
      expect(rivals, c.id).toEqual([]);
    }
  });
  it('has a shipyard that can build it and, if it trades, a port to load at and one to sell at', () => {
    for (const c of SHIP_CLASSES) {
      const open = ports.filter((p) => p.maxLength >= c.spec.length);
      expect(open.some((p) => p.shipyard), c.id).toBe(true);
      if (c.group !== 'cargo') continue;
      const made = GOODS.filter((g) => !c.refuses.includes(g.id) && open.some((p) => p.makes.includes(g.id)) && open.some((p) => p.needs.includes(g.id)));
      expect(made.length, c.id).toBeGreaterThan(0);
    }
  });
  it('keeps its weight and shape when upgraded, and gets better at something', () => {
    for (const c of SHIP_CLASSES) {
      const offered = UPGRADES.filter((u) => upgradeText(c, u));
      expect(offered.length, c.id).toBeGreaterThanOrEqual(3);
      for (const u of offered) {
        const up = upgradedClass(c, [u]);
        expect(up).not.toEqual(c);
        expect([up.spec.length, up.spec.beam, up.spec.kg, up.spec.compartments]).toEqual([c.spec.length, c.spec.beam, c.spec.kg, c.spec.compartments]);
      }
    }
  });
});

describe('upgrades, names and colours', () => {
  it('cost money, at most two to a ship, and are kept in saved games', () => {
    const world = createTradingGame(1);
    const ship = world.mine[0]!;
    world.trade!.money = 1e6;
    const speed = ship.spec.maxSpeed;
    const before = world.trade!.money;
    const cost = world.upgradeCost(ship.id, 'engine');
    expect(world.upgrade(ship.id, 'engine').ok).toBe(true);
    expect(world.trade!.money).toBe(before - cost);
    expect(ship.spec.maxSpeed).toBeGreaterThan(speed * 1.1);
    expect(world.upgrade(ship.id, 'engine').ok).toBe(false);
    expect(world.upgrade(ship.id, 'hold').ok).toBe(true);
    expect(world.classOf(ship).capacity).toBe(3450);
    expect(world.trade!.maxBuy(ship.id, world.classOf(ship), 7, 0)).toBe(3450);
    expect(world.upgrade(ship.id, 'hull').ok).toBe(false);
    expect(world.rename(ship.id, '  Sea   Otter ').ok).toBe(true);
    expect(world.rename(ship.id, ' ').ok).toBe(false);
    world.paint(ship.id, 3);
    world.decorate(ship.id, 2);
    const copy = loadGame(saveGame(world));
    expect(copy.mine[0]!.name).toBe('Sea Otter');
    expect(copy.mine[0]!.paint).toBe(3);
    expect(copy.mine[0]!.livery).toBe(2);
    expect(copy.classOf(copy.mine[0]!)).toBe(world.classOf(ship));
    expect(saveGame(copy)).toBe(saveGame(world));
    for (let i = 0; i < 600; i++) { world.step(); copy.step(); }
    expect(saveGame(copy)).toBe(saveGame(world));
  });
  it('a stronger hull and armour keep damage out', () => {
    const hurt = (id: string, hull: boolean): number => {
      const ship = new Ship(1, shipClass(id).spec, 0, 0, 0);
      if (hull) ship.refit(['hull']);
      let n = 0.5;
      const rng = { next: () => n, range: (a: number, b: number) => (a + b) / 2 } as never;
      ship.damage.missileHit({ x: 0, y: 2, z: 5 }, rng);
      n = 0;
      return ship.damage.wreck.reduce((a, b) => a + b, 0);
    };
    expect(hurt('freighter', true)).toBeLessThan(0.7 * hurt('freighter', false));
    expect(hurt('battleship', false)).toBeLessThan(0.25 * hurt('cruiser', false));
  });
});

it('games saved before the new ships still load, with the new goods for sale', () => {
  const old = JSON.parse(saveGame(createTradingGame(3, true)));
  old.version = 7;
  old.trade.stocks = old.trade.stocks.map((s: number[]) => s.slice(0, 7));
  for (const r of old.trade.reports) r.quotes = r.quotes.slice(0, 7);
  old.estate.plants = old.estate.plants.filter((p: { kind: string }) => p.kind !== 'fishery' && p.kind !== 'gasterminal');
  delete old.air; delete old.support;
  for (const s of old.ships) { delete s.upgrades; delete s.paint; delete s.tow; delete s.tendedBy; }
  const world = loadGame(JSON.stringify(old));
  expect(world.land!.ports[6]!.makes).toContain('food');
  expect(world.land!.ports[3]!.makes).toContain('gas');
  for (const r of world.trade!.reports) expect(r.quotes).toHaveLength(GOODS.length);
  for (const m of world.trade!.markets) for (const s of m.stock) expect(s).toBeGreaterThan(0);
  for (let i = 0; i < 300; i++) world.step();
});

it('games saved before the passengers, fishing and factories of this size still load', () => {
  const old = JSON.parse(saveGame(createTradingGame(3, true)));
  old.version = 13;
  const before = 9;
  old.trade.stocks = old.trade.stocks.map((s: number[]) => s.slice(0, before));
  for (const r of old.trade.reports) r.quotes = r.quotes.slice(0, before);
  const later = ['sawmill', 'ranch', 'cementworks', 'refinery', 'chemworks'];
  old.estate.plants = old.estate.plants.filter((p: { kind: string }) => !later.includes(p.kind));
  delete old.people; delete old.support.jobs;
  for (const s of old.ships) { delete s.people; delete s.livery; delete s.carried; }
  const world = loadGame(JSON.stringify(old));
  for (const id of ['timber', 'chemicals', 'fuel', 'cement', 'livestock'] as const) expect(world.land!.ports.some((p) => p.makes.includes(id)), id).toBe(true);
  for (const r of world.trade!.reports) expect(r.quotes).toHaveLength(GOODS.length);
  for (let i = 0; i < 600; i++) world.step();
  expect(saveGame(loadGame(saveGame(world)))).toBe(saveGame(world));
});
