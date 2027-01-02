import type { Duty } from '../sim/fleet';
import type { Ship } from '../sim/ship';
import type { World } from '../sim/world';

/** Words for each kind of standing order. */
export const DUTY: Record<Duty['kind'], { name: string; interrupted: string; back: string; resume: string }> = {
  route: { name: 'route', interrupted: 'Route interrupted', back: 'Back to its route', resume: 'Go back to the route' },
  escort: { name: 'escort', interrupted: 'Escort interrupted', back: 'Back to escort', resume: 'Go back to escorting' },
  raid: { name: 'chase', interrupted: 'Chase interrupted', back: 'Back to the chase', resume: 'Go on with the chase' },
  service: { name: 'work', interrupted: 'Work interrupted', back: 'Back to work', resume: 'Go back to work' },
};

/** What a ship is doing, in a few words. Empty if there is nothing worth saying. */
export function activity(world: World, ship: Ship): string {
  if (ship.lost) return 'Sinking';
  if (ship.carried) return `On the deck of ${world.ships.find((s) => s.id === ship.carried!.by)?.name ?? 'another ship'}`;
  if (ship.aground && !ship.tow) return 'Aground. Go astern to get off, or send a tug.';
  const ports = world.land!.ports;
  const { duty } = ship;
  if (duty?.kind === 'escort' && !duty.paused) {
    const charge = world.ships.find((s) => s.id === duty.guarding);
    return charge ? `Escorting ${charge.name}` : 'Waiting for a ship to escort';
  }
  if (duty?.kind === 'raid' && !duty.paused) {
    const prey = world.ships.find((s) => s.id === duty.targetId);
    if (!prey) return 'Looking for its prey';
    return prey.foreign?.surrendered ? `Coming alongside ${prey.name}` : `Chasing ${prey.name}`;
  }
  if (duty?.kind === 'service' && !duty.paused) {
    const wreck = world.support!.wrecks.find((w) => w.id === duty.targetId);
    const { work } = ship.spec;
    const place = world.support!.jobs.nameOf(duty.targetId);
    if (work === 'fish') {
      if (ship.dockedAt !== null) return `Selling its catch at ${ports[ship.dockedAt]!.name}`;
      if (ship.destination !== null) return `Taking its catch to ${ports[ship.destination]!.name}`;
      return duty.busy ? `Fishing at ${place}` : `On its way to ${place}`;
    }
    if (place && duty.busy) return work === 'dredge' ? `Deepening ${place}` : `Charting ${place}`;
    const name = wreck ? `the wreck of the ${wreck.name}` : world.ships.find((s) => s.id === duty.targetId)?.name ?? place ?? 'its task';
    if (!duty.busy) return `On its way to ${name}`;
    return wreck ? `Raising cargo from ${name}` : ({ tow: 'Towing', supply: 'Supplying', fight: 'Keeping fire and water off', mend: 'Repairing', carry: 'Carrying' } as Record<string, string>)[work!] + ` ${name}`;
  }
  if (ship.dockedAt !== null) {
    const { name } = ports[ship.dockedAt]!;
    if (duty?.kind !== 'route' || duty.paused) return `At ${name}`;
    return duty.waiting ? `Waiting for cargo at ${name}` : `Loading at ${name}`;
  }
  if (ship.destination !== null) {
    let from = ship.position as { x: number; z: number };
    let left = 0;
    for (const p of ship.waypoints!.slice(ship.waypointIndex)) { left += Math.hypot(p.x - from.x, p.z - from.z); from = p; }
    const minutes = left / (0.9 * ship.spec.maxSpeed * (ship.tow?.share ?? 1)) / 60;
    return `${ship.tow ? 'Under tow to' : 'To'} ${ports[ship.destination]!.name}: ${(left / 1000).toFixed(1)} km, ${Math.ceil(minutes)} min`;
  }
  return ship.throttleOrder === 0 ? 'Stopped' : 'You have the helm';
}
