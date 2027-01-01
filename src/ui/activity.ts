import type { Ship } from '../sim/ship';
import type { World } from '../sim/world';

/** What a ship is doing, in a few words. Empty if there is nothing worth saying. */
export function activity(world: World, ship: Ship): string {
  if (ship.lost) return 'Sinking';
  if (ship.aground) return 'Aground. Go astern to get off.';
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
  if (ship.dockedAt !== null) {
    const { name } = ports[ship.dockedAt]!;
    if (duty?.kind !== 'route' || duty.paused) return `At ${name}`;
    return duty.waiting ? `Waiting for cargo at ${name}` : `Loading at ${name}`;
  }
  if (ship.destination !== null) {
    let from = ship.position as { x: number; z: number };
    let left = 0;
    for (const p of ship.waypoints!.slice(ship.waypointIndex)) { left += Math.hypot(p.x - from.x, p.z - from.z); from = p; }
    const minutes = left / (0.9 * ship.spec.maxSpeed) / 60;
    return `To ${ports[ship.destination]!.name}: ${(left / 1000).toFixed(1)} km, about ${Math.ceil(minutes)} min`;
  }
  return ship.throttleOrder === 0 ? 'Stopped' : 'You have the helm';
}
