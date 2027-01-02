import type { ShipClass } from './catalog';
import type { ShipSpec, Stores } from './shipSpec';

export type UpgradeId = 'engine' | 'hold' | 'hull' | 'radar' | 'economy' | 'crew' | 'cabins';
export const MAX_UPGRADES = 2;
/** Cost as a share of the price of the ship. */
const COST: Record<UpgradeId, number> = { engine: 0.15, hold: 0.15, hull: 0.12, radar: 0.06, economy: 0.1, crew: 0.08, cabins: 0.15 };
export const UPGRADES = Object.keys(COST) as UpgradeId[];

const FASTER = 1.12;
const ROOMIER = 1.15;
const MORE_WEAPONS = 1.25;

/** What an upgrade is called aboard this kind of ship and what it does, or null if it makes no sense there. */
export function upgradeText(type: ShipClass, id: UpgradeId): { name: string; does: string } | null {
  switch (id) {
    case 'engine': return { name: 'Stronger engine', does: '12% faster, and burns a fifth more fuel.' };
    case 'hold':
      if (type.capacity) return { name: 'Larger hold', does: 'Carries 15% more.' };
      return type.spec.stores ? { name: 'Larger magazines', does: 'Carries a quarter more weapons and decoys.' } : null;
    case 'hull': return { name: 'Stronger hull', does: 'Hits do a third less damage, with better pumps and one more repair team.' };
    case 'economy': return type.fuel > 0 ? { name: 'Thrifty engine', does: 'Burns 30% less fuel.' } : null;
    case 'crew': return { name: 'Larger crew', does: `One more repair team${type.capacity || type.cabins ? ', and only half as long in harbour on a route' : ''}.` };
    case 'cabins': return type.cabins ? { name: 'Finer cabins', does: 'Passengers pay 20% more.' } : null;
    case 'radar': return { name: 'Better radar', does: `Sees half as far again${type.spec.sonar ? ', and hears better too' : ''}.` };
  }
}
export const upgradePrice = (type: ShipClass, id: UpgradeId): number => Math.round((type.price * COST[id]) / 1000) * 1000;

const specs = new Map<ShipSpec, Map<string, ShipSpec>>();
const classes = new Map<string, ShipClass>();
const keyOf = (fitted: readonly UpgradeId[]): string => [...fitted].sort().join(' ');

/** The ship as it is with these upgrades. The same answer for the same question, so it can be compared. */
export function upgradedSpec(spec: ShipSpec, fitted: readonly UpgradeId[]): ShipSpec {
  if (!fitted.length) return spec;
  let known = specs.get(spec);
  if (!known) specs.set(spec, known = new Map());
  const key = keyOf(fitted);
  let out = known.get(key);
  if (out) return out;
  out = { ...spec };
  if (fitted.includes('engine')) { out.maxSpeed *= FASTER; out.acceleration *= FASTER; }
  if (fitted.includes('hold') && spec.stores) {
    out.stores = Object.fromEntries(Object.entries(spec.stores).map(([k, n]) => [k, Math.ceil(n * MORE_WEAPONS)])) as unknown as Stores;
  }
  if (fitted.includes('hull')) {
    out.armour = 1 - (1 - (spec.armour ?? 0)) * 0.65;
    out.pumps *= 1.5;
    out.repairTeams += 1;
  }
  if (fitted.includes('radar')) {
    out.radar = (spec.radar ?? 1) * 1.5;
    if (spec.sonar) out.sonar = spec.sonar * 1.2;
  }
  if (fitted.includes('crew')) out.repairTeams += 1;
  known.set(key, out);
  return out;
}

export function upgradedClass(type: ShipClass, fitted: readonly UpgradeId[]): ShipClass {
  if (!fitted.length) return type;
  const key = `${type.id} ${keyOf(fitted)}`;
  let out = classes.get(key);
  if (!out) {
    out = { ...type, spec: upgradedSpec(type.spec, fitted) };
    if (fitted.includes('hold')) out.capacity = Math.round(type.capacity * ROOMIER);
    if (fitted.includes('engine')) out.fuel = type.fuel * 1.2;
    if (fitted.includes('economy')) out.fuel *= 0.7;
    if (fitted.includes('crew')) out.turnaround = Math.ceil(type.turnaround / 2);
    if (fitted.includes('cabins')) out.comfort = type.comfort! * 1.2;
    classes.set(key, out);
  }
  return out;
}
