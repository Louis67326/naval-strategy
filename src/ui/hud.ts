import { KNOT } from '../sim/math';
import type { GunStatus } from '../sim/gunnery';
import { MAX_WANTED } from '../sim/piracy';
import type { Ship } from '../sim/ship';
import { moneyText } from '../sim/trade';
import { SEA_STATES, type World } from '../sim/world';
import { activity } from './activity';
import { byId } from './dom';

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
  next: Ship | null;
  scoped: boolean;
  aimRange: number | null;
  warp: number;
  paused: boolean;
}

export class Hud {
  private readonly cache = new Map<string, string>();
  private sinceUpdate = Infinity;
  private frames = 0;
  private toastUntil = 0;
  private readonly waiting: string[] = [];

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

    const { world, ship, next, warp } = state;
    const trade = world.trade;
    const heading = Math.round((ship.heading * 180) / Math.PI) % 360;
    this.text('name', ship.name);
    this.text('speed', `${Math.abs(ship.speed / KNOT).toFixed(1)} kn${ship.speed < -0.3 ? ' astern' : ''}`);
    this.text('heading', `${String(heading).padStart(3, '0')}° ${POINTS[Math.round(heading / 45) % 8]}`);
    this.text('throttle-label', Math.abs(ship.throttleOrder) < 0.005 ? 'Stop'
      : `${ship.throttleOrder < 0 ? 'Astern' : 'Ahead'} ${Math.round(Math.abs(ship.throttleOrder) * 100)}%`);
    this.text('sea', `Sea: ${SEA_STATES[world.seaState]!.name}`);
    this.text('scope', state.scoped ? 'Close sight' : 'Gun sight');
    byId('switch').hidden = !next;
    if (next) this.text('switch', `Sail ${next.name}`);
    this.text('warp', `Time ${warp}×`);
    this.text('pause', state.paused ? 'Resume' : 'Pause');
    byId('pause').classList.toggle('on', state.paused);
    const handed = ship.duty?.paused === true && !ship.lost;
    byId('resume').hidden = !handed;
    if (handed) this.text('resume', { route: 'Back to its route', escort: 'Back to escort', raid: 'Back to the chase' }[ship.duty!.kind]);

    const gun = world.weapons(ship.id);
    document.body.classList.toggle('unarmed', !gun);
    if (gun) {
      this.text('shell', gun.shell === 'HE' ? 'Explosive' : 'Armour-piercing');
      this.text('height', gun.height === 'waterline' ? 'Aim: waterline' : 'Aim: deck');
    }
    const { damage } = ship;
    const button = byId('damage');
    button.classList.toggle('alarm', damage.active || ship.lost);
    button.classList.toggle('calm', !damage.damaged);
    const wanted = world.piracy?.wanted ?? 0;
    byId('wanted').hidden = wanted <= 0;
    if (wanted > 0) this.text('wanted', `Wanted: level ${Math.ceil(wanted)} of ${MAX_WANTED}`);
    let status = '';
    if (trade) {
      this.text('money', moneyText(trade.money));
      const capacity = world.classOf(ship).capacity;
      this.text('cargo', capacity
        ? `Cargo ${trade.loaded(ship.id).toLocaleString('en-US')} / ${capacity.toLocaleString('en-US')} t` : 'No cargo space');
      status = activity(world, ship);
    } else if (!gun) status = ship.waypoints ? 'On its own route. Move a slider to take over.' : 'You have the helm';
    this.portButton(world, ship);
    if (gun && (!trade || world.aim(ship.id) || !status)) status = this.gunText(world, ship, state.aimRange);
    const alarm = ship.lost ? `${ship.name} is sinking`
      : damage.fire.some((f) => f > 0) ? 'Fire aboard'
        : damage.inflow > 0.02 ? 'Taking on water' : damage.output('engine') === 0 ? 'Engine out of action' : '';
    this.text('status', [alarm, ship.lost ? '' : status].filter(Boolean).join('  ·  '));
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
      parts.push(target.lost ? 'Target sinking' : `${target.hitsTaken} ${target.hitsTaken === 1 ? 'hit' : 'hits'}`);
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
      const seen = contact && world.time - contact.seenAt < 5 && km < 7;
      const at = seen ? project(s.position.x, 12 + 0.25 * s.spec.length, s.position.z) : null;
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
      const text = `${contact!.identified ? s.name : 'Unknown ship'}  ${km.toFixed(1)} km${s.foreign.surrendered ? '  surrendered' : ''}`;
      if (el.textContent !== text) el.textContent = text;
    }
  }
}

/** Port names floating over their towns. */
export class PortLabels {
  private readonly labels: { el: HTMLElement; x: number; z: number; name: string }[] = [];

  constructor(world: World) {
    for (const p of world.land?.ports ?? []) {
      const el = document.createElement('div');
      el.className = 'port-label';
      byId('labels').append(el);
      this.labels.push({ el, x: p.quay.x, z: p.quay.z, name: p.name });
    }
  }

  update(ship: Ship, project: (x: number, y: number, z: number) => { x: number; y: number } | null): void {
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
