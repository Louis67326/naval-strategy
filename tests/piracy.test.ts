import { describe, expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import type { Ship } from '../src/sim/ship';
import { cargoValue } from '../src/sim/traffic';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

const run = (world: World, seconds: number, until?: () => boolean): boolean => {
  world.coarse = true;
  const end = world.time + seconds;
  while (world.time < end) { world.step(); if (until?.()) return true; }
  return !until;
};
/** A warship of ours two and a half kilometres from a lone merchant. */
function scene(courage: number, mine = 'patrol', escorted = false, seed = 2): { world: World; raider: Ship; prey: Ship } {
  const world = createTradingGame(seed, true);
  world.focusId = 0;
  const prey = world.traffic!.merchants().find((s) => {
    const guard = world.ships.some((e) => e.duty?.kind === 'escort' && e.duty.target.id === s.id);
    return guard === escorted && s.foreign!.cargo.length > 0 && s.dockedAt === null && world.land!.shoreDistance(s.position.x, s.position.z) > 1500
      && world.land!.ports.every((p) => Math.hypot(p.centre.x - s.position.x, p.centre.z - s.position.z) > 2500);
  });
  // Not every world has one to begin with.
  if (!prey && seed < 40) return scene(courage, mine, escorted, seed + 1);
  if (!prey) throw new Error('No merchant to chase');
  prey.foreign!.courage = courage;
  const raider = world.berthNew(shipClass(mine).spec, 7);
  raider.name = 'Raider';
  // Nobody else's warships about, unless the scene calls for them.
  for (const s of [...world.ships]) if (!escorted && s.foreign?.role === 'escort') world.removeShip(s);
  const back = prey.forward;
  world.place(raider, prey.position.x - back.x * 2500, prey.position.z - back.z * 2500, prey.position);
  return { world, raider, prey };
}
const board = (world: World, raider: Ship, prey: Ship): boolean =>
  run(world, 1500, () => world.piracy!.boardingProblem(raider.id, prey.id) === null);

describe('raiding', () => {
  it('runs down a nervous merchant and takes its money', () => {
    const { world, raider, prey } = scene(0.4);
    expect(world.piracy!.raid(raider.id, prey.id).ok).toBe(true);
    expect(board(world, raider, prey)).toBe(true);
    expect(prey.hitsTaken).toBe(0);
    const before = world.trade!.money;
    const ransom = world.piracy!.ransom(prey);
    expect(ransom).toBeCloseTo(0.3 * cargoValue(prey.foreign!.cargo) + 0.01 * world.classOf(prey).price, -1);
    expect(world.piracy!.takeMoney(raider.id, prey.id).ok).toBe(true);
    expect(world.trade!.money).toBe(before + ransom);
    expect(world.piracy!.takeMoney(raider.id, prey.id).ok).toBe(false); // once only
    expect(run(world, 400, () => prey.speed > 3)).toBe(true); // and it is let go
    expect(world.piracy!.wanted).toBeGreaterThan(0);
  });

  it('takes a ship, sails it home and sells cargo and hull for pure profit', () => {
    const { world, raider, prey } = scene(0.4);
    world.piracy!.raid(raider.id, prey.id);
    expect(board(world, raider, prey)).toBe(true);
    const tonnes = prey.foreign!.cargo.reduce((a, l) => a + l.tonnes, 0);
    expect(world.piracy!.takeShip(raider.id, prey.id).ok).toBe(true);
    expect(world.mine).toContain(prey);
    expect(world.trade!.loaded(prey.id)).toBe(tonnes);
    const yard = world.land!.ports.filter((p) => p.shipyard && p.maxLength >= prey.spec.length)[0]!;
    world.sendTo(prey, yard.id);
    expect(run(world, 3000, () => prey.dockedAt === yard.id)).toBe(true);
    const before = world.trade!.money;
    for (const lot of [...world.trade!.hold(prey.id)]) expect(world.sellGoods(prey.id, lot.good, lot.tonnes).ok).toBe(true);
    const fromCargo = world.trade!.money - before;
    expect(fromCargo).toBeGreaterThan(0);
    expect(world.sellShip(prey.id).ok).toBe(true);
    expect(world.trade!.money - before).toBeGreaterThan(fromCargo);
    expect(world.ships).not.toContain(prey);
  }, 180_000); // a long voyage, slow on a busy computer

  it('needs gunfire to stop a stubborn merchant', () => {
    const { world, raider, prey } = scene(1.2);
    for (let i = 0; i < 10; i++) world.piracy!.demand(raider.id, prey.id);
    expect(prey.foreign!.surrendered).toBe(false);
    world.piracy!.raid(raider.id, prey.id);
    expect(board(world, raider, prey)).toBe(true);
    expect(prey.lost).toBe(false);
  });

  it('loses the cargo when the merchant is sunk', () => {
    const { world, raider, prey } = scene(9);
    const before = world.trade!.money;
    world.piracy!.onHit(raider, prey);
    const wanted = world.piracy!.wanted;
    for (let side = 0; side < 12; side++) prey.damage.water.fill(1e6);
    run(world, 120, () => prey.lost);
    expect(prey.lost).toBe(true);
    expect(world.trade!.money).toBeLessThanOrEqual(before);
    expect(world.piracy!.wanted).toBeGreaterThan(wanted + 0.35);
  });

  it('cannot rob from a cargo ship, a harbour or a distance', () => {
    const { world, raider, prey } = scene(0.4);
    const p = world.piracy!;
    expect(p.raid(world.mine[0]!.id, prey.id).ok).toBe(false);
    expect(p.takeMoney(raider.id, prey.id).ok).toBe(false);
    expect(p.takeShip(raider.id, prey.id).ok).toBe(false);
    world.place(raider, prey.position.x + 3500, prey.position.z, prey.position);
    expect(p.demand(raider.id, prey.id).ok).toBe(false);
    const port = world.land!.ports[7]!;
    world.place(prey, port.centre.x, port.centre.z, raider.position);
    expect(p.raid(raider.id, prey.id).ok).toBe(false);
    expect(p.wanted).toBe(0);
  });
});

describe('consequences', () => {
  it('never closes a harbour, however wanted we are', () => {
    const { world, raider } = scene(0.4);
    world.piracy!.restore({ wanted: 5, outlaws: [raider.id], alarm: null, navyAt: 1e9, hotUntil: 1e9 });
    world.trade!.money = 1e9;
    const trader = world.berthNew(shipClass('coaster').spec, 7);
    for (const port of world.land!.ports) for (const ship of [trader, raider]) {
      if (ship.spec.length > port.maxLength) continue;
      ship.dockedAt = null;
      world.place(ship, port.centre.x, port.centre.z, port.quay);
      expect(world.dock(ship.id), port.name).toBe(true);
      if (ship !== trader) continue;
      const full = world.trade!.maxBuy(ship.id, world.classOf(ship), port.id, 0);
      expect(full).toBe(3000);
      expect(world.buyGoods(ship.id, 0, full).ok).toBe(true);
      expect(world.sellGoods(ship.id, 0, full).ok).toBe(true);
    }
  });

  it('brings escorts down on the raider, and nobody else', () => {
    const { world, raider, prey } = scene(9, 'frigate', true);
    const trader = world.mine.find((s) => s !== raider)!;
    world.piracy!.demand(raider.id, prey.id);
    const guard = world.ships.find((s) => s.foreign?.role === 'escort' && s.foreign.prey !== null)!;
    expect(guard.foreign!.prey).toBe(raider.id);
    run(world, 300);
    expect(world.drainEvents().some((e) => e.type === 'hit' && e.shipId !== trader.id)).toBe(true);
    expect(trader.hitsTaken).toBe(0);
  });

  it('leaves escorts of other ships alone, however close they are, even of the same company', () => {
    const { world, raider, prey } = scene(9, 'frigate', true);
    const other = world.traffic!.merchants().find((s) => s !== prey && !world.traffic!.guarded(s))!;
    other.foreign!.company = prey.foreign!.company;
    world.place(other, raider.position.x + 900, raider.position.z, prey.position);
    world.berthNew(shipClass('frigate').spec, 0);
    other.dockedAt = 0;
    world.traffic!.guard(other, 'frigate');
    other.dockedAt = null;
    const bystander = world.ships.at(-1)!;
    world.place(bystander, raider.position.x + 500, raider.position.z + 200, raider.position);
    for (let i = 0; i < 20; i++) world.piracy!.onHit(raider, prey);
    expect(bystander.foreign!.prey).toBeNull();
    run(world, 120);
    expect(bystander.foreign!.prey).toBeNull();
    const angry = world.ships.filter((s) => s.foreign?.role === 'escort' && s.foreign.prey !== null);
    for (const s of angry) expect(s.duty?.kind === 'escort' && s.duty.target.id).toBe(prey.id);
  });

  it('makes one ship attacked worth no more than one wanted level, and a robbery less than that', () => {
    const { world, raider, prey } = scene(9);
    for (let i = 0; i < 100; i++) world.piracy!.onHit(raider, prey);
    expect(world.piracy!.wanted).toBeCloseTo(1, 5);
    const again = scene(0.4);
    again.world.piracy!.raid(again.raider.id, again.prey.id);
    expect(board(again.world, again.raider, again.prey)).toBe(true);
    again.world.piracy!.takeMoney(again.raider.id, again.prey.id);
    expect(again.world.piracy!.wanted).toBeLessThan(0.6);
    expect(run(again.world, 420, () => again.world.piracy!.wanted === 0)).toBe(true);
    expect(again.world.ships.some((s) => s.foreign?.role === 'navy')).toBe(false);
  });

  it('never harms an innocent ship of ours that is in the line of fire', () => {
    const { world, raider, prey } = scene(9, 'frigate', true);
    const trader = world.mine.find((s) => s !== raider)!;
    world.piracy!.demand(raider.id, prey.id);
    const guard = world.ships.find((s) => s.foreign?.role === 'escort' && s.foreign.prey !== null)!;
    run(world, 600, () => {
      // Always right in front of the escort's guns.
      const dx = raider.position.x - guard.position.x, dz = raider.position.z - guard.position.z;
      const far = Math.hypot(dx, dz);
      world.place(trader, guard.position.x + (dx / far) * 120, guard.position.z + (dz / far) * 120, { x: guard.position.x + dz, z: guard.position.z - dx });
      return raider.hitsTaken > 0;
    });
    expect(raider.hitsTaken).toBeGreaterThan(0);
    expect(trader.hitsTaken).toBe(0);
  });

  it.each([['the fine is paid', true], ['the trail goes cold', false]] as const)('sends the navy, which gives up when %s', (_, pay) => {
    const { world, raider, prey } = scene(0.4);
    world.piracy!.raid(raider.id, prey.id);
    board(world, raider, prey);
    world.piracy!.takeShip(raider.id, prey.id);
    // One ship is not enough to bring the navy out. Two are.
    expect(world.piracy!.wanted).toBeLessThan(1);
    const second = world.traffic!.merchants()[0]!;
    for (let i = 0; i < 20; i++) world.piracy!.onHit(raider, second);
    expect(world.piracy!.wanted).toBeGreaterThan(1);
    expect(run(world, 300, () => world.ships.some((s) => s.foreign?.role === 'navy'))).toBe(true);
    raider.duty = null;
    world.sendTo(raider, 7);
    if (pay) {
      world.trade!.money = 1e6;
      const { fine } = world.piracy!;
      expect(world.piracy!.payFine().ok).toBe(true);
      expect(world.trade!.money).toBe(1e6 - fine);
    }
    expect(run(world, pay ? 1500 : 6500, () => world.piracy!.wanted === 0 && !world.ships.some((s) => s.foreign?.role === 'navy'))).toBe(true);
  });

  it('saves a chase in the middle and carries on the same', () => {
    const { world, raider, prey } = scene(1.2);
    world.piracy!.raid(raider.id, prey.id);
    run(world, 120);
    const copy = loadGame(saveGame(world));
    expect(saveGame(copy)).toBe(saveGame(world));
    run(world, 120); run(copy, 120);
    expect(saveGame(copy)).toBe(saveGame(world));
  });
});
