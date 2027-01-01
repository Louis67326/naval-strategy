import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { GOODS, goodIndex } from '../src/sim/market';
import { MOST_DUES, YOU, type Contract, type Quarrel } from '../src/sim/politics';
import type { Ship } from '../src/sim/ship';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

/** A game with the other companies in it. Steps are long, as for ships out of sight. */
function game(seed = 1, money = 1e8): World {
  const world = createTradingGame(seed, true);
  world.coarse = true;
  world.focusId = 0;
  world.trade!.money = money;
  return world;
}
const run = (world: World, seconds: number, until?: () => boolean): boolean => {
  const end = world.time + seconds;
  while (world.time < end) { if (until?.()) return true; world.step(); }
  return until?.() ?? false;
};
const berth = (world: World, id: string, portId: number): Ship => world.berthNew(shipClass(id).spec, portId);
const quarrel = (world: World, kind: Quarrel, by: string, against: string): void => {
  world.politics!.disputes.push({ id: world.takeId(), kind, by, against, until: world.time + 1e6, backed: null });
};
/** Every company's books must still explain its money. */
const balanced = (world: World): void => {
  for (const c of world.companies!.list) expect(Math.abs(c.opening + Object.values(c.books).reduce((a, b) => a + b, 0) - c.money)).toBeLessThan(1);
};
const harbourOfAnother = (world: World): { portId: number; owner: string } => {
  const portId = world.land!.ports.find((p) => world.estate!.harbourOwner(p.id) !== null)!.id;
  return { portId, owner: world.estate!.harbourOwner(portId)! };
};

it('relations follow deeds, and the reason can be read', () => {
  const world = game();
  const politics = world.politics!;
  const [a, b] = world.companies!.list.map((c) => c.name) as [string, string];
  expect(politics.relation(YOU, a)).toBe(0);
  expect(politics.gift(a, 1e6).ok).toBe(true);
  expect(politics.relation(YOU, a)).toBeGreaterThan(20);
  expect(politics.why(YOU, a)[0]!.text).toBe('You sent a gift');
  politics.wronged(a, 1, 'You sank Ursa');
  expect(politics.relation(YOU, a)).toBeLessThan(10);
  expect(politics.why(YOU, a)[0]!.text).toBe('You sank Ursa');
  // The others hear of it.
  expect(politics.relation(YOU, b)).toBeLessThan(0);
  expect(politics.why(YOU, b)[0]!.text).toBe(`You attacked ${a}`);
  balanced(world);
});

it('agreements cost money, need good relations, and change what you earn', () => {
  const world = game();
  const politics = world.politics!;
  const { portId, owner } = harbourOfAnother(world);
  expect(politics.agree(owner, 'alliance').ok).toBe(false);
  const ship = berth(world, 'freighter', portId);
  const usual = world.companies!.duesShare(portId);
  expect(politics.agree(owner, 'dues').ok).toBe(true);
  expect(world.companies!.duesShare(portId)).toBeLessThan(0.6 * usual);

  politics.change(YOU, owner, 100, 'You helped');
  const good = goodIndex(world.land!.ports[portId]!.needs[0]!);
  world.trade!.find(ship.id, good, 200);
  const before = world.trade!.valueAt(ship.id, portId, good, 200);
  expect(politics.agree(owner, 'prices').ok).toBe(true);
  const after = world.trade!.valueAt(ship.id, portId, good, 200);
  expect(after).toBeGreaterThan(1.03 * before);
  const { money } = world.trade!;
  expect(world.sellGoods(ship.id, good, 200).ok).toBe(true);
  expect(world.trade!.money - money).toBeCloseTo(after, 0);
  run(world, 3 * 3600 + 10);
  expect(politics.agreements.some((g) => g.a === YOU || g.b === YOU)).toBe(false);
});

