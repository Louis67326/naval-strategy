import { bulkIn, trades } from './catalog';
import { CONTROL_AT, VOTE_AT, type Company } from './companies';
import { PLANTS } from './estate';
import { GOODS, goodIndex } from './market';
import { clamp } from './math';
import type { Ship } from './ship';
import { armed } from './shipSpec';
import { moneyText, type Result } from './trade';
import type { World } from './world';

/** The player, among the companies. */
export const YOU = 'You';

export type Deal = 'dues' | 'prices' | 'escorts' | 'alliance';
export const DEALS: readonly Deal[] = ['dues', 'prices', 'escorts', 'alliance'];
/** How good relations must be, and what it costs as a share of what the company is worth. */
export const TERMS: Record<Deal, { name: string; text: string; needs: number; cost: number }> = {
  dues: { name: 'Lower dues', text: 'Half the harbour dues, both ways.', needs: 0, cost: 0.003 },
  prices: { name: 'Price deal', text: '4% more for what each sells where the other has property.', needs: 20, cost: 0.008 },
  escorts: { name: 'Quiet deal', text: 'It tells the navy little: attacks on its ships make you only half as wanted.', needs: 30, cost: 0.005 },
  alliance: { name: 'Alliance', text: 'All three agreements, no disputes, and it votes with you in the council.', needs: 60, cost: 0.02 },
};
export interface Agreement { id: number; kind: Deal; a: string; b: string; until: number }

export type Quarrel = 'dues' | 'prices' | 'boycott' | 'closed';
export const QUARRELS: Record<Quarrel, { name: string; text: string }> = {
  dues: { name: 'Higher dues', text: 'pays double in its harbours' },
  prices: { name: 'Price war', text: 'gets 6% less for its goods where the other trades' },
  boycott: { name: 'Boycott', text: 'earns a quarter less with its factories' },
  closed: { name: 'Closed harbours', text: 'may not use its harbours' },
};
export interface Dispute { id: number; kind: Quarrel; by: string; against: string; until: number; /** Whom the player has backed. */ backed: string | null }

export type Motion =
  | { kind: 'duty'; value: number } | { kind: 'navy'; value: number } | { kind: 'fines'; value: number } | { kind: 'dues'; value: number }
  | { kind: 'subsidy'; good: number };
export interface Laws {
  /** Share of every cargo landed by companies that goes to the navy. */
  duty: number;
  /** 0 is a small navy, 1 the usual and 2 a large one. */
  navy: number;
  /** Fines and harbour dues against the usual. */
  fines: number;
  dues: number;
  subsidy: { good: number; until: number } | null;
}
export interface Session { at: number; motion: Motion | null; by: string; mine: boolean | null; /** Votes promised to the player. */ won: Record<string, boolean> }

export type Contract = {
  id: number; company: string; reward: number; taken: boolean; until: number; lasts: number;
} & (
  | { kind: 'delivery'; good: number; tonnes: number; left: number; portId: number }
  | { kind: 'escort'; shipId: number; sailed: number; guarded: number });
/** Without what the service itself fills in. */
type Fresh<T> = T extends unknown ? Omit<T, 'id' | 'taken'> : never;

export interface News { time: number; text: string }
export interface Reason { time: number; text: string; change: number }
export interface PoliticsState {
  relations: Record<string, number>; reasons: Record<string, Reason[]>; agreements: Agreement[]; disputes: Dispute[];
  laws: Laws; session: Session; contracts: Contract[]; log: News[]; meetAt: number; offerAt: number; troubleAt: number; told: string[]; last: string;
}

const HOUR = 3600;
const DEAL_TIME = 3 * HOUR;
const QUARREL_TIME = 2 * HOUR;
/** Relations as bad as this lead to disputes. */
const SOUR = -40;
const DEAL_BONUS = 0.04;
const WAR_LOSS = 0.06;
const SUBSIDY = 0.05;
const SUBSIDY_TIME = 2 * HOUR;
const BOYCOTT = 0.25;
/** Nobody ever pays more than this many times the usual dues. */
export const MOST_DUES = 2;
/** The council's business is known this long before it meets. */
const NOTICE = 1800;
const MEET_EVERY = 600;
const OFFER_EVERY = 700;
const OFFER_TIME = 2400;
const MOST_OFFERS = 3;
const MOST_TAKEN = 3;
const TROUBLE_EVERY = 3000;
const BREAKDOWN = 2400;
const LOG_LENGTH = 40;
/** A company's news moves its price by no more than this. */
const STIR = 0.02;

const ok = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const keyOf = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
const round = (n: number, to: number): number => Math.max(to, Math.round(n / to) * to);
const goodName = (good: number): string => GOODS[good]!.name.toLowerCase();

export const relationWord = (r: number): string => (r <= -60 ? 'Hostile' : r <= -20 ? 'Cold' : r < 20 ? 'Neutral' : r < 60 ? 'Friendly' : 'Close');

/** What a motion would do, in words. */
export function motionText(m: Motion): string {
  if (m.kind === 'duty') return `Duty on cargo landed by companies: ${Math.round(m.value * 100)}%`;
  if (m.kind === 'navy') return ['A smaller navy', 'A navy of the usual size', 'A larger navy'][m.value]!;
  if (m.kind === 'fines') return m.value < 1 ? 'Fines for piracy cut by half' : m.value > 1 ? 'Fines for piracy raised by half' : 'The usual fines for piracy';
  if (m.kind === 'dues') return m.value < 1 ? 'Harbour dues cut by half' : m.value > 1 ? 'Harbour dues raised by half' : 'The usual harbour dues';
  return `${Math.round(SUBSIDY * 100)}% extra for everyone who sells ${goodName(m.good)}, for two hours, paid from the navy's money`;
}

