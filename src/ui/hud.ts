import { KNOT } from '../sim/math';
import type { GunStatus } from '../sim/gunnery';
import { COMING } from '../sim/ordnance';
import { MAX_WANTED } from '../sim/piracy';
import type { Ship } from '../sim/ship';
import { moneyText } from '../sim/trade';
import type { World } from '../sim/world';
import { WEATHER } from '../sim/weather';
import { DUTY, activity } from './activity';
import { byId, make } from './dom';
import { engaged as useful, threatText } from './armsPanel';
import type { MessageLog, Message } from './messages';
import { GOODS } from '../sim/market';

const STATUS: Record<GunStatus, string> = {
  idle: 'Tap a ship or the sea to aim', 'out-of-range': 'Out of range',
  blocked: 'Turn the ship: gun is blocked', turning: 'Gun turning', loading: 'Loading', ready: 'Ready',
  damaged: 'Gun out of action',
};
/** With several guns, report the one most able to fire. */
const BEST: GunStatus[] = ['ready', 'loading', 'turning', 'blocked', 'out-of-range', 'idle', 'damaged'];
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export interface HudState {
  world: World;
  ship: Ship;
  scoped: boolean;
  aimRange: number | null;
  warp: number;
  paused: boolean;
  /** Messages that wait to be looked at. */
  log: MessageLog;
  showFps: boolean;
}

export class Hud {
  private readonly cache = new Map<string, string>();
  private sinceUpdate = Infinity;
  private frames = 0;
  private toastUntil = 0;
  private readonly waiting: string[] = [];
  /** Whether there is anything to use weapons on. */
  engaged = false;
  private alerted = '';

  constructor(private readonly onAlert: (message: Message, go: boolean) => void) {
    const face = (id: string, label: string, icon: 'pause' | 'clock' | 'messages' | 'map' | 'menu' | 'warning'): void => {
      const b = make('button', { icon, label }, make('span'));
      byId(id).replaceChildren(...b.childNodes);
      byId(id).setAttribute('aria-label', label);
    };
    face('warp', 'Speed of time', 'clock');
    face('messages', 'Messages', 'messages');
    face('chart', 'Fleet map', 'map');
    face('menu', 'Menu', 'menu');
    face('damage', 'Damage', 'warning');
    for (const [id, text] of [['chart', 'Map'], ['menu', 'Menu'], ['damage', 'Damage']] as const) byId(id).querySelector('span')!.textContent = text;
  }
  private word(id: string, value: string): void {
    if (this.cache.get(id) === value) return;
    this.cache.set(id, value);
    byId(id).querySelector('span')!.textContent = value;
  }
  /** What is important stays until it is tapped or closed, one at a time. */
  private alert(log: MessageLog): void {
    const { pressing } = log;
    const first = pressing[0];
    const key = first ? `${first.id} ${first.text} ${pressing.length}` : '';
    if (key === this.alerted) return;
    this.alerted = key;
    byId('alert').hidden = !first;
    if (!first) return;
    const more = pressing.length - 1;
    byId('alert').replaceChildren(
      make('button', { class: 'text', icon: 'warning', on: () => this.onAlert(first, true) }, make('span', { text: first.text }), ...(more ? [make('small', { text: `and ${more} more` })] : [])),
      make('button', { class: 'square', icon: 'close', label: 'Seen', on: () => this.onAlert(first, false) }));
  }

  private text(id: string, value: string): void {
    if (this.cache.get(id) === value) return;
    this.cache.set(id, value);
    byId(id).textContent = value;
  }

  /** Messages take turns, so that one never hides another before it can be read. */
  toast(message: string): void {
    if (this.waiting.length < 4) this.waiting.push(message);
    this.nextToast();
  }
  private nextToast(): void {
    const now = performance.now();
    if (!this.waiting.length || now < this.toastUntil - 2500) return;
    this.text('toast', this.waiting.shift()!);
    byId('toast').hidden = false;
    this.toastUntil = now + 4500;
  }