it('buying and selling in the same harbour never pays, whatever has been agreed', () => {
  const world = game();
  const politics = world.politics!;
  const { portId, owner } = harbourOfAnother(world);
  const ship = berth(world, 'freighter', portId);
  politics.change(YOU, owner, 100, 'You helped');
  politics.agree(owner, 'prices');
  world.navy!.receive(1e9);
  GOODS.forEach((g, good) => {
    if (world.classOf(ship).refuses.includes(g.id)) return;
    politics.laws.subsidy = { good, until: 1e9 };
    const { money } = world.trade!;
    for (let i = 0; i < 5; i++) { world.buyGoods(ship.id, good, 300); world.sellGoods(ship.id, good, 300); }
    expect(world.trade!.money).toBeLessThan(money);
  });
});

it('a dispute costs you money, and money ends it', () => {
  const world = game();
  const politics = world.politics!;
  const { portId, owner } = harbourOfAnother(world);
  world.estate!.plants[0]!.mine = true;
  world.estate!.plants[0]!.owner = null;
  const [dues, income] = [world.companies!.duesShare(portId), world.estate!.income];
  quarrel(world, 'dues', owner, YOU);
  quarrel(world, 'boycott', owner, YOU);
  expect(world.companies!.duesShare(portId)).toBe(Math.min(MOST_DUES, 2 * dues));
  expect(world.estate!.income).toBeLessThan(0.8 * income);
  for (const d of [...politics.disputes]) expect(politics.settle(d.id).ok).toBe(true);
  expect(politics.disputes).toHaveLength(0);
  expect(world.estate!.income).toBe(income);
  // Or an agreement does, once relations allow one.
  quarrel(world, 'prices', owner, YOU);
  politics.change(YOU, owner, -100, 'You were unkind');
  expect(politics.agree(owner, 'dues').ok).toBe(false);
  politics.change(YOU, owner, 120, 'You helped');
  expect(politics.agree(owner, 'dues').ok).toBe(true);
  expect(politics.disputes).toHaveLength(0);
  balanced(world);
});

it('whoever you back wins the dispute, and the loser pays', () => {
  const world = game();
  const politics = world.politics!;
  const [a, b] = world.companies!.list;
  quarrel(world, 'prices', a!.name, b!.name);
  politics.disputes[0]!.until = world.time + 5;
  expect(politics.back(politics.disputes[0]!.id, b!.name).ok).toBe(true);
  expect(politics.relation(YOU, b!.name)).toBeGreaterThan(0);
  expect(politics.relation(YOU, a!.name)).toBeLessThan(0);
  const before = [a!.books.politics, b!.books.politics];
  run(world, 8);
  expect(a!.books.politics).toBeLessThan(before[0]!);
  expect(b!.books.politics - before[1]!).toBeCloseTo(before[0]! - a!.books.politics, 3);
});

it('a vote won with deals changes the rules and what companies pay', () => {
  const world = game();
  const politics = world.politics!;
  expect(politics.propose({ kind: 'duty', value: 0.15 }).ok).toBe(true);
  for (const c of world.companies!.list) if (politics.stance(c) <= 0) expect(politics.winVote(c.name).ok).toBe(true);
  expect(politics.count().yes).toBeGreaterThan(politics.count().no);
  run(world, politics.session.at - world.time + 2);
  expect(politics.laws.duty).toBe(0.15);
  // The same motion the other way, with everyone paid to refuse it.
  politics.propose({ kind: 'duty', value: 0.05 });
  politics.vote(false);
  for (const c of world.companies!.list) if (politics.stance(c) > 0) politics.winVote(c.name);
  run(world, politics.session.at - world.time + 2);
  expect(politics.laws.duty).toBe(0.15);
  expect(politics.log.some((n) => n.text.startsWith('The council has refused'))).toBe(true);
});