/**
 * Relations between the companies and with the player, and what follows from them. Quarrels are settled with money,
 * harbour dues and votes. Nothing here can attack anyone or close a harbour to the player.
 */
export class Politics {
  private relations: Record<string, number> = {};
  private reasons: Record<string, Reason[]> = {};
  agreements: Agreement[] = [];
  disputes: Dispute[] = [];
  laws: Laws = { duty: 0.1, navy: 1, fines: 1, dues: 1, subsidy: null };
  session: Session = { at: HOUR, motion: null, by: '', mine: null, won: {} };
  contracts: Contract[] = [];
  /** What has happened, newest first. */
  log: News[] = [];
  private meetAt = MEET_EVERY;
  private offerAt = 300;
  private troubleAt = 1.5 * HOUR;
  private told: string[] = [];
  /** What the council talked about last. Companies do not bring it up twice running. */
  private last = '';

  constructor(private readonly world: World) { world.trade!.politics = this; }

  save(): PoliticsState {
    const { relations, reasons, agreements, disputes, laws, session, contracts, log, meetAt, offerAt, troubleAt, told, last } = this;
    return copy({ relations, reasons, agreements, disputes, laws, session, contracts, log, meetAt, offerAt, troubleAt, told, last });
  }
  restore(s: PoliticsState): void { Object.assign(this, copy(s)); }
  /** A game from before there were politics: everything begins from now. */
  begin(): void {
    const { time } = this.world;
    this.session.at = time + HOUR;
    this.meetAt = time + MEET_EVERY;
    this.offerAt = time + 300;
    this.troubleAt = time + 1.5 * HOUR;
  }

  private get companies() { return this.world.companies!; }
  private controls(name: string): boolean { const c = this.companies.find(name); return !!c && this.companies.controls(c); }

  // ---- News ---------------------------------------------------------------------------

  /** Something worth reading about. What concerns the player is also announced. `stir` moves the company's shares. */
  note(text: string, options: { tell?: boolean; company?: string; stir?: number } = {}): void {
    const c = options.company && options.stir ? this.companies.find(options.company) : undefined;
    let full = text;
    if (c) {
      const stir = clamp(options.stir!, -STIR, STIR);
      c.push += stir;
      full += ` Shares in ${c.name} ${stir > 0 ? 'rise' : 'fall'} by ${Math.abs(stir * 100).toFixed(0)}%.`;
    }
    this.log.unshift({ time: this.world.time, text: full });
    this.log.length = Math.min(this.log.length, LOG_LENGTH);
    if (options.tell) this.world.report({ type: 'news', message: text, urgent: false });
  }
  /** Explained once, the first time it comes up. */
  private first(what: string): boolean { if (this.told.includes(what)) return false; this.told.push(what); return true; }

  // ---- Relations --------------------------------------------------------------------------

  /** Where things settle when nothing happens: some characters do not get on. */
  private usual(a: string, b: string): number {
    const [x, y] = [this.companies.find(a)?.character, this.companies.find(b)?.character];
    if (!x || !y) return 0;
    const pair = [x, y].sort().join();
    return { 'bold,careful': -25, 'bold,rival': -15, 'builder,careful': 25, 'careful,rival': -5, 'builder,rival': 0, 'bold,builder': 10 }[pair] ?? 0;
  }
  /** From -100, hostile, to 100, as close as can be. */
  relation(a: string, b: string): number {
    if (a === b) return 100;
    if (a === YOU && this.controls(b) || b === YOU && this.controls(a)) return 100;
    return this.relations[keyOf(a, b)] ?? this.usual(a, b);
  }
  why(a: string, b: string): readonly Reason[] { return this.reasons[keyOf(a, b)] ?? []; }

  /** Every change has a reason that can be read. */
  change(a: string, b: string, by: number, text: string): void {
    if (a === b || !by || [a, b].some((n) => n !== YOU && !this.companies.find(n))) return;
    const key = keyOf(a, b);
    const before = this.relations[key] ?? this.usual(a, b);
    const after = clamp(before + by, -100, 100);
    this.relations[key] = after;
    const list = (this.reasons[key] ??= []);
    const same = list.find((r) => r.text === text && this.world.time - r.time < 900);
    if (same) same.change += by; else list.unshift({ time: this.world.time, text, change: by });
    list.length = Math.min(list.length, 6);
    if (a !== YOU && b !== YOU) return;
    const other = a === YOU ? b : a;
    if (!this.controls(other) && relationWord(before) !== relationWord(after)) this.note(`Relations with ${other} are now ${relationWord(after).toLowerCase()}: ${text.toLowerCase().replace(/^you /, 'you ')}.`, { tell: true });
  }

  private alliesOf(name: string): string[] {
    return this.agreements.filter((g) => g.kind === 'alliance' && (g.a === name || g.b === name)).map((g) => (g.a === name ? g.b : g.a));
  }

  /** The player has done a company harm. Its friends mind as well. */
  wronged(company: string, amount: number, text: string): void {
    for (const c of this.companies.list) {
      if (c.name === company) this.change(YOU, c.name, -30 * amount, text);
      else this.change(YOU, c.name, -30 * amount * (this.alliesOf(company).includes(c.name) ? 0.5 : 0.15), this.companies.find(company) ? `You attacked ${company}` : 'You attacked others');
    }
    if (amount < 0.2) return;
    for (const g of this.agreements.filter((x) => this.between(x, YOU, company))) {
      this.agreements.splice(this.agreements.indexOf(g), 1);
      this.note(`${company} has ended its agreement with you (${TERMS[g.kind].name.toLowerCase()}).`, { tell: true });
    }
  }

