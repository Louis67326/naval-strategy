import { add, clamp, scale, sub, vec, type Vec3 } from './math';
import type { Ship } from './ship';

/** Ship seen from above as a rounded bar: a centreline segment with a radius. */
function spine(ship: Ship): { a: Vec3; b: Vec3; radius: number } {
  const radius = ship.spec.beam / 2;
  const f = ship.forward;
  const reach = ship.spec.length / 2 - radius;
  const midships = ship.toWorld(vec()); // not the centre of gravity, which sits further aft
  const c = vec(midships.x, 0, midships.z);
  return { a: add(c, vec(-f.x * reach, 0, -f.z * reach)), b: add(c, vec(f.x * reach, 0, f.z * reach)), radius };
}

const along = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));
const flatDot = (a: Vec3, b: Vec3): number => a.x * b.x + a.z * b.z;

function closestPoints(p: { a: Vec3; b: Vec3 }, q: { a: Vec3; b: Vec3 }): [Vec3, Vec3] {
  const d1 = sub(p.b, p.a);
  const d2 = sub(q.b, q.a);
  const r = sub(p.a, q.a);
  const a = flatDot(d1, d1);
  const e = flatDot(d2, d2);
  const b = flatDot(d1, d2);
  const c = flatDot(d1, r);
  const f = flatDot(d2, r);
  const denom = a * e - b * b;
  let s = denom > 1e-6 ? clamp((b * f - c * e) / denom, 0, 1) : 0.5;
  const t = clamp((b * s + f) / e, 0, 1);
  s = clamp((b * t - c) / a, 0, 1);
  return [along(p.a, p.b, s), along(q.a, q.b, t)];
}

/** Clear water between two hulls so many seconds from now, if both hold course and speed. Negative when they touch. */
export function clearance(a: Ship, b: Ship, seconds = 0): { gap: number; towards: Vec3; point: Vec3 } {
  const pa = spine(a);
  const pb = spine(b);
  const drift = scale(sub(b.velocity, a.velocity), seconds);
  const [ca, cb] = closestPoints(pa, { a: add(pb.a, drift), b: add(pb.b, drift) });
  const towards = sub(cb, ca);
  return { gap: Math.hypot(towards.x, towards.z) - pa.radius - pb.radius, towards, point: scale(add(ca, cb), 0.5) };
}

/**
 * Two ships that steer themselves have come too close to miss each other by the rudder alone. Engines full astern, tugs and thrusters
 * take off their speed towards each other, just hard enough that they stop short.
 */
export function fendOff(a: Ship, b: Ship, held: Ship | null, dt: number): void {
  const { gap, towards, point } = clearance(a, b);
  if (gap > 70 || gap < 0) return;
  const size = Math.hypot(towards.x, towards.z) || 1;
  const normal = vec(towards.x / size, 0, towards.z / size);
  const closing = flatDot(sub(a.velocityAt(point), b.velocityAt(point)), normal);
  if (closing <= 0) return;
  const need = closing ** 2 / (2 * Math.max(0.5, gap - 5));
  if (need < 0.03) return;
  const change = Math.min(need * 1.1, 2) * dt;
  // A ship can brake, but hardly move sideways, so the one that points at the other does most. Small ones find it easier.
  const able = (s: Ship): number => { const f = s.forward; return (flatDot(f, normal) ** 2 + 0.05) / Math.cbrt(s.mass); };
  const share = held === a ? 0 : held === b ? 1 : able(a) / (able(a) + able(b));
  a.velocity = sub(a.velocity, scale(normal, change * share));
  b.velocity = add(b.velocity, scale(normal, change * (1 - share)));
}

export interface Contact { point: Vec3; /** Speed of approach, m/s. */ closing: number }

/** Push two overlapping ships apart and stop them closing. One of them may be held where it is. Returns the contact, if any. */
export function collideShips(a: Ship, b: Ship, held: Ship | null = null): Contact | null {
  const pa = spine(a);
  const pb = spine(b);
  const [ca, cb] = closestPoints(pa, pb);
  const gap = sub(cb, ca);
  const distance = Math.hypot(gap.x, gap.z);
  const overlap = pa.radius + pb.radius - distance;
  if (overlap <= 0) return null;

  // Centrelines crossing gives no direction; fall back to the line between centres.
  const axis = distance > 0.01 ? gap : sub(b.position, a.position);
  const size = Math.hypot(axis.x, axis.z) || 1;
  const normal = vec(axis.x / size, 0, axis.z / size);

  const share = held === a ? 0 : held === b ? 1 : b.mass / (a.mass + b.mass);
  a.position = sub(a.position, scale(normal, overlap * share));
  b.position = add(b.position, scale(normal, overlap * (1 - share)));

  const contact = scale(add(ca, cb), 0.5);
  const closing = flatDot(sub(a.velocityAt(contact), b.velocityAt(contact)), normal);
  if (closing > 0) {
    const lever = (s: Ship): number => {
      const r = sub(contact, s.position);
      return (r.z * normal.x - r.x * normal.z) ** 2 / s.yawInertia;
    };
    const give = (s: Ship): number => (s === held ? 0 : 1 / s.mass + lever(s));
    const impulse = (1.1 * closing) / (give(a) + give(b));
    if (a !== held) a.applyImpulse(scale(normal, -impulse), contact);
    if (b !== held) b.applyImpulse(scale(normal, impulse), contact);
  }
  return { point: contact, closing: Math.max(0, closing) };
}