it('the council acts on its own every hour, and the navy pays the subsidies', () => {
  const world = game(2);
  const politics = world.politics!;
  run(world, 3700);
  expect(politics.log.some((n) => n.text.startsWith('The council has'))).toBe(true);
  politics.laws.subsidy = { good: 0, until: 1e9 };
  world.navy!.receive(1e6);
  const before = world.navy!.money;
  const portId = world.land!.ports.find((p) => p.needs.includes(GOODS[0]!.id))!.id;
  const ship = berth(world, 'coaster', portId);
  world.trade!.find(ship.id, 0, 100);
  const plain = world.trade!.markets[portId]!.valueOf(0, 100);
  const { money } = world.trade!;
  world.sellGoods(ship.id, 0, 100);
  const extra = world.trade!.money - money - plain;
  expect(extra).toBeGreaterThan(0.03 * plain);
  expect(before - world.navy!.money).toBeCloseTo(extra, 0);
});

const offer = (world: World, c: object): Contract => {
  const made = { id: world.takeId(), company: world.companies!.list[0]!.name, reward: 300_000, taken: false, until: world.time + 1000, lasts: 5400, ...c } as Contract;
  world.politics!.contracts.push(made);
  return made;
};

it('a delivery is paid once, for goods from elsewhere, and breaking a contract is remembered', () => {
  const world = game();
  const politics = world.politics!;
  const port = world.land!.ports.find((p) => p.makes.includes('grain'))!;
  const grain = goodIndex('grain');
  const ship = berth(world, 'freighter', port.id);
  const c = offer(world, { kind: 'delivery', good: grain, tonnes: 300, left: 300, portId: port.id });
  // Bought on the spot does not count.
  expect(world.buyGoods(ship.id, grain, 300).ok).toBe(true);
  expect(politics.accept(c.id).ok).toBe(true);
  expect(politics.contracts).toContain(c);
  const other = berth(world, 'freighter', port.id);
  world.trade!.find(other.id, grain, 500);
  const { money } = world.trade!;
  politics.deliver(other);
  expect(world.trade!.money - money).toBe(300_000);
  expect(world.trade!.carrying(other.id, grain)).toBe(200);
  expect(politics.contracts).not.toContain(c);
  politics.deliver(other);
  expect(world.trade!.money - money).toBe(300_000);
  expect(politics.why(YOU, c.company)[0]!.text).toBe('You kept a contract');
  balanced(world);

  const late = offer(world, { kind: 'delivery', good: grain, tonnes: 300, left: 300, portId: port.id, lasts: 60 });
  politics.accept(late.id);
  run(world, 70);
  expect(politics.why(YOU, c.company)[0]!.text).toBe('You broke a contract');
});

it('companies offer contracts to a player with a ship', () => {
  const world = game(3);
  run(world, 2400);
  expect(world.politics!.contracts.length).toBeGreaterThan(0);
  for (const c of world.politics!.contracts) expect(c.reward).toBeLessThan(0.1 * world.companies!.value(world.companies!.find(c.company)!));
});

it('an escort contract pays when the ship has been guarded into port', () => {
  const world = game(1);
  const politics = world.politics!;
  const ward = world.traffic!.merchants().find((s) => s.dockedAt === null && s.destination !== null && !world.traffic!.guarded(s))!;
  const guard = world.addShip(shipClass('frigate').spec, ward.position.x + 700, ward.position.z + 700, 0);
  const c = offer(world, { kind: 'escort', company: ward.foreign!.company, shipId: ward.id, sailed: 0, guarded: 0, lasts: 9000 });
  politics.accept(c.id);
  expect(world.fleet!.assignEscort(guard.id, { kind: 'ship', id: ward.id }).ok).toBe(true);
  expect(run(world, 8800, () => !politics.contracts.includes(c))).toBe(true);
  expect(politics.why(YOU, c.company).some((r) => r.text === 'You kept a contract')).toBe(true);
  expect(guard.duty).toBe(null);
  expect(world.piracy!.wanted).toBe(0);
});