  gift(name: string, amount: number): Result {
    const c = this.companies.find(name);
    const { trade } = this.world;
    if (!c) return fail('That company is gone.');
    if (amount <= 0 || amount > trade!.money) return fail('You cannot afford that.');
    const before = this.relation(YOU, name);
    trade!.money -= amount;
    this.companies.charge(name, 'politics', -amount);
    this.change(YOU, name, (40 * amount) / (amount + 0.02 * this.companies.value(c)) * (1 - Math.max(0, before) / 100), 'You sent a gift');
    return ok(`${name} thanks you. Relations are ${relationWord(this.relation(YOU, name)).toLowerCase()}.`);
  }

  // ---- Agreements -----------------------------------------------------------------------------

  private between(g: { a: string; b: string }, a: string, b: string): boolean { return g.a === a && g.b === b || g.a === b && g.b === a; }
  has(kind: Deal, a: string, b: string): boolean {
    return this.agreements.some((g) => (g.kind === kind || g.kind === 'alliance') && this.between(g, a, b));
  }
  private disputed(a: string, b: string): Dispute | undefined { return this.disputes.find((d) => this.between({ a: d.by, b: d.against }, a, b)); }

  price(name: string, kind: Deal): number {
    const c = this.companies.find(name)!;
    return round(this.companies.value(c) * TERMS[kind].cost * (1.5 - this.relation(YOU, name) / 100), 1000);
  }
  /** Why a company will not sign, or null if it will. */
  refusal(name: string, kind: Deal): string | null {
    if (!this.companies.find(name)) return 'That company is gone.';
    if (this.has(kind, YOU, name)) return 'Signed already';
    if (this.relation(YOU, name) < TERMS[kind].needs) return TERMS[kind].needs > 0 ? `Only for a ${relationWord(TERMS[kind].needs).toLowerCase()} partner (relations of ${TERMS[kind].needs} or more)` : 'Relations are too bad';
    return null;
  }
  agree(name: string, kind: Deal): Result {
    const no = this.refusal(name, kind);
    if (no) return fail(no);
    const cost = this.price(name, kind);
    if (cost > this.world.trade!.money) return fail('You cannot afford that.');
    this.world.trade!.money -= cost;
    this.companies.charge(name, 'politics', -cost);
    this.sign(kind, YOU, name);
    return ok(`${name} has signed: ${TERMS[kind].name.toLowerCase()} for three hours.`);
  }
  private sign(kind: Deal, a: string, b: string): void {
    // Signing anything also settles whatever they were fighting over.
    this.disputes = this.disputes.filter((d) => !this.between({ a: d.by, b: d.against }, a, b));
    if (kind === 'alliance') this.agreements = this.agreements.filter((g) => !this.between(g, a, b));
    this.agreements.push({ id: this.world.takeId(), kind, a, b, until: this.world.time + DEAL_TIME });
    this.change(a, b, 5, 'An agreement was signed');
    this.note(`${a} and ${b === YOU ? 'you' : b} have signed an agreement: ${TERMS[kind].name.toLowerCase()}.`, { company: b === YOU ? a : b, stir: 0.02 });
  }

  // ---- Disputes ---------------------------------------------------------------------------------

  private possible(by: string, against: string): Quarrel[] {
    const { estate } = this.world;
    const harbours = estate!.harboursOf(by).length > 0;
    const plants = against === YOU ? estate!.plants.some((p) => p.mine) : estate!.plants.some((p) => p.owner === against);
    // A harbour is never closed to the player.
    return [harbours && 'dues', 'prices', plants && 'boycott', harbours && against !== YOU && 'closed'].filter(Boolean) as Quarrel[];
  }
  private quarrel(kind: Quarrel, by: string, against: string): void {
    this.disputes.push({ id: this.world.takeId(), kind, by, against, until: this.world.time + QUARREL_TIME, backed: null });
    this.agreements = this.agreements.filter((g) => !this.between(g, by, against));
    const whom = against === YOU ? 'you' : against;
    const what = kind === 'closed' ? `has closed its harbours to ${whom}` : kind === 'boycott' ? `is boycotting ${against === YOU ? 'your' : `${against}'s`} factories`
      : kind === 'prices' ? `has begun a price war against ${whom}` : `has doubled its harbour dues for ${whom}`;
    this.note(`${by} ${what}.${against === YOU ? ' You can settle it under Companies on the fleet map.' : ''}`, { tell: against === YOU, company: against === YOU ? by : against, stir: -0.02 });
  }
  settlePrice(d: Dispute): number {
    const c = this.companies.find(d.by)!;
    return round(this.companies.value(c) * 0.006 * (1 - this.relation(YOU, d.by) / 100), 1000);
  }
  settle(id: number): Result {
    const d = this.disputes.find((x) => x.id === id && x.against === YOU);
    if (!d) return fail('That is over already.');
    const cost = this.settlePrice(d);
    if (cost > this.world.trade!.money) return fail('You cannot afford that.');
    this.world.trade!.money -= cost;
    this.companies.charge(d.by, 'politics', -cost);
    this.disputes.splice(this.disputes.indexOf(d), 1);
    this.change(YOU, d.by, Math.max(20, -15 - this.relation(YOU, d.by)), 'You settled the dispute');
    return ok(`The dispute with ${d.by} is settled.`);
  }
  /** Take a side between two companies. Whoever has your help wins when it ends. */
  back(id: number, side: string): Result {
    const d = this.disputes.find((x) => x.id === id);
    if (!d || d.against === YOU || ![d.by, d.against].includes(side)) return fail('That is over already.');
    if (d.backed) return fail(`You are on the side of ${d.backed} already.`);
    const other = side === d.by ? d.against : d.by;
    d.backed = side;
    this.change(YOU, side, 15, `You took its side against ${other}`);
    this.change(YOU, other, -20, `You took the side of ${side}`);
    return ok(`You back ${side} against ${other}.`);
  }
  private end(d: Dispute): void {
    this.disputes.splice(this.disputes.indexOf(d), 1);
    this.change(d.by, d.against, 20, 'They made up after a dispute');
    if (!d.backed) { this.note(d.against === YOU ? `${d.by} has ended its dispute with you.` : `${d.by} and ${d.against} have ended their dispute.`, { tell: d.against === YOU, company: d.by, stir: 0.01 }); return; }
    const loser = d.backed === d.by ? d.against : d.by;
    const c = this.companies.find(loser)!;
    const cost = Math.round(Math.min(0.01 * this.companies.value(c), Math.max(0, c.money)));
    this.companies.charge(loser, 'politics', cost);
    this.companies.charge(d.backed, 'politics', -cost);
    this.change(YOU, d.backed, 10, `You helped it win against ${loser}`);
    this.note(`With your help ${d.backed} has won its dispute with ${loser}, which pays ${moneyText(cost)}.`, { tell: true, company: d.backed, stir: 0.02 });
  }

