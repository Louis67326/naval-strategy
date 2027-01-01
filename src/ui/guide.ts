import type { Ship } from '../sim/ship';
import { GOODS } from '../sim/market';
import { moneyText } from '../sim/trade';
import type { World } from '../sim/world';
import { byId, make } from './dom';

const KEY = 'naval-strategy-guide';
/** Fast enough for a first voyage. */
const FAST = 15;

export type Step = 'open' | 'buy' | 'leave' | 'map' | 'pick' | 'send' | 'time' | 'wait' | 'sell' | 'done';
/** What the player can see at the moment. */
export interface Screen { port: boolean; map: boolean; chosen: number | null; warp: number }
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

/** Leads a new player through the first voyage. */
export class Guide {
  private readonly box = byId('guide');
  private sold = false;
  private loaded = false;
  private shown = '';
  active = false;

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

  /** A few times a second. Returns the port to mark on the map. */
  refresh(ship: Ship, screen: Screen): number | null {
    if (!this.active) return null;
    const loaded = this.world.trade!.loaded(ship.id) > 0;
    if (this.loaded && !loaded && ship.dockedAt !== null) this.sold = true;
    this.loaded = loaded;
    const { step, text, portId } = advise(this.world, ship, screen, this.sold);
    if (`${step} ${text}` !== this.shown) {
      this.shown = `${step} ${text}`;
      document.body.dataset.guide = step;
      this.box.hidden = false;
      this.box.replaceChildren(make('p', { text }), ...(step === 'done'
        ? [make('p', { text: 'With more money, buy a bigger ship at a shipyard, set up a route on the fleet map so that ships trade by themselves, or buy an oil field for free fuel.' })] : []),
      make('button', { class: step === 'done' ? 'primary' : '', text: step === 'done' ? 'Close' : 'Skip the guide', on: () => this.stop() }));
    }
    return portId;
  }
}