it('a tug of yours can bring in a company\'s ship, which pays and is grateful', () => {
  const world = game(1);
  const politics = world.politics!;
  const ship = world.traffic!.merchants().filter((s) => s.dockedAt === null && s.destination !== null)
    .sort((a, b) => world.land!.shoreDistance(b.position.x, b.position.z) - world.land!.shoreDistance(a.position.x, a.position.z))[0]!;
  ship.foreign!.broken = world.time + 20_000;
  const tug = world.addShip(shipClass('tug').spec, ship.position.x + 1000, ship.position.z, 0);
  run(world, 1);
  expect(world.support!.options(tug)[0]!.targetId).toBe(ship.id);
  expect(world.support!.assign(tug.id, ship.id).ok).toBe(true);
  expect(run(world, 7200, () => ship.dockedAt !== null)).toBe(true);
  run(world, 5);
  expect(politics.why(YOU, ship.foreign!.company).some((r) => r.text === `You rescued ${ship.name}`)).toBe(true);
  expect(ship.foreign!.broken).toBeUndefined();
  expect(ship.tow).toBe(null);
  // And it goes about its business again.
  expect(run(world, 1500, () => ship.dockedAt === null)).toBe(true);
});

it('at the worst relations nobody attacks you, and every harbour stays open and fills your ships', () => {
  const world = game(2);
  const politics = world.politics!;
  const { companies, land, trade, estate } = world;
  for (const c of companies!.list) {
    politics.change(YOU, c.name, -200, 'Everything went wrong');
    for (const kind of ['dues', 'prices', 'boycott'] as const) quarrel(world, kind, c.name, YOU);
  }
  politics.laws.dues = 1.5;
  world.addShip(shipClass('frigate').spec, 3000, 2500, 0);
  const roamer = berth(world, 'coaster', 0);
  const type = shipClass('coaster');
  for (let i = 0; i < land!.ports.length * 2; i++) {
    const port = land!.ports[i % land!.ports.length]!;
    roamer.dockedAt = null;
    expect(world.setCourse(roamer.id, port.id).ok).toBe(true);
    world.place(roamer, port.centre.x, port.centre.z, port.quay);
    const { money } = trade!;
    expect(run(world, 900, () => roamer.dockedAt === port.id)).toBe(true);
    expect(money - trade!.money).toBeLessThanOrEqual(MOST_DUES * estate!.duesFor(roamer.spec.length) + 1);
    expect(companies!.duesShare(port.id)).toBeLessThanOrEqual(MOST_DUES);
    // Sell everything, and fill the hold again with what is made here.
    for (const l of [...trade!.hold(roamer.id)]) expect(world.sellGoods(roamer.id, l.good, l.tonnes).ok).toBe(true);
    const good = GOODS.findIndex((g) => port.makes.includes(g.id) && !type.refuses.includes(g.id));
    if (good < 0) continue;
    const most = trade!.maxBuy(roamer.id, type, port.id, good);
    expect(most).toBeGreaterThan(0);
    expect(world.buyGoods(roamer.id, good, most).ok).toBe(true);
    expect(trade!.filled(roamer.id, type)).toBeGreaterThan(0.99 * type.capacity);
    for (const c of companies!.list) politics.change(YOU, c.name, -200, 'Everything went wrong');
    run(world, 200);
    expect(world.drainEvents().some((e) => e.type === 'explosion' || e.type === 'incoming')).toBe(false);
    for (const s of world.ships) if (s.foreign) expect(s.foreign.prey).toBe(null);
  }
  expect(world.ships.some((s) => s.foreign?.role === 'navy')).toBe(false);
  expect(world.piracy!.wanted).toBe(0);
  expect(politics.disputes.some((d) => d.kind === 'closed' && d.against === YOU)).toBe(false);
});

it('angry companies start disputes by themselves, but not one you own a quarter of', () => {
  const world = game(1, 1e9);
  const politics = world.politics!;
  const [friend, ...others] = world.companies!.list.map((c) => c.name);
  while (world.companies!.find(friend!)!.mine < 250) expect(world.companies!.buyShares(friend!, 50).ok).toBe(true);
  const met = new Set<string>();
  for (let i = 0; i < 60; i++) {
    for (const n of [friend!, ...others]) politics.change(YOU, n, -100, 'You were unkind');
    run(world, 100);
    for (const d of politics.disputes) if (d.against === YOU) { met.add(d.by); expect(d.kind).not.toBe('closed'); }
  }
  expect(met.size).toBeGreaterThan(0);
  expect(met.has(friend!)).toBe(false);
});