  /** What the owner of more than half of a company may order it to do to another. */
  orders(name: string, other: string): { text: string; act: () => Result }[] {
    const d = this.disputed(name, other);
    const done = (message: string): Result => ok(message);
    if (d) return d.by === name ? [{ text: `End the dispute with ${other}`, act: () => { this.disputes.splice(this.disputes.indexOf(d), 1); this.change(name, other, 15, 'The dispute was called off'); return done(`${name} has ended the dispute.`); } }] : [];
    const r = this.relation(name, other);
    return [
      ...DEALS.filter((k) => !this.has(k, name, other) && r >= TERMS[k].needs).map((k) => ({ text: `${TERMS[k].name} with ${other}`, act: () => { this.sign(k, name, other); return done(`${name} and ${other} have signed.`); } })),
      ...this.possible(name, other).map((k) => ({ text: `${QUARRELS[k].name} against ${other}`, act: () => { this.quarrel(k, name, other); this.change(name, other, -25, 'A dispute was begun'); return done(`${name} has begun a dispute with ${other}.`); } })),
    ];
  }
  order(name: string, other: string, index: number): Result {
    if (!this.controls(name)) return fail('You need more than half of the shares.');
    if (!this.companies.find(other) || this.controls(other)) return fail('That is no longer possible.');
    return this.orders(name, other)[index]?.act() ?? fail('That is no longer possible.');
  }

  // ---- What it all does to business ------------------------------------------------------------------

  /** Harbour dues against the usual, never more than double. */
  dues(payer: string, owner: string): number {
    let f = this.laws.dues * (1 - 0.3 * (this.relation(payer, owner) / 100));
    if (this.has('dues', payer, owner)) f *= 0.5;
    if (this.disputes.some((d) => d.kind === 'dues' && d.by === owner && d.against === payer)) f *= 2;
    return Math.min(MOST_DUES, f);
  }
  /** What a company asks for property, against its price. */
  premium(owner: string): number { const r = this.relation(YOU, owner); return 1.25 - (r > 0 ? r / 1000 : r / 400); }
  /** Share of their income that a party's factories keep. */
  plantShare(party: string): number { return this.disputes.some((d) => d.kind === 'boycott' && d.against === party) ? 1 - BOYCOTT : 1; }
  /** Closed to this company. Never asked about the player. */
  closedTo(company: string, portId: number): boolean {
    const owner = this.world.estate!.harbourOwner(portId);
    return owner !== null && this.disputes.some((d) => d.kind === 'closed' && d.by === owner && d.against === company);
  }
  private present(party: string, portId: number): boolean {
    const { estate } = this.world;
    return party === YOU ? estate!.ownsHarbour(portId) || estate!.plants.some((p) => p.mine && p.portId === portId)
      : estate!.harbourOwner(portId) === party || estate!.plants.some((p) => p.owner === party && p.portId === portId);
  }
  /** Added to what goods bring, apart from any subsidy. */
  private favour(seller: string, portId: number, value: number): number {
    const others = [YOU, ...this.companies.list.map((c) => c.name)].filter((n) => n !== seller && this.present(n, portId));
    const deal = others.some((n) => this.has('prices', seller, n));
    const war = this.disputes.some((d) => d.kind === 'prices' && (d.by === seller && others.includes(d.against) || d.against === seller && others.includes(d.by)));
    return value * ((deal ? DEAL_BONUS : 0) - (war ? WAR_LOSS : 0));
  }
  private subsidy(good: number, value: number): number {
    const s = this.laws.subsidy;
    return s && s.good === good && s.until > this.world.time ? Math.min(SUBSIDY * value, this.world.navy!.money) : 0;
  }
  /** What agreements, disputes and the council add to a sale or take from it. */
  extra(seller: string, portId: number, good: number, value: number): number {
    return Math.round(this.favour(seller, portId, value) + this.subsidy(good, value));
  }
  /** Goods have been sold: the council pays its part. Selling just ahead of someone else's ship is noticed. */
  sold(seller: string, portId: number, good: number, tonnes: number, value: number): void {
    this.world.navy!.burn(this.subsidy(good, value));
    if (seller !== YOU) return;
    for (const s of this.world.traffic!.merchants()) {
      const lot = s.foreign!.bound === portId && s.foreign!.cargo.find((l) => l.good === good);
      if (lot && tonnes > 0.3 * lot.tonnes) this.change(YOU, s.foreign!.company, -2, `You sold ${goodName(good)} at ${this.world.land!.ports[portId]!.name} ahead of its ship`);
    }
  }