  /** Returns true on the few frames a second when slow-changing text is refreshed. */
  update(dt: number, state: HudState): boolean {
    this.sinceUpdate += dt;
    this.frames++;
    if (this.sinceUpdate < 0.2) return false;
    if (Number.isFinite(this.sinceUpdate)) this.text('fps', `${Math.round(this.frames / this.sinceUpdate)} fps`);
    this.sinceUpdate = 0;
    this.frames = 0;
    this.nextToast();
    if (performance.now() > this.toastUntil) byId('toast').hidden = true;

    const { world, ship, warp } = state;
    const trade = world.trade;
    const heading = Math.round((ship.heading * 180) / Math.PI) % 360;
    byId('fps').hidden = !state.showFps;
    this.alert(state.log);
    const several = world.mine.length > 1;
    this.text('name', `${ship.name}${several ? '  ▾' : ''}`);
    byId('name').toggleAttribute('disabled', !several);
    this.text('motion', ship.dockedAt !== null ? 'In harbour' : `${Math.abs(ship.speed / KNOT).toFixed(1)} knots${ship.speed < -0.3 ? ' astern' : ''}  ·  ${String(heading).padStart(3, '0')}° ${POINTS[Math.round(heading / 45) % 8]}`);
    this.text('throttle-label', Math.abs(ship.throttleOrder) < 0.005 ? 'Stop'
      : `${ship.throttleOrder < 0 ? 'Astern' : 'Ahead'} ${Math.round(Math.abs(ship.throttleOrder) * 100)}%`);
    const weather = world.weather?.kind ?? 'fine';
    byId('weather').hidden = weather === 'fine';
    if (weather !== 'fine') this.text('weather', WEATHER[weather].name);
    this.text('scope', state.scoped ? 'Close sight' : 'Gun sight');
    this.word('warp', `${warp}×`);
    if (this.cache.get('pause') !== String(state.paused)) {
      this.cache.set('pause', String(state.paused));
      const pause = make('button', { icon: state.paused ? 'play' : 'pause' });
      byId('pause').replaceChildren(...pause.childNodes);
      byId('pause').setAttribute('aria-label', state.paused ? 'Go on' : 'Pause');
      byId('pause').classList.toggle('on', state.paused);
    }
    const { unseen } = state.log;
    this.word('messages', unseen ? String(Math.min(99, unseen)) : '');
    byId('messages').classList.toggle('new', unseen > 0);
    const handed = ship.duty?.paused === true && !ship.lost;
    byId('resume').hidden = !handed;
    if (handed) this.text('resume', DUTY[ship.duty!.kind].back);

    const gun = world.weapons(ship.id);
    this.engaged = useful(world, ship);
    document.body.classList.toggle('unarmed', !gun || !this.engaged);
    if (gun) {
      this.text('shell', gun.shell === 'HE' ? 'Explosive' : 'Armour-piercing');
      this.text('height', gun.height === 'waterline' ? 'Aim: waterline' : 'Aim: deck');
    }
    const { damage } = ship;
    const button = byId('damage');
    button.classList.toggle('alarm', damage.active || ship.lost);
    button.hidden = !damage.damaged && !ship.lost;
    const wanted = world.piracy?.wanted ?? 0;
    byId('wanted').hidden = wanted <= 0;
    if (wanted > 0) this.text('wanted', `Wanted: level ${Math.ceil(wanted)} of ${MAX_WANTED}`);
    let status = '';
    const dive = ship.spec.submarine ? (ship.submerged ? `Depth ${Math.round(ship.depth)} m` : 'On the surface') : '';
    if (!trade) this.text('cargo', dive);
    if (trade) {
      this.text('money', moneyText(trade.money));
      const type = world.classOf(ship);
      const lots = trade.hold(ship.id);
      const full = type.capacity ? Math.min(100, Math.round((100 * trade.filled(ship.id, type)) / type.capacity)) : 0;
      this.text('cargo', lots.length ? `${lots.map((l) => `${GOODS[l.good]!.name} ${l.tonnes.toLocaleString('en-US')} t`).join(', ')}  ·  ${full}% full` : type.capacity ? 'Hold empty' : ship.people ? `${ship.people.count.toLocaleString('en-US')} passengers` : type.cabins ? 'No passengers aboard' : dive);
      const doing = activity(world, ship);
      this.text('going', doing === 'You have the helm' || doing === 'Stopped' ? '' : doing);
    } else if (!gun) status = ship.waypoints ? 'On its own route. Move a slider to take over.' : 'You have the helm';
    this.portButton(world, ship);
    if (gun && this.engaged) status = this.gunText(world, ship, state.aimRange);
    const alarm = ship.lost ? `${ship.name} is sinking`
      : damage.fire.some((f) => f > 0) ? 'Fire aboard'
        : damage.inflow > 0.02 ? 'Taking on water' : damage.output('engine') === 0 ? 'Engine out of action' : '';
    const threat = threatText(world, ship);
    byId('status').classList.toggle('danger', threat !== '');
    this.text('status', [threat, alarm, ship.lost || threat ? '' : status].filter(Boolean).join('  ·  '));
    return true;
  }

  /** One button does the sensible thing in harbour: dock, or open the market. */
  private portButton(world: World, ship: Ship): void {
    const button = byId<HTMLButtonElement>('port');
    const port = world.land && (ship.dockedAt !== null ? world.land.ports[ship.dockedAt]!
      : world.land.harbourAt(ship.position.x, ship.position.z));
    button.hidden = !port || ship.destination !== null || ship.duty !== null && ship.duty.kind !== 'route' && !ship.duty.paused;
    if (!port) return;
    const problem = ship.dockedAt === null ? world.dockingProblem(ship.id) : null;
    button.disabled = problem !== null;
    this.text('port', problem ?? (ship.dockedAt === null ? `Dock at ${port.name}` : `Trade at ${port.name}`));
  }

