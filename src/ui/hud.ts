import { KNOT } from '../sim/math';
import type { GunStatus } from '../sim/gunnery';
import type { Ship } from '../sim/ship';
import { SEA_STATES, type World } from '../sim/world';

const STATUS: Record<GunStatus, string> = {
  idle: 'Tap a ship or the sea to aim', 'out-of-range': 'Out of range',
  blocked: 'Turn the ship: gun is blocked', turning: 'Gun turning', loading: 'Loading', ready: 'Ready',
};
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export class Hud {
  private readonly cache = new Map<string, string>();
  private sinceUpdate = Infinity;
  private frames = 0;

  private text(id: string, value: string): void {
    if (this.cache.get(id) === value) return;
    this.cache.set(id, value);
    document.getElementById(id)!.textContent = value;
  }

  update(dt: number, world: World, ship: Ship, other: Ship, scoped: boolean, aimRange: number | null): void {
    this.sinceUpdate += dt;
    this.frames++;
    if (this.sinceUpdate < 0.2) return;
    if (Number.isFinite(this.sinceUpdate)) this.text('fps', `${Math.round(this.frames / this.sinceUpdate)} fps`);
    this.sinceUpdate = 0;
    this.frames = 0;

    const heading = Math.round((ship.heading * 180) / Math.PI) % 360;
    this.text('name', ship.spec.name);
    this.text('speed', `${Math.abs(ship.speed / KNOT).toFixed(1)} kn${ship.speed < -0.3 ? ' astern' : ''}`);
    this.text('heading', `${String(heading).padStart(3, '0')}° ${POINTS[Math.round(heading / 45) % 8]}`);
    this.text('throttle-label', ship.throttleOrder === 0 ? 'Stop'
      : `${ship.throttleOrder < 0 ? 'Astern' : 'Ahead'} ${Math.round(Math.abs(ship.throttleOrder) * 100)}%`);
    this.text('switch', `Sail the ${other.spec.name.toLowerCase()}`);
    this.text('sea', `Sea: ${SEA_STATES[world.seaState]!.name}`);
    this.text('scope', scoped ? 'Close sight' : 'Gun sight');

    const gun = world.gun(ship.id);
    document.body.classList.toggle('unarmed', !gun);
    if (!gun) {
      this.text('status', ship.waypoints ? 'On its own route. Move a slider to take over.' : 'You have the helm');
      return;
    }
    const aim = world.aim(ship.id);
    const parts = [STATUS[gun.status]];
    if (aimRange !== null) parts.push(`${(aimRange / 1000).toFixed(1)} km`);
    if (gun.solution) parts.push(`${gun.solution.timeOfFlight.toFixed(1)} s flight`);
    if (aim?.kind === 'ship') {
      const hits = world.ship(aim.shipId).hitsTaken;
      parts.push(`${hits} ${hits === 1 ? 'hit' : 'hits'}`);
    }
    this.text('status', parts.join('  ·  '));
    document.getElementById('fire')!.dataset.state = gun.status;
  }

  reticle(at: { x: number; y: number } | null): void {
    const el = document.getElementById('reticle')!;
    el.hidden = !at;
    if (at) el.style.transform = `translate(${at.x}px, ${at.y}px)`;
  }
}