  // ---- The council ------------------------------------------------------------------------------------

  /** What everything the player has is worth. Votes go by size. */
  get wealth(): number {
    const { trade, estate, land, mine } = this.world;
    let total = trade!.money;
    for (const s of mine) total += 0.9 * this.world.classOf(s).price;
    for (const p of estate!.plants) if (p.mine) total += 0.9 * PLANTS[p.kind].price;
    for (const port of land!.ports) if (estate!.ownsHarbour(port.id)) total += 0.9 * estate!.harbourPrice(port);
    land!.islands.forEach((_, i) => { if (estate!.ownsIsland(i)) total += 0.9 * estate!.islandPrice(i); });
    for (const c of this.companies.list) if (c.mine) total += this.companies.worthOf(c, c.mine);
    return total;
  }

  /** Everything the council could decide that is not already so. */
  motions(): Motion[] {
    const l = this.laws;
    return [
      ...[0.05, 0.1, 0.15].filter((v) => v !== l.duty).map((value) => ({ kind: 'duty' as const, value })),
      ...[0, 1, 2].filter((v) => v !== l.navy).map((value) => ({ kind: 'navy' as const, value })),
      ...[0.5, 1, 1.5].filter((v) => v !== l.fines).map((value) => ({ kind: 'fines' as const, value })),
      ...[0.5, 1, 1.5].filter((v) => v !== l.dues).map((value) => ({ kind: 'dues' as const, value })),
      ...GOODS.flatMap((_, good) => (l.subsidy?.good === good ? [] : [{ kind: 'subsidy' as const, good }])),
    ];
  }

  /** How much a company wants this, from what it has to gain. */
  private gain(c: Company, m: Motion): number {
    const l = this.laws;
    const likesNavy = { careful: 1, builder: 0.3, bold: -0.8, rival: -0.4 }[c.character];
    const robbed = (c.lastHour?.robbery ?? 0) + c.books.robbery - c.mark.robbery < 0 ? 1.5 : 0;
    if (m.kind === 'duty') return 25 * (l.duty - m.value) + 15 * (m.value - l.duty) * (likesNavy + robbed);
    if (m.kind === 'navy') return (m.value - l.navy) * (likesNavy + robbed);
    if (m.kind === 'fines') return 2 * (m.value - l.fines) * (robbed - this.relation(YOU, c.name) / 50 + likesNavy / 2);
    if (m.kind === 'dues') return 2 * (m.value - l.dues) * (1.2 * this.companies.harbours(c).length - 1);
    const makes = this.companies.plants(c).some((p) => PLANTS[p.kind].makes === GOODS[m.good]!.id);
    const carries = this.companies.merchants(c).some((s) => s.foreign!.cargo.some((x) => x.good === m.good));
    return (makes ? 1 : 0) + (carries ? 0.6 : 0) - 0.3;
  }
  /** Above zero it votes yes. */
  stance(c: Company): number {
    const { motion, by, mine, won } = this.session;
    if (!motion) return 0;
    if (c.name in won) return won[c.name] ? 5 : -5;
    if (mine !== null && (this.companies.controls(c) || this.has('alliance', YOU, c.name))) return mine ? 5 : -5;
    return c.name === by ? 5 : this.gain(c, motion) + (by ? this.relation(c.name, by) / 100 : 0);
  }
  weight(name: string): number { const c = this.companies.find(name); return name === YOU ? this.wealth : c ? this.companies.value(c) : 0; }
  /** The votes as they stand now. */
  count(): { yes: number; no: number } {
    const votes = this.companies.list.map((c) => [this.companies.value(c), this.stance(c) > 0] as const);
    if (this.session.mine !== null) votes.push([this.wealth, this.session.mine]);
    const all = (side: boolean): number => votes.reduce((a, [w, v]) => a + (v === side ? w : 0), 0);
    return { yes: all(true), no: all(false) };
  }

  vote(yes: boolean): Result {
    if (!this.session.motion) return fail('There is nothing to vote on yet.');
    this.session.mine = yes;
    return ok(`You will vote ${yes ? 'yes' : 'no'}.`);
  }
  propose(motion: Motion): Result {
    const s = this.session;
    if (Object.keys(s.won).length) return fail('You have bought votes for this already.');
    if (s.motion && s.by !== YOU) return fail('The council has its business already. Propose it after the next meeting.');
    Object.assign(s, { motion: copy(motion), by: YOU, mine: true, won: {} });
    return ok('Your motion is before the council.');
  }
  /** What a company wants for voting with the player, or null if it will not sell its vote. */
  votePrice(c: Company): number | null {
    const r = this.relation(YOU, c.name);
    const against = this.session.mine === null ? 0 : Math.max(0, this.session.mine ? -this.stance(c) : this.stance(c));
    return r < SOUR || c.name === this.session.by ? null : round(this.companies.value(c) * 0.003 * (1 + against) * (1.4 - r / 100), 1000);
  }
  winVote(name: string): Result {
    const c = this.companies.find(name);
    const { mine, motion, won } = this.session;
    if (!c || !motion || mine === null) return fail('Decide how you vote first.');
    const cost = this.votePrice(c);
    if (cost === null) return fail(`${name} will not sell its vote.`);
    if (cost > this.world.trade!.money) return fail('You cannot afford that.');
    this.world.trade!.money -= cost;
    this.companies.charge(name, 'politics', -cost);
    won[name] = mine;
    return ok(`${name} will vote ${mine ? 'yes' : 'no'}.`);
  }

