import { bearingOf } from '../sim/math';
import type { Ship } from '../sim/ship';
import type { Result } from '../sim/trade';
import type { World } from '../sim/world';
import { byId, make } from './dom';

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** What each depth is good for. */
const DEPTHS: [number, string][] = [[0, 'Surface'], [15, '15 m'], [40, '40 m'], [100, '100 m']];

/** Buttons for missiles, torpedoes, decoys and sonar, and the depth orders of a submarine. */
export class ArmsPanel {
  private readonly missile = this.weapon('missiles', 'Missile');
  private readonly torpedo = this.weapon('torpedoes', 'Torpedo');
  private readonly search: HTMLButtonElement;
  private readonly decoy: HTMLButtonElement;
  private readonly sonar: HTMLButtonElement;
  private readonly depths: HTMLButtonElement[];
  private readonly depthBox: HTMLElement;
  private ship: Ship | null = null;
  private engaged = false;

  constructor(private readonly world: World, private readonly say: (message: string) => void) {
    this.decoy = this.button(() => this.tell(this.world.ordnance.decoy(this.ship!.id)));
    this.search = this.button(() => {
      const aim = this.world.aim(this.ship!.id);
      const contact = aim?.kind === 'ship' ? this.world.contacts?.list.get(aim.shipId) : undefined;
      this.say(this.world.air.search(this.ship!.id, aim?.kind === 'point' ? aim : contact ?? null).message);
    });
    this.sonar = this.button(() => this.world.setPinging(this.ship!.id, !this.ship!.pinging));
    this.depths = DEPTHS.map(([depth, text]) => make('button', { text, on: () => { this.world.setDepth(this.ship!.id, depth); this.refresh(this.ship!); } }));
    this.depthBox = make('div', { class: 'depths' }, ...this.depths);
    byId('arms').append(this.depthBox, this.search, this.sonar, this.decoy, this.torpedo.button, this.missile.button);
  }

  private tell(result: Result): void { if (!result.ok) this.say(result.message); }
  private button(act: () => void): HTMLButtonElement {
    return make('button', { on: () => { if (!this.ship) return; act(); this.refresh(this.ship); } }, make('b'), make('small'));
  }
  private weapon(kind: 'missiles' | 'torpedoes', name: string): { kind: typeof kind; name: string; button: HTMLButtonElement } {
    const button = this.button(() => {
      const aim = this.world.aim(this.ship!.id);
      this.tell(this.world.ordnance.launch(this.ship!.id, kind, aim?.kind === 'ship' ? aim.shipId : -1));
    });
    return { kind, name, button };
  }
  private label(button: HTMLButtonElement, text: string, small: string): void {
    const [b, s] = button.children as unknown as [HTMLElement, HTMLElement];
    if (b.textContent !== text) b.textContent = text;
    if (s.textContent !== small) s.textContent = small;
  }

  /** `engaged`: there is something to aim at, or something coming. */
  refresh(ship: Ship, engaged = this.engaged): void {
    this.ship = ship;
    this.engaged = engaged;
    const { stores, spec } = ship;
    byId('arms').hidden = !stores || ship.lost || ship.dockedAt !== null;
    document.body.classList.toggle('gunless', !spec.guns);
    if (!stores) return;
    const aim = this.world.aim(ship.id);
    const target = aim?.kind === 'ship' ? this.world.ships.find((s) => s.id === aim.shipId) ?? null : null;
    for (const { kind, name, button } of [this.missile, this.torpedo]) {
      button.hidden = !spec.stores![kind] || !engaged;
      if (button.hidden) continue;
      const problem = target?.foreign?.surrendered ? 'It has surrendered' : this.world.ordnance.problem(ship, kind, target);
      button.classList.toggle('ready', !problem);
      button.classList.toggle('off', !!problem);
      const byAir = kind === 'torpedoes' && spec.helicopters;
      this.label(button, `${byAir ? 'Air torpedo' : name}  ${stores[kind]}`, problem ?? 'Ready');
    }
    const threats = this.world.ordnance.threats(ship);
    this.decoy.hidden = !engaged;
    this.decoy.classList.toggle('alarm', threats.length > 0);
    this.label(this.decoy, 'Decoys', spec.stores!.chaff && !spec.stores!.noisemakers ? `Foil ${stores.chaff}` : spec.stores!.chaff ? `Foil ${stores.chaff}, noise ${stores.noisemakers}` : `Noise ${stores.noisemakers}`);
    this.search.hidden = !spec.helicopters;
    if (spec.helicopters) {
      const problem = this.world.air.problem(ship);
      this.search.classList.toggle('off', problem !== null);
      this.label(this.search, `Helicopters  ${this.world.air.ready(ship)}`, problem ?? (aim ? 'Search there' : 'Search round here'));
    }
    this.sonar.hidden = !spec.sonar;
    this.sonar.classList.toggle('on', ship.pinging);
    this.label(this.sonar, 'Sonar', ship.pinging ? 'Pinging: all can hear' : 'Listening');
    this.depthBox.hidden = !spec.submarine;
    DEPTHS.forEach(([depth], i) => this.depths[i]!.classList.toggle('on', ship.depthOrder === depth));
  }
}

/** How near somebody else's ship must be before weapons are offered. */
const NEAR = 10_000;
/** Whether the weapons of a ship are of any use at the moment. */
export function engaged(world: World, ship: Ship): boolean {
  if (ship.dockedAt !== null || ship.lost) return false;
  const near = (p: { x: number; z: number }): boolean => Math.hypot(p.x - ship.position.x, p.z - ship.position.z) < NEAR;
  const aim = world.aim(ship.id);
  // An aim point left far behind no longer counts.
  if (!world.contacts || aim && (aim.kind === 'ship' || near(aim)) || ship.duty?.kind === 'raid' || world.ordnance.threats(ship).length) return true;
  return [...world.contacts.list.values()].some((c) => near(c) && world.time - c.seenAt < 60 && !world.land?.harbourAt(c.x, c.z));
}

/** The nearest weapon coming for a ship, in words. */
export function threatText(world: World, ship: Ship): string {
  const near = world.ordnance.threats(ship);
  const m = near[0];
  if (!m) return '';
  const dx = m.position.x - ship.position.x;
  const dz = m.position.z - ship.position.z;
  const from = POINTS[Math.round(bearingOf(dx, dz) / (Math.PI / 4)) % 8]!;
  const more = near.length > 1 ? ` and ${near.length - 1} more` : '';
  return `${m.kind === 'missile' ? 'Missile' : 'Torpedo'}${more}, ${(Math.hypot(dx, dz) / 1000).toFixed(1)} km to the ${from}`;
}