  private gunText(world: World, ship: Ship, range: number | null): string {
    const arm = world.weapons(ship.id)!;
    const aim = arm.aim;
    if (!arm.guns.length) {
      if (aim?.kind !== 'ship' || range === null) return 'Tap a ship to aim';
      return `Target ${(range / 1000).toFixed(1)} km`;
    }
    const gun = BEST.map((b) => arm.guns.find((g) => g.status === b)).find((g) => g)!;
    const parts = [STATUS[gun.status]];
    if (arm.guns.length > 1 && aim) {
      const able = arm.guns.filter((g) => g.status === 'ready' || g.status === 'loading').length;
      parts.push(`${able} of ${arm.guns.length} guns bear`);
    }
    if (range !== null) parts.push(`${(range / 1000).toFixed(1)} km`);
    if (gun.solution) parts.push(`${gun.solution.timeOfFlight.toFixed(1)} s flight`);
    if (aim?.kind === 'ship') {
      const target = world.ship(aim.shipId);
      if (target.foreign?.surrendered) return 'It has surrendered: cease fire and come alongside';
      if (target.lost || target.hitsTaken) parts.push(target.lost ? 'Target sinking' : `${target.hitsTaken} ${target.hitsTaken === 1 ? 'hit' : 'hits'}`);
    }
    byId('fire').dataset.state = gun.status;
    return parts.join('  ·  ');
  }

  reticle(at: { x: number; y: number } | null): void {
    const el = byId('reticle');
    el.hidden = !at;
    if (at) el.style.transform = `translate(${at.x}px, ${at.y}px)`;
  }
}

/** Names floating over other people's ships, as far as the player can tell. */
export class ShipLabels {
  private readonly labels = new Map<number, HTMLElement>();

  constructor(private readonly world: World) {}

  update(ship: Ship, project: (x: number, y: number, z: number) => { x: number; y: number } | null): void {
    const { world } = this;
    for (const [id, el] of this.labels) {
      if (!world.ships.some((s) => s.id === id && s.foreign && !s.lost)) { el.remove(); this.labels.delete(id); }
    }
    for (const s of world.ships) {
      if (!s.foreign || s.lost) continue;
      const km = Math.hypot(s.position.x - ship.position.x, s.position.z - ship.position.z) / 1000;
      const contact = world.contacts!.list.get(s.id);
      const seen = contact && world.time - contact.seenAt < 5 && km < (ship.stores ? 9.5 : 7);
      const tied = s.dockedAt !== null && km > 3; // a crowded harbour needs no names from afar
      const at = seen && !tied ? project(contact.x, s.submerged ? 8 : 12 + 0.25 * s.spec.length, contact.z) : null;
      let el = this.labels.get(s.id);
      if (!at) { if (el) el.hidden = true; continue; }
      if (!el) {
        el = document.createElement('div');
        byId('labels').append(el);
        this.labels.set(s.id, el);
      }
      el.hidden = false;
      const hostile = s.foreign.prey !== null;
      const style = `port-label ship-label${hostile ? ' hostile' : ''}`;
      if (el.className !== style) el.className = style;
      el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
      const text = `${contact!.identified ? s.name : contact!.submerged ? 'Submarine' : 'Unknown ship'}  ${contact!.error > 50 ? 'about ' : ''}${km.toFixed(1)} km${s.foreign.surrendered ? '  surrendered' : ''}`;
      if (el.textContent !== text) el.textContent = text;
    }
  }
}

/** Marks on the weapons coming for the ship being steered. */
export class ThreatMarks {
  private readonly marks = [0, 1, 2, 3].map(() => {
    const el = document.createElement('div');
    el.className = 'port-label hostile';
    el.hidden = true;
    byId('labels').append(el);
    return el;
  });

  constructor(private readonly world: World) {}

  update(ship: Ship, project: (x: number, y: number, z: number) => { x: number; y: number } | null): void {
    const threats = this.world.ordnance.threats(ship);
    this.marks.forEach((el, i) => {
      const m = threats[i];
      const at = m ? project(m.position.x, Math.max(0, m.position.y), m.position.z) : null;
      el.hidden = !at;
      if (!at) return;
      el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
      const km = Math.hypot(m!.position.x - ship.position.x, m!.position.z - ship.position.z) / 1000;
      el.textContent = `${COMING[m!.kind]}  ${km.toFixed(1)} km`;
    });
  }
}

/** Port names floating over their towns. */
export class PortLabels {
  private readonly labels: { el: HTMLElement; x: number; z: number; name: string }[] = [];

  constructor(private readonly world: World) {}

  /** Harbours can be added at any time. */
  private complete(): void {
    for (const p of this.world.land?.ports.slice(this.labels.length) ?? []) {
      const el = document.createElement('div');
      el.className = 'port-label';
      byId('labels').append(el);
      this.labels.push({ el, x: p.quay.x, z: p.quay.z, name: p.name });
    }
  }

  update(ship: Ship, project: (x: number, y: number, z: number) => { x: number; y: number } | null): void {
    this.complete();
    for (const l of this.labels) {
      const km = Math.hypot(l.x - ship.position.x, l.z - ship.position.z) / 1000;
      const at = km < 9 && km > 0.7 ? project(l.x, 90, l.z) : null;
      l.el.hidden = !at;
      if (!at) continue;
      l.el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
      const text = `${l.name}  ${km.toFixed(1)} km`;
      if (l.el.textContent !== text) l.el.textContent = text;
    }
  }
}