  private stepCouncil(): void {
    const { rng, time } = this.world;
    const s = this.session;
    if (!s.motion && time >= s.at - NOTICE && this.companies.list.length) {
      const c = this.companies.list[Math.floor(rng.next() * this.companies.list.length)]!;
      const best = this.motions().filter((m) => JSON.stringify(m) !== this.last).map((m) => ({ m, gain: this.gain(c, m) + 0.8 * rng.next() })).sort((a, b) => b.gain - a.gain)[0]!;
      Object.assign(s, { motion: best.m, by: c.name, mine: null, won: {} });
      this.note(`The council meets in ${Math.ceil((s.at - time) / 60)} minutes. ${c.name} proposes: ${motionText(best.m)}.`, { tell: true });
    }
    if (time < s.at) return;
    const { motion } = s;
    if (motion) {
      this.last = JSON.stringify(motion);
      const { yes, no } = this.count();
      const passed = yes > no;
      if (passed) this.enact(motion);
      if (s.mine !== null) for (const c of this.companies.list) {
        const stance = this.stance(c);
        if (Math.abs(stance) < 5 && Math.abs(stance) > 0.5) this.change(YOU, c.name, stance > 0 === s.mine ? 3 : -3, stance > 0 === s.mine ? 'You voted with it' : 'You voted against it');
      }
      this.note(`The council has ${passed ? 'agreed' : 'refused'}: ${motionText(motion)}.`, { tell: true });
    }
    this.session = { at: time + HOUR, motion: null, by: '', mine: null, won: {} };
  }
  private enact(m: Motion): void {
    if (m.kind === 'subsidy') this.laws.subsidy = { good: m.good, until: this.world.time + SUBSIDY_TIME };
    else this.laws[m.kind] = m.value;
  }

  // ---- Contracts -----------------------------------------------------------------------------------------

  contractText(c: Contract): string {
    if (c.kind === 'escort') return `Escort ${this.world.ships.find((s) => s.id === c.shipId)?.name ?? 'its ship'} safely into port with a warship.`;
    const port = this.world.land!.ports[c.portId]!.name;
    return `Bring ${c.left.toLocaleString('en-US')} t of ${goodName(c.good)} to ${port}, from another harbour.`;
  }

  private offer(): void {
    const { world } = this;
    const { rng } = world;
    const willing = this.companies.list.filter((c) => this.relation(YOU, c.name) > SOUR && !this.disputed(YOU, c.name) && c.money > 200_000);
    if (!willing.length || this.contracts.filter((c) => !c.taken).length >= MOST_OFFERS) return;
    const c = willing[Math.floor(rng.next() * willing.length)]!;
    const kindness = 1 + this.relation(YOU, c.name) / 500;
    const add = (made: Fresh<Contract>): void => {
      this.contracts.push({ ...made, id: world.takeId(), taken: false } as Contract);
      if (this.first('contract')) world.report({ type: 'news', message: `${c.name} offers you a contract. See Contracts on the map.`, urgent: false });
    };
    const ships = this.companies.merchants(c).filter((s) => !world.traffic!.guarded(s) && !this.contracts.some((x) => x.kind === 'escort' && x.shipId === s.id));
    if (rng.next() < 0.35 && ships.length && world.mine.some((s) => armed(s.spec) && !s.spec.submarine)) {
      const ship = ships[Math.floor(rng.next() * ships.length)]!;
      const worth = world.classOf(ship).price + ship.foreign!.cargo.reduce((a, l) => a + l.paid, 0);
      add({ kind: 'escort', company: c.name, shipId: ship.id, sailed: 0, guarded: 0, reward: round((20_000 + 0.02 * worth) * kindness, 1000), until: world.time + OFFER_TIME, lasts: 4200 });
      return;
    }
    // Something the player can carry, to a harbour that wants it and does not make it.
    const own = world.mine.filter((s) => trades(world.classOf(s)) && world.classOf(s).capacity > 0);
    const ship = own[Math.floor(rng.next() * own.length)];
    if (!ship) return;
    const type = world.classOf(ship);
    const { ports } = world.land!;
    const choices = ports.filter((p) => p.maxLength >= type.spec.length).flatMap((p) => p.needs.filter((g) => !type.refuses.includes(g) && !GOODS[goodIndex(g)]!.spoils && ports.some((q) => q !== p && q.makes.includes(g)))
      .map((g) => ({ portId: p.id, good: goodIndex(g) })));
    const pick = choices[Math.floor(rng.next() * choices.length)];
    if (!pick) return;
    const price = world.trade!.markets[pick.portId]!.quote(pick.good).sell;
    const most = Math.min(0.03 * this.companies.value(c), 0.5 * c.money) / price;
    const tonnes = Math.floor(Math.min(most, (rng.range(0.5, 1) * type.capacity) / bulkIn(type, pick.good)) / 10) * 10;
    if (tonnes < 50) return;
    add({ kind: 'delivery', company: c.name, ...pick, tonnes, left: tonnes, reward: round(tonnes * price * 1.25 * kindness, 1000), until: world.time + OFFER_TIME, lasts: 5400 });
  }