it('a company you control follows your politics', () => {
  const world = game(1, 1e9);
  const { companies } = world;
  const politics = world.politics!;
  const [mine, other] = companies!.list.map((c) => c.name) as [string, string];
  expect(politics.order(mine, other, 0).ok).toBe(false);
  while (companies!.find(mine)!.mine < 501) expect(companies!.buyShares(mine, 51).ok).toBe(true);
  expect(politics.relation(YOU, mine)).toBe(100);
  politics.propose({ kind: 'navy', value: 2 });
  expect(politics.stance(companies!.find(mine)!)).toBeGreaterThan(0);
  politics.vote(false);
  expect(politics.stance(companies!.find(mine)!)).toBeLessThan(0);
  const orders = politics.orders(mine, other);
  expect(politics.order(mine, other, orders.findIndex((o) => o.text.startsWith('Price war'))).ok).toBe(true);
  expect(politics.disputes).toMatchObject([{ kind: 'prices', by: mine, against: other }]);
});

it('companies keep out of harbours that are closed to them', () => {
  const world = game(1);
  const { portId, owner } = harbourOfAnother(world);
  const victim = world.companies!.list.find((c) => c.name !== owner)!;
  quarrel(world, 'closed', owner, victim.name);
  expect(world.politics!.closedTo(victim.name, portId)).toBe(true);
  // Ships already on their way may still come in.
  const under = new Map(world.companies!.ships(victim).map((s) => [s.id, s.foreign!.bound]));
  run(world, 5400, () => {
    for (const s of world.companies!.ships(victim)) {
      const { bound } = s.foreign!;
      if (bound === under.get(s.id)) continue;
      under.set(s.id, bound);
      if (bound !== null) expect(world.politics!.closedTo(victim.name, bound)).toBe(false);
    }
    return false;
  });
});

it('escorts under an agreement with you mind only their own ships', () => {
  const world = game(1);
  const politics = world.politics!;
  const victim = world.traffic!.merchants()[0]!;
  const company = world.companies!.list.find((c) => c.name !== victim.foreign!.company)!;
  const ward = world.companies!.merchants(company)[0]!;
  const raider = world.addShip(shipClass('frigate').spec, 3000, 2500, 0);
  const guard = world.addShip(shipClass('patrol').spec, 3800, 2500, 0);
  guard.foreign = { ...ward.foreign!, role: 'escort', cargo: [], prey: null };
  politics.change(YOU, company.name, 100, 'You helped');
  politics.agree(company.name, 'escorts');
  world.piracy!.onHit(raider, victim);
  expect(guard.foreign.prey).toBe(null);
  politics.agreements = [];
  world.piracy!.onHit(raider, victim);
  expect(guard.foreign.prey).toBe(raider.id);
});

it('saving and loading changes nothing, and games from before politics still open', () => {
  const world = game(4);
  run(world, 4000);
  const text = saveGame(world);
  const again = loadGame(text);
  again.coarse = true;
  again.focusId = world.focusId;
  run(world, 1500);
  run(again, 1500);
  expect(again.politics!.save()).toEqual(world.politics!.save());
  expect(again.companies!.save()).toEqual(world.companies!.save());

  const old = JSON.parse(text) as Record<string, unknown> & { companies: { list: { books: Record<string, number> }[] } };
  old.version = 9;
  delete old.politics;
  for (const c of old.companies.list) delete c.books.politics;
  const opened = loadGame(JSON.stringify(old));
  opened.coarse = true;
  run(opened, 2400);
  expect(opened.politics!.session.at).toBeGreaterThan(opened.time);
  for (const c of opened.companies!.list) expect(Number.isFinite(c.money)).toBe(true);
});
