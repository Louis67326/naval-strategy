import { KNOT } from '../sim/math';
import type { GunStatus } from '../sim/gunnery';
import type { Ship } from '../sim/ship';
import { moneyText } from '../sim/trade';
import { SEA_STATES, type World } from '../sim/world';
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
}

export class Hud {
  private readonly cache = new Map<string, string>();
  private sinceUpdate = Infinity;
  private frames = 0;
  private toastUntil = 0;

  private text(id: string, value: string): void {
    if (this.cache.get(id) === value) return;
    this.cache.set(id, value);
    byId(id).textContent = value;
  }

  toast(message: string): void {
    this.text('toast', message);
    byId('toast').hidden = false;
    this.toastUntil = performance.now() + 4500;
  }

  /** Returns true on the few frames a second when slow-changing text is refreshed. */
  update(dt: number, state: HudState): boolean {
    this.sinceUpdate += dt;
    this.frames++;
    if (this.sinceUpdate < 0.2) return false;
    if (Number.isFinite(this.sinceUpdate)) this.text('fps', `${Math.round(this.frames / this.sinceUpdate)} fps`);
    this.sinceUpdate = 0;
    this.frames = 0;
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
    let status = '';
    if (trade) {
      this.text('money', moneyText(trade.money));
      const capacity = world.classOf(ship).capacity;
      this.text('cargo', capacity
        ? `Cargo ${trade.loaded(ship.id).toLocaleString('en-US')} / ${capacity.toLocaleString('en-US')} t` : 'No cargo space');
      status = this.passage(world, ship);
    } else if (!gun) status = ship.waypoints ? 'On its own route. Move a slider to take over.' : 'You have the helm';
    this.portButton(world, ship);
    if (gun && (!trade || world.aim(ship.id) || !status)) status = this.gunText(world, ship, state.aimRange);
    const alarm = ship.lost ? `${ship.name} is sinking`
      : damage.fire.some((f) => f > 0) ? 'Fire aboard'
        : damage.inflow > 0.02 ? 'Taking on water' : damage.output('engine') === 0 ? 'Engine out of action' : '';
    this.text('status', [alarm, ship.lost ? '' : status].filter(Boolean).join('  ·  '));
    return true;
  }

  private passage(world: World, ship: Ship): string {
    if (ship.aground) return 'Aground. Go astern to get off.';
    if (ship.dockedAt !== null) return '';
    if (ship.destination !== null) {
      let from = ship.position as { x: number; z: number };
      let left = 0;
      for (const p of ship.waypoints!.slice(ship.waypointIndex)) { left += Math.hypot(p.x - from.x, p.z - from.z); from = p; }
      const minutes = left / (0.9 * ship.spec.maxSpeed) / 60;
      return `To ${world.land!.ports[ship.destination]!.name}: ${(left / 1000).toFixed(1)} km, about ${Math.ceil(minutes)} min`;
    }
    return world.land!.harbourAt(ship.position.x, ship.position.z) ? '' : 'You have the helm';
  }

  /** One button does the sensible thing in harbour: dock, or open the market. */
  private portButton(world: World, ship: Ship): void {
    const button = byId<HTMLButtonElement>('port');
    const port = world.land && (ship.dockedAt !== null ? world.land.ports[ship.dockedAt]!
      : world.land.harbourAt(ship.position.x, ship.position.z));
    button.hidden = !port || ship.destination !== null;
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