  accept(id: number): Result {
    const c = this.contracts.find((x) => x.id === id && !x.taken);
    if (!c) return fail('That offer is gone.');
    if (this.contracts.filter((x) => x.taken).length >= MOST_TAKEN) return fail(`You can have ${MOST_TAKEN} contracts at a time.`);
    c.taken = true;
    c.until = this.world.time + c.lasts;
    for (const s of this.world.mine) this.deliver(s);
    return ok(`You have a contract with ${c.company}. Time left: ${Math.round(c.lasts / 60)} minutes.`);
  }

  /** A ship of the player's is in port: whatever is under contract here is handed over. */
  deliver(ship: Ship): void {
    const portId = ship.dockedAt;
    if (portId === null || ship.foreign || ship.lost) return;
    const { trade, fleet } = this.world;
    for (const c of this.contracts.filter((x) => x.taken)) {
      if (c.kind !== 'delivery' || c.portId !== portId) continue;
      const n = Math.min(c.left, trade!.brought(ship.id, portId, c.good));
      if (n <= 0) continue;
      const pay = Math.round((c.reward * n) / c.tonnes);
      const cost = trade!.handOver(ship.id, c.good, n);
      // The company pays for the goods and sells them on.
      const market = trade!.markets[portId]!;
      this.companies.charge(c.company, 'politics', pay);
      this.companies.charge(c.company, 'cargo', -market.valueOf(c.good, n));
      market.add(c.good, n);
      trade!.money += pay;
      fleet!.record(ship, pay - cost);
      c.left -= n;
      this.world.report({ type: 'news', message: `${ship.name} has delivered ${n.toLocaleString('en-US')} t of ${goodName(c.good)} for ${c.company}: ${moneyText(pay)}.${c.left ? ` ${c.left.toLocaleString('en-US')} t to go.` : ''}`, urgent: false });
      if (!c.left) this.fulfil(c);
    }
  }
  /** The contract is over. Warships guarding the ship are free again. */
  private close(c: Contract): void {
    this.contracts.splice(this.contracts.indexOf(c), 1);
    if (c.kind === 'escort') for (const s of this.world.fleet!.escortsOf({ kind: 'ship', id: c.shipId })) if (!s.foreign) this.world.fleet!.release(s);
  }
  private fulfil(c: Contract): void {
    this.close(c);
    this.change(YOU, c.company, 12, 'You kept a contract');
    this.note(`You have kept your contract with ${c.company}.`);
  }
  private broken(c: Contract, text: string): void {
    this.close(c);
    this.change(YOU, c.company, -15, 'You broke a contract');
    this.note(text, { tell: true });
  }

  private stepContracts(dt: number): void {
    const { world } = this;
    for (const c of [...this.contracts]) {
      if (!this.companies.find(c.company)) { this.contracts.splice(this.contracts.indexOf(c), 1); continue; }
      if (c.kind === 'escort') {
        const ship = world.ships.find((s) => s.id === c.shipId);
        if (!ship || ship.lost || ship.foreign?.company !== c.company) {
          // Lost or stolen is the escort's fault. Sold is not.
          if (c.taken && ship) this.broken(c, `The ship you were to escort for ${c.company} is lost.`);
          else {
            if (c.taken) this.note(`${c.company} has sold the ship you were to escort. The contract is off.`, { tell: true });
            this.close(c);
          }
          continue;
        }
        if (c.taken && ship.dockedAt === null) {
          c.sailed += dt;
          if (world.mine.some((s) => armed(s.spec) && !s.lost && Math.hypot(s.position.x - ship.position.x, s.position.z - ship.position.z) < 2500)) c.guarded += dt;
        } else if (c.taken && c.sailed > 0) {
          // A voyage watched over for most of the way, and not just the last of it.
          if (c.sailed > 240 && c.guarded > 0.6 * c.sailed) {
            this.companies.charge(c.company, 'politics', c.reward);
            world.trade!.money += c.reward;
            world.report({ type: 'news', message: `${ship.name} is safely in port. ${c.company} has paid you ${moneyText(c.reward)}.`, urgent: false });
            this.fulfil(c);
            continue;
          }
          c.sailed = 0;
          c.guarded = 0;
        }
      }
      if (world.time < c.until) continue;
      if (c.taken) this.broken(c, `Your contract with ${c.company} has run out.`); else this.contracts.splice(this.contracts.indexOf(c), 1);
    }
  }

  // ---- Breakdowns -----------------------------------------------------------------------------------------

  /** Now and then an engine fails at sea. The crew mends it in time, but a tug is quicker. */
  private breakdown(): void {
    const { world } = this;
    const ships = world.traffic!.merchants().filter((s) => s.dockedAt === null && s.destination !== null && !s.foreign!.surrendered && !s.foreign!.broken
      && world.land!.shoreDistance(s.position.x, s.position.z) > 900 && !this.contracts.some((c) => c.kind === 'escort' && c.taken && c.shipId === s.id)
      && !world.mine.some((m) => m.duty?.kind === 'raid' && m.duty.targetId === s.id));
    const ship = ships[Math.floor(world.rng.next() * ships.length)];
    if (!ship) return;
    ship.foreign!.broken = world.time + BREAKDOWN;
    this.note(`The engine of ${ship.name} has failed. ${ship.foreign!.company} will pay ${moneyText(this.rescueFee(ship))} to have it towed into port.`, { tell: world.mine.some((s) => ['tow', 'mend', 'carry'].includes(s.spec.work ?? '')) || this.first('tow') });
  }
  rescueFee(ship: Ship): number { return round(15_000 + 0.03 * this.world.classOf(ship).price, 1000); }
  /** A tug of the player's has brought someone else's ship in. */
  rescued(ship: Ship): void {
    const fee = this.rescueFee(ship);
    const { company } = ship.foreign!;
    if (!this.companies.find(company)) return;
    this.companies.charge(company, 'politics', fee);
    this.world.trade!.money += fee;
    this.change(YOU, company, 25, `You rescued ${ship.name}`);
    this.note(`You rescued ${ship.name}. ${company} has paid you ${moneyText(fee)}.`, { tell: true });
  }

