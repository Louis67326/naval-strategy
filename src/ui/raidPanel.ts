import { GOODS } from '../sim/market';
import type { Ship } from '../sim/ship';
import { armed } from '../sim/shipSpec';
import { moneyText, type Result } from '../sim/trade';
import { cargoValue } from '../sim/traffic';
import type { World } from '../sim/world';
import { byId, make } from './dom';

export interface RaidActions {
  /** Something happened that is worth telling the player and saving. */
  done(result: Result): void;
  captured(): void;
}

/** Name, owner, cargo and mood of someone else's ship, as far as they are known. */
export function describeShip(world: World, target: Ship): { title: string; facts: string[] } {
  const f = target.foreign!;
  const known = world.contacts!.list.get(target.id)?.identified ?? false;
  const contact = world.contacts!.list.get(target.id);
  if (!known && contact?.submerged) return { title: 'Submarine', facts: ['Under water. Only torpedoes and depth charges can reach it.'] };
  if (!known) return { title: 'Unknown ship', facts: ['Get within 4 km to read its name.'] };
  const facts = [`${f.company}  ·  ${target.spec.name}`];
  if (f.role === 'merchant') {
    facts.push(f.cargo.length
      ? `${f.cargo.map((l) => `${GOODS[l.good]!.name} ${l.tonnes.toLocaleString('en-US')} t`).join(', ')}, worth about ${moneyText(cargoValue(f.cargo))}`
      : target.people ? `${target.people.count.toLocaleString('en-US')} passengers aboard, but no cargo` : 'No cargo aboard');
    if (f.surrendered) facts.push('Surrendered');
    else if (f.robbed) facts.push('Already robbed');
    else if (world.ships.some((s) => s.duty?.kind === 'escort' && s.duty.target.kind === 'ship' && s.duty.target.id === target.id && s.foreign && !s.lost)) facts.push('Has an escort');
  } else {
    const { duty } = target;
    const ward = duty?.kind === 'escort' ? world.ships.find((s) => s.id === duty.guarding && !s.lost) : undefined;
    facts.push(f.role === 'navy' ? 'Navy warship' : ward ? `Guards the ${ward.name}` : 'Escort warship');
  }
  return { title: target.name, facts };
}

/** The card for the merchant a warship has in its sights. */
export class RaidPanel {
  private readonly panel = byId('raid-panel');
  private shown = '';
  private pressed = false;

  constructor(private readonly world: World, private readonly actions: RaidActions) {
    this.panel.addEventListener('pointerdown', () => { this.pressed = true; });
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, () => setTimeout(() => { this.pressed = false; }, 300));
    }
  }

  refresh(ship: Ship, hidden: boolean): void {
    const aim = this.world.aim(ship.id);
    const id = ship.duty?.kind === 'raid' ? ship.duty.targetId : aim?.kind === 'ship' ? aim.shipId : -1;
    const target = this.world.ships.find((s) => s.id === id && s.foreign && !s.lost);
    this.panel.hidden = hidden || !target || ship.lost || !armed(ship.spec);
    if (this.panel.hidden) { this.shown = ''; return; }
    if (this.pressed) return;
    const next = this.card(ship, target!);
    const html = next.map((e) => e.outerHTML).join('');
    if (html === this.shown) return;
    this.shown = html;
    this.panel.replaceChildren(...next);
  }

  private card(ship: Ship, target: Ship): HTMLElement[] {
    const piracy = this.world.piracy!;
    const f = target.foreign!;
    const { title, facts } = describeShip(this.world, target);
    const out: HTMLElement[] = [make('h3', { text: title }), ...facts.map((text) => make('p', { text }))];
    if (f.role !== 'merchant' || f.robbed) return out;
    const button = (text: string, on: () => Result, primary = false, disabled = false): HTMLElement =>
      make('button', { text, class: primary ? 'primary' : '', disabled, on: () => { this.actions.done(on()); this.shown = ''; } });
    const chasing = ship.duty?.kind === 'raid' && !ship.duty.paused && ship.duty.targetId === target.id;
    if (f.surrendered) {
      const problem = piracy.boardingProblem(ship.id, target.id);
      if (problem) {
        out.push(make('p', { class: 'say', text: problem }));
      } else {
        out.push(
          button(`Take ${moneyText(piracy.ransom(target))} and let it go`, () => piracy.takeMoney(ship.id, target.id)),
          button('Take the ship and its cargo', () => {
            const result = piracy.takeShip(ship.id, target.id);
            if (result.ok) this.actions.captured();
            return result;
          }, true));
      }
    } else {
      const far = Math.hypot(ship.position.x - target.position.x, ship.position.z - target.position.z) > 3000;
      out.push(button(far ? 'Order it to stop (within 3 km)' : 'Order it to stop', () => piracy.demand(ship.id, target.id), false, far));
    }
    if (ship.spec.submarine) return out;
    if (chasing && f.surrendered && !piracy.boardingProblem(ship.id, target.id)) return out;
    if (chasing) out.push(make('p', { class: 'say', text: f.surrendered ? 'Coming alongside by itself' : 'Chasing it by itself' }));
    else if (!f.surrendered || piracy.boardingProblem(ship.id, target.id)) {
      out.push(button(f.surrendered ? 'Come alongside for me' : 'Chase it for me', () => piracy.raid(ship.id, target.id), true));
    }
    return out;
  }
}
