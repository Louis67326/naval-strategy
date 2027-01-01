import type { Ship } from '../sim/ship';
import { SHIP_CLASSES } from '../sim/catalog';
import { GOODS } from '../sim/market';
import { moneyText } from '../sim/trade';
import type { World } from '../sim/world';
import { byId, make } from './dom';

const KEY = 'naval-strategy-guide';
const SHIP_KEY = 'naval-strategy-guide-ship';
/** Fast enough for a first voyage. */
const FAST = 15;

export type Step = 'open' | 'buy' | 'leave' | 'map' | 'pick' | 'send' | 'time' | 'wait' | 'sell' | 'done';
/** What the player can see at the moment. */
export interface Screen { port: boolean; map: boolean; chosen: number | null; warp: number; /** Choosing a new ship. */ shop?: boolean }
export interface Advice { step: Step; text: string; /** Port to point out on the map. */ portId: number | null }

/** Where the cargo aboard is known to fetch most. Null if that is right here. */
function bestPort(world: World, ship: Ship): number | null {
  const trade = world.trade!;
  const lots = trade.hold(ship.id);
  const worth = (port: number): number => lots.reduce((a, l) => a + trade.reports[port]!.quotes[l.good]!.sell * l.tonnes, 0);
  const ports = world.land!.ports.filter((p) => p.maxLength >= ship.spec.length).map((p) => p.id);
  const best = ports.reduce((a, b) => (worth(b) > worth(a) ? b : a));
  return best === ship.dockedAt ? null : best;
}

/** The next thing a new player should do, worked out afresh from the state of the game, so no order of play can confuse it. */
export function advise(world: World, ship: Ship, screen: Screen, sold: boolean): Advice {
  const trade = world.trade!;
  const say = (step: Step, text: string, portId: number | null = null): Advice => ({ step, text, portId });
  if (sold) return say('done', `Sold! You now have ${moneyText(trade.money)}. Buy low, sell high, and repeat.`);
  const lot = trade.hold(ship.id)[0];
  if (ship.dockedAt === null) {
    if (ship.destination === null) return screen.map ? say('pick', 'Tap a port on the map, then tap Send.') : say('map', 'Tap Fleet map to choose where to go.');
    const port = world.land!.ports[ship.destination]!.name;
    if (screen.warp < FAST) return say('time', `${ship.name} finds its own way to ${port}. Tap Time until it says ${FAST}×.`);
    return say('wait', `On the way to ${port}. You can look around: drag to turn, pinch to zoom.`);
  }
  if (!lot) return screen.port ? say('buy', 'Goods in green sell for more somewhere else. Tap Buy to fill your ship with grain.') : say('open', 'Tap the button for the port to open its market.');
  const good = GOODS[lot.good]!.name.toLowerCase();
  const portId = bestPort(world, ship);
  if (portId === null) return screen.port ? say('sell', `This is the place to sell. Tap Sell to sell your ${good}.`) : say('open', 'Tap the button for the port to open its market.');
  const { name } = trade.port(portId);
  if (screen.map) return screen.chosen === portId ? say('send', `Tap Send ${ship.name} here.`) : say('pick', `${name} pays most for ${good}. Tap it on the map.`, portId);
  return screen.port ? say('leave', `Your hold has ${good} aboard. Tap Choose destination.`) : say('map', `Tap Fleet map to take your ${good} to ${name}.`);
}

/** Left over after buying a ship, so that there is something to trade with. */
const FLOAT = 30_000;
/** Whether the player has one ship and enough money for another. */
export function canGrow(world: World): boolean {
  const cheapest = Math.min(...SHIP_CLASSES.filter((c) => c.group === 'cargo').flatMap((c) => world.yards(c.id).map((y) => y.price)));
  return world.mine.length === 1 && !world.trade!.orders.length && world.trade!.money >= cheapest + FLOAT;
}
const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };

/** Leads a new player through the first voyage. */
export class Guide {
  private readonly box = byId('guide');
  private sold = false;
  private loaded = false;
  private shown = '';
  active = false;
  /** Whether the player knows where to buy ships. */
  private hinted: boolean | null = null;

  constructor(private readonly world: World) {}

  static get finished(): boolean { try { return localStorage.getItem(KEY) === 'done'; } catch { return false; } }

  /** Begun, but neither finished nor skipped: carry on after the page reloads. */
  static get going(): boolean { try { return localStorage.getItem(KEY) === 'going'; } catch { return false; } }

  start(): void {
    try { localStorage.setItem(KEY, 'going'); } catch { /* does not survive a reload */ }
    this.active = true;
    this.sold = false;
    this.loaded = false;
    this.shown = '';
  }
  stop(): void {
    this.active = false;
    this.box.hidden = true;
    delete document.body.dataset.guide;
    try { localStorage.setItem(KEY, 'done'); } catch { /* shown again next time */ }
  }

  /** Once there is money for a second ship, show where to buy it. Only ever once. */
  private suggest(screen: Screen): void {
    if (this.hinted === null) this.hinted = read(SHIP_KEY) === 'done';
    if (this.hinted) return;
    const told = this.shown.startsWith('ship');
    const over = this.world.mine.length > 1 || this.world.trade!.orders.length > 0;
    if (over) { this.endHint(); return; }
    if (!canGrow(this.world) && !told) return;
    const text = screen.shop ? 'Choose a ship, then the yard that builds it.' : screen.map ? 'Tap Ships, then Buy a new ship. It makes no difference where your ship is now.' : 'You can afford a second ship. Tap Fleet map to buy it.';
    if (this.shown === `ship ${text}`) return;
    this.shown = `ship ${text}`;
    document.body.dataset.guide = screen.map ? 'shop' : 'map';
    this.box.hidden = false;
    this.box.replaceChildren(make('p', { text }), make('button', { text: 'Not now', on: () => this.endHint() }));
  }
  private endHint(): void {
    this.hinted = true;
    this.shown = '';
    this.box.hidden = true;
    delete document.body.dataset.guide;
    try { localStorage.setItem(SHIP_KEY, 'done'); } catch { /* shown again next time */ }
  }

  /** A few times a second. Returns the port to mark on the map. */
  refresh(ship: Ship, screen: Screen): number | null {
    if (!this.active) { this.suggest(screen); return null; }
    const loaded = this.world.trade!.loaded(ship.id) > 0;
    if (this.loaded && !loaded && ship.dockedAt !== null) this.sold = true;
    this.loaded = loaded;
    const { step, text, portId } = advise(this.world, ship, screen, this.sold);
    if (`${step} ${text}` !== this.shown) {
      this.shown = `${step} ${text}`;
      document.body.dataset.guide = step;
      this.box.hidden = false;
      this.box.replaceChildren(make('p', { text }), ...(step === 'done'
        ? [make('p', { text: 'With more money, buy another ship on the fleet map, set up a route on the fleet map so that ships trade by themselves, or buy an oil field for free fuel.' })] : []),
      make('button', { class: step === 'done' ? 'primary' : '', text: step === 'done' ? 'Close' : 'Skip the guide', on: () => this.stop() }));
    }
    return portId;
  }
}
