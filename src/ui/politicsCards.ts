import type { Company } from '../sim/companies';
import { DEALS, QUARRELS, TERMS, YOU, motionText, relationWord, type Dispute } from '../sim/politics';
import { GOODS } from '../sim/market';
import { moneyText } from '../sim/trade';
import type { World } from '../sim/world';
import type { Desk } from './desk';
import { choose, fact, make } from './dom';

const minutes = (seconds: number): string => `${Math.max(1, Math.ceil(seconds / 60))} min`;
const left = (seconds: number): string => (seconds < 5400 ? minutes(seconds) : `${(seconds / 3600).toFixed(1)} h`);
const ago = (seconds: number): string => (seconds < 60 ? 'just now' : seconds < 5400 ? `${Math.round(seconds / 60)} min ago` : `${(seconds / 3600).toFixed(1)} h ago`);
const percent = (share: number): string => `${Math.round(share * 100)}%`;
const row = (label: string, text: string): HTMLElement => make('p', {}, make('small', { text: label }), make('b', { text }));
const toneOf = (r: number): string => (r >= 20 ? 'good' : r <= -20 ? 'bad' : '');
const GIFTS = [10_000, 100_000, 1_000_000];

/** Relations between companies, the council, contracts and news. */
export class PoliticsCards {
  constructor(private readonly desk: Desk) {}
  private get world(): World { return this.desk.world; }

  relationText(c: Company): string {
    return this.world.companies!.controls(c) ? 'You are in charge' : `${relationWord(this.world.politics!.relation(YOU, c.name))} towards you`;
  }

  /** What is going on with one company. */
  relations(c: Company): HTMLElement[] {
    const { world, desk } = this;
    const politics = world.politics!;
    const { money } = world.trade!;
    const { name } = c;
    const mine = world.companies!.controls(c);
    const out: HTMLElement[] = [];
    if (!mine) {
      const r = politics.relation(YOU, name);
      out.push(make('h3', { text: 'You and this company' }), fact('Relations', `${relationWord(r)}, ${Math.round(r) || 0}`, toneOf(r)));
      const why = politics.why(YOU, name);
      if (why.length) {
        out.push(make('div', { class: 'why' }, ...why.slice(0, 4).map((w) => make('p', {},
          make('small', { class: w.change > 0 ? 'good' : 'bad', text: `${w.change > 0 ? '+' : '−'}${Math.abs(w.change) < 1 ? 1 : Math.round(Math.abs(w.change))}` }), make('b', { text: w.text })))));
      }
      for (const d of politics.disputes.filter((x) => x.by === name && x.against === YOU)) {
        out.push(make('div', { class: 'card' }, make('b', { text: QUARRELS[d.kind].name }),
          make('small', { text: `Your business ${QUARRELS[d.kind].text}. For another ${left(d.until - world.time)}` }),
          make('button', { class: 'primary', text: `Settle it for ${moneyText(politics.settlePrice(d))}`, disabled: politics.settlePrice(d) > money, on: () => desk.act(politics.settle(d.id)) })));
      }
      for (const k of DEALS) {
        const signed = politics.agreements.find((g) => (g.kind === k || g.kind === 'alliance') && [g.a, g.b].includes(YOU) && [g.a, g.b].includes(name));
        const refusal = politics.refusal(name, k);
        const cost = politics.price(name, k);
        out.push(make('button', { class: 'item', disabled: refusal !== null || cost > money, on: () => desk.act(politics.agree(name, k)) },
          make('b', { text: TERMS[k].name }), make('small', { text: TERMS[k].text }),
          make('small', { text: signed ? `Signed, ${left(signed.until - world.time)} left` : refusal ?? `${moneyText(cost)} for three hours` })));
      }
      out.push(make('p', {}, make('small', { text: 'Send a gift to improve relations' })),
        make('div', { class: 'pair' }, ...GIFTS.map((n) => make('button', { text: n < 1e6 ? `$${n / 1000}k` : `$${n / 1e6}M`, disabled: n > money, on: () => desk.act(politics.gift(name, n)) }))));
    }
    const others = world.companies!.list.filter((o) => o !== c);
    if (!others.length) return out;
    out.push(make('h3', { text: 'It and the others' }));
    for (const o of others) {
      const r = politics.relation(name, o.name);
      out.push(fact(o.name, relationWord(r), toneOf(r)));
      const signed = politics.agreements.filter((g) => [g.a, g.b].includes(name) && [g.a, g.b].includes(o.name)).map((g) => TERMS[g.kind].name.toLowerCase());
      if (signed.length) out.push(make('p', {}, make('small', { text: `Agreed: ${signed.join(', ')}` })));
      for (const d of politics.disputes.filter((x) => [x.by, x.against].includes(name) && [x.by, x.against].includes(o.name))) out.push(this.dispute(d));
      if (mine && !world.companies!.controls(o)) {
        const orders = politics.orders(name, o.name);
        if (orders.length) out.push(choose(`Your orders about ${o.name}`, ['Choose', ...orders.map((x) => x.text)], 0, (i) => { if (i) desk.act(politics.order(name, o.name, i - 1)); }));
      }
    }
    return out;
  }

  private dispute(d: Dispute): HTMLElement {
    const politics = this.world.politics!;
    const box = make('div', { class: 'card' }, make('b', { text: `${QUARRELS[d.kind].name}: ${d.against} ${QUARRELS[d.kind].text}` }),
      make('small', { text: `Begun by ${d.by}. For another ${left(d.until - this.world.time)}` }));
    if (d.backed) box.append(make('b', { text: `You are on the side of ${d.backed}.` }));
    else box.append(make('div', { class: 'pair' }, ...[d.by, d.against].map((side) => make('button', { text: `Back ${side}`, on: () => this.desk.act(politics.back(d.id, side)) }))));
    return box;
  }

