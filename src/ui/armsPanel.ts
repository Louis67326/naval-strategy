import { bearingOf } from '../sim/math';
import { COMING } from '../sim/ordnance';
import type { Ship } from '../sim/ship';
import type { Strike } from '../sim/shipSpec';
import type { Result } from '../sim/trade';
import type { World } from '../sim/world';
import { byId, make } from './dom';

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** What each depth is good for. */
const DEPTHS: [number, string][] = [[0, 'Surface'], [15, '15 m'], [40, '40 m'], [100, '100 m']];

/** Buttons for missiles, torpedoes, decoys and sonar, and the depth orders of a submarine. */
export class ArmsPanel {
  private readonly weapons = ([['mines', 'Lay mine'], ['charges', 'Depth charge'], ['torpedoes', 'Torpedo'], ['heavy', 'Heavy torpedo'], ['drones', 'Drone'],
    ['cruise', 'Cruise missile'], ['supersonic', 'Fast missile'], ['missiles', 'Missile']] as const).map(([kind, name]) => this.weapon(kind, name));
  private readonly board: HTMLButtonElement;
  private readonly smoke: HTMLButtonElement;
  private readonly jammer: HTMLButtonElement;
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
    this.board = this.button(() => this.say(this.world.air.board(this.ship!.id, this.aimed()?.id ?? -1).message));
    this.smoke = this.button(() => this.tell(this.world.ordnance.smoke(this.ship!.id)));
    this.jammer = this.button(() => this.world.ordnance.setJamming(this.ship!.id, !this.ship!.jamming));
    this.depths = DEPTHS.map(([depth, text]) => make('button', { text, on: () => { this.world.setDepth(this.ship!.id, depth); this.refresh(this.ship!); } }));
    this.depthBox = make('div', { class: 'depths' }, ...this.depths);
    byId('arms').append(this.depthBox, this.search, this.sonar, this.jammer, this.smoke, this.decoy, this.board, ...this.weapons.map((w) => w.button));
  }

  /** The ship that is aimed at. */
  private aimed(): Ship | null {
    const aim = this.world.aim(this.ship!.id);
    return aim?.kind === 'ship' ? this.world.ships.find((s) => s.id === aim.shipId) ?? null : null;
  }
  private tell(result: Result): void { if (!result.ok) this.say(result.message); }
  private button(act: () => void): HTMLButtonElement {
    return make('button', { on: () => { if (!this.ship) return; act(); this.refresh(this.ship); } }, make('b'), make('small'));
  }
  private weapon(kind: Strike | 'mines', name: string): { kind: typeof kind; name: string; button: HTMLButtonElement } {
    const button = this.button(() => {
      const aim = this.world.aim(this.ship!.id);
      if (kind === 'mines') { this.say(this.world.mines.lay(this.ship!.id).message); return; }
      // Without a ship to strike, a drone goes to have a look.
      if (kind === 'drones' && aim?.kind !== 'ship') { this.say(this.world.ordnance.scout(this.ship!.id, aim).message); return; }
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
    const { ordnance, mines } = this.world;
    const aim = this.world.aim(ship.id);
    const target = this.aimed();
    for (const { kind, name, button } of this.weapons) {
      button.hidden = !spec.stores![kind] || !engaged && kind !== 'mines' && kind !== 'drones';
      if (button.hidden) continue;
      if (kind === 'mines' || kind === 'drones' && !target) {
        const problem = kind === 'mines' ? mines.problem(ship) : !stores.drones ? 'No drones left' : ordnance.ready(ship, 'drones') ? null : 'Reloading';
        button.classList.remove('ready');
        button.classList.toggle('off', !!problem);
        this.label(button, `${kind === 'mines' ? name : 'Scout drone'}  ${stores[kind]}`, problem ?? (kind === 'mines' ? 'Ready' : aim ? 'Look there' : 'Look round here'));
        continue;
      }
      const problem = target?.foreign?.surrendered ? 'It has surrendered' : ordnance.problem(ship, kind, target);
      button.classList.toggle('ready', !problem);
      button.classList.toggle('off', !!problem);
      const byAir = ordnance.byAir(ship, kind);
      this.label(button, `${byAir ? (spec.jets ? 'Jet strike' : 'Air torpedo') : name}  ${stores[kind]}`, problem ?? 'Ready');
    }
    const threats = this.world.ordnance.threats(ship);
    this.decoy.hidden = !engaged;
    this.decoy.classList.toggle('alarm', threats.length > 0);
    this.label(this.decoy, 'Decoys', spec.stores!.chaff && !spec.stores!.noisemakers ? `Foil ${stores.chaff}` : spec.stores!.chaff ? `Foil ${stores.chaff}, noise ${stores.noisemakers}` : `Noise ${stores.noisemakers}`);
    this.smoke.hidden = !spec.stores!.smoke || !engaged;
    const ready = stores.smoke > 0 && ordnance.ready(ship, 'smoke');
    this.smoke.classList.toggle('off', !ready);
    this.label(this.smoke, `Smoke  ${stores.smoke}`, ordnance.inSmoke(ship.position) ? 'Hidden in smoke' : ready ? 'Ready' : stores.smoke ? 'Reloading' : 'None left');
    this.jammer.hidden = !spec.jammer;
    this.jammer.classList.toggle('on', ship.jamming);
    this.label(this.jammer, 'Jammer', ship.jamming ? 'Blinding radars' : 'Off');
    this.board.hidden = !spec.boarders || !target?.foreign?.surrendered;
    if (!this.board.hidden) {
      const problem = this.world.air.boardProblem(ship, target);
      this.board.classList.toggle('ready', !problem);
      this.board.classList.toggle('off', !!problem);
      this.label(this.board, 'Board by air', problem ?? 'Ready');
    }
    this.search.hidden = !spec.helicopters;
    if (spec.helicopters) {
      const problem = this.world.air.problem(ship);
      this.search.classList.toggle('off', problem !== null);
      this.label(this.search, `${spec.jets ? 'Jets' : spec.helicopters > 1 ? 'Helicopters' : 'Helicopter'}  ${this.world.air.ready(ship)}`, problem ?? (aim ? 'Search there' : 'Search round here'));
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
  return `${COMING[m.kind]}${more}, ${(Math.hypot(dx, dz) / 1000).toFixed(1)} km to the ${from}`;
}