  // ---- Time passes ------------------------------------------------------------------------------------------

  /** The companies look at one another, and at the player. */
  private meet(): void {
    const { world, companies } = this;
    const { rng } = world;
    const names = companies.list.map((c) => c.name);
    names.forEach((a, i) => {
      for (const b of names.slice(i + 1)) {
        const cargo = (n: string) => companies.merchants(companies.find(n)!).flatMap((s) => s.foreign!.cargo.map((l) => ({ good: l.good, to: s.foreign!.bound })));
        const theirs = cargo(b);
        const clash = cargo(a).find((l) => theirs.some((t) => t.good === l.good && t.to === l.to));
        if (clash && clash.to !== null) this.change(a, b, -4, `Both bring ${goodName(clash.good)} to ${world.land!.ports[clash.to]!.name}`);
        if ((companies.find(a)!.holders[b] ?? 0) + (companies.find(b)!.holders[a] ?? 0) >= 100) this.change(a, b, 2, 'One owns shares in the other');
        const talk = rng.range(-9, 9);
        this.change(a, b, talk, talk > 0 ? 'Talks went well' : 'Talks went badly');
        const r = this.relation(a, b);
        // A company run by the player makes no policy of its own.
        if (this.controls(a) || this.controls(b)) continue;
        if (r >= 30 && !this.disputed(a, b) && rng.next() < 0.3) {
          const kinds = (r >= 70 ? ['alliance'] : ['dues', 'prices']).filter((k) => !this.has(k as Deal, a, b)) as Deal[];
          const kind = kinds[Math.floor(rng.next() * kinds.length)];
          if (kind) this.sign(kind, a, b);
        } else if (r <= SOUR + 5 && !this.disputed(a, b) && rng.next() < 0.35) {
          const [by, against] = rng.next() < 0.5 ? [a, b] : [b, a];
          const kinds = this.possible(by, against);
          this.quarrel(kinds[Math.floor(rng.next() * kinds.length)]!, by, against);
        }
      }
    });
    for (const c of companies.list) {
      if (this.relation(YOU, c.name) > SOUR || c.mine >= VOTE_AT || this.disputed(YOU, c.name) || this.has('alliance', YOU, c.name) || rng.next() < 0.5) continue;
      const kinds = this.possible(c.name, YOU);
      this.quarrel(kinds[Math.floor(rng.next() * kinds.length)]!, c.name, YOU);
    }
  }

  /** A large purchase of shares is noticed. */
  bought(c: Company, before: number): void {
    if (c.mine >= CONTROL_AT) {
      this.disputes = this.disputes.filter((d) => !this.between({ a: d.by, b: d.against }, YOU, c.name));
      return;
    }
    if (c.mine >= VOTE_AT) this.disputes = this.disputes.filter((d) => !(d.by === c.name && d.against === YOU));
    for (const step of [100, 250, 400]) if (before < step && c.mine >= step) this.change(YOU, c.name, -5, 'You bought a large part of it');
  }

  /** A company is gone, and everything to do with it. */
  forget(name: string): void {
    for (const key of Object.keys(this.relations)) if (key.split('|').includes(name)) delete this.relations[key];
    for (const key of Object.keys(this.reasons)) if (key.split('|').includes(name)) delete this.reasons[key];
    this.agreements = this.agreements.filter((g) => g.a !== name && g.b !== name);
    this.disputes = this.disputes.filter((d) => d.by !== name && d.against !== name);
    this.contracts = this.contracts.filter((c) => c.company !== name);
    if (this.session.by === name) this.session.by = '';
    delete this.session.won[name];
  }

  /** Once a second. */
  step(dt: number): void {
    const { world } = this;
    const { time } = world;
    if (!world.traffic!.enabled) return;
    if (world.tick % HOUR < 60 * dt) {
      for (const key of Object.keys(this.relations)) { // once a minute, feelings cool
        const [a, b] = key.split('|') as [string, string];
        this.relations[key]! += (this.usual(a, b) - this.relations[key]!) * 0.003;
      }
    }
    this.agreements = this.agreements.filter((g) => {
      if (g.until > time) return true;
      if (g.a === YOU || g.b === YOU) this.note(`Your agreement with ${g.a === YOU ? g.b : g.a} has run out (${TERMS[g.kind].name.toLowerCase()}).`, { tell: true });
      return false;
    });
    for (const d of this.disputes.filter((x) => x.until <= time)) this.end(d);
    if (this.laws.subsidy && this.laws.subsidy.until <= time) this.laws.subsidy = null;
    this.stepContracts(dt);
    if (time >= this.offerAt) { this.offerAt = time + OFFER_EVERY; this.offer(); }
    if (time >= this.troubleAt) { this.troubleAt = time + TROUBLE_EVERY * world.rng.range(0.7, 1.3); this.breakdown(); }
    if (time >= this.meetAt) { this.meetAt = time + MEET_EVERY; this.meet(); }
    this.stepCouncil();
  }
}