  council(): HTMLElement[] {
    const { world, desk } = this;
    const politics = world.politics!;
    const companies = world.companies!;
    const { money } = world.trade!;
    const { session: s, laws } = politics;
    const out: HTMLElement[] = [fact('The council meets in', minutes(s.at - world.time))];
    if (s.motion) {
      const { yes, no } = politics.count();
      const all = politics.wealth + companies.list.reduce((a, c) => a + companies.value(c), 0);
      out.push(make('div', { class: 'card' }, make('small', { text: s.by === YOU ? 'You propose' : s.by ? `${s.by} proposes` : 'Proposed' }), make('b', { text: motionText(s.motion) }),
        make('div', { class: 'pair' }, ...([['Vote yes', true], ['Vote no', false]] as const).map(([text, v]) => make('button', { class: s.mine === v ? 'on' : '', text, on: () => desk.act(politics.vote(v)) })))));
      out.push(fact('For', percent(yes / all), yes > no ? 'good' : ''), fact('Against', percent(no / all), yes > no ? '' : 'bad'),
        fact('Your share of the votes', percent(politics.wealth / all)));
      out.push(make('h3', { text: 'How they would vote' }));
      for (const c of companies.list) {
        const stance = politics.stance(c) > 0;
        const price = politics.votePrice(c);
        const yours = s.mine === stance;
        const line = stance ? 'Yes' : 'No';
        const size = `${percent(companies.value(c) / all)} of the votes`;
        if (s.mine === null || yours || price === null) out.push(row(`${c.name}, ${size}`, line + (c.name in s.won ? ', as agreed with you' : s.mine !== null && !yours ? '. It will not sell its vote' : '')));
        else {
          out.push(make('button', { class: 'item', disabled: price > money, on: () => desk.act(politics.winVote(c.name)) }, make('b', { text: `Win the vote of ${c.name}` }),
            make('small', { text: `${line}, ${size}. It asks ${moneyText(price)}` })));
        }
      }
      if (s.mine === null) out.push(make('p', { text: 'Choose how you vote, and you can win over the companies that disagree.' }));
    } else {
      const motions = politics.motions();
      out.push(make('p', { text: 'Nothing has been proposed yet. You can go first.' }),
        choose('Propose', ['Choose', ...motions.map(motionText)], 0, (i) => { if (i) desk.act(politics.propose(motions[i - 1]!)); }));
    }
    out.push(make('h3', { text: 'The rules now' }),
      fact('Duty on company cargo', percent(laws.duty)), fact('Navy', ['Small', 'Usual size', 'Large'][laws.navy]!),
      fact('Fines', laws.fines === 1 ? 'Usual' : percent(laws.fines)), fact('Harbour dues', laws.dues === 1 ? 'Usual' : percent(laws.dues)));
    if (laws.subsidy) out.push(row('Extra pay', `${motionText({ kind: 'subsidy', good: laws.subsidy.good }).split(',')[0]}. ${left(laws.subsidy.until - world.time)} left`));
    out.push(make('p', { text: 'Votes go by size. Whoever has the most ships, property, shares and money has the most votes. Duty pays for the navy.' }));
    return out;
  }

  contracts(): HTMLElement[] {
    const { world, desk } = this;
    const politics = world.politics!;
    const out: HTMLElement[] = [];
    const show = (title: string, taken: boolean): void => {
      const list = politics.contracts.filter((c) => c.taken === taken);
      if (!list.length) return;
      out.push(make('h3', { text: title }));
      for (const c of list) {
        const box = make('div', { class: 'card' }, make('small', { text: c.company }), make('b', { text: politics.contractText(c) }));
        if (c.kind === 'delivery') {
          const { ports } = world.land!;
          const from = ports.filter((p) => p.id !== c.portId && p.makes.includes(GOODS[c.good]!.id)).map((p) => p.name);
          box.append(make('p', {}, make('small', { text: 'Cheap at' }), make('b', { text: from.join(', ') || 'No harbour now' })),
            fact('It costs there about', moneyText(c.left * Math.min(...ports.filter((p) => p.id !== c.portId).map((p) => world.trade!.reports[p.id]!.quotes[c.good]!.buy)))));
        } else if (taken) {
          const ship = world.ships.find((s) => s.id === c.shipId);
          const guard = world.fleet!.escortsOf({ kind: 'ship', id: c.shipId }).find((s) => !s.foreign);
          box.append(make('p', {}, make('small', { text: guard ? `${guard.name} is on it. Stay within 2.5 km for most of a voyage.` : `Give a warship the duty Escort: ${ship?.name ?? ''}, under Ships.` })));
        }
        box.append(fact('Pays', moneyText(c.reward)), fact(taken ? 'Time left' : 'Time allowed', left(taken ? c.until - world.time : c.lasts)));
        if (!taken) box.append(make('button', { class: 'primary', text: 'Accept', on: () => desk.act(politics.accept(c.id)) }));
        out.push(box);
      }
    };
    show('Your contracts', true);
    show('On offer', false);
    if (!out.length) out.push(make('p', { text: 'Nobody has work for you now. Companies make offers every few minutes, unless they are angry with you.' }));
    out.push(make('p', { text: 'Goods are handed over by themselves when your ship docks. Breaking a contract costs you the company\'s goodwill, not money.' }));
    return out;
  }

  news(): HTMLElement[] {
    const { log } = this.world.politics!;
    if (!log.length) return [make('p', { text: 'No news yet.' })];
    return log.map((n) => row(ago(this.world.time - n.time), n.text));
  }
}
