/** A funnel trail is at most this many ship lengths long. */
export const TRAIL = 1.5;
/** Seconds of game time that smoke lasts at most, so that a ship lying still is not buried in it. */
const LONGEST = 11;

export interface Plume {
  /** Longest life of a puff, in seconds of game time. */
  life: number;
  /** Puffs for every second of game time. */
  rate: number;
  /** Metres that a puff widens every second. */
  grow: number;
}

/**
 * How a ship of this length smokes. `air` is how fast, in m/s, the air and the smoke in it slip past the funnel:
 * the faster, the shorter each puff lasts, so that the trail never grows longer than it should.
 */
export function plume(length: number, air: number, throttle: number, docked: boolean): Plume {
  const wide = 3 + 0.055 * length;
  const life = Math.min(LONGEST, (TRAIL * length - wide - 1) / Math.max(air, 0.1));
  return { life, rate: docked ? 1 : Math.max(3 + 9 * throttle, 45 / life), grow: wide / life };
}

/**
 * Things given off by something that moves. The screen may show only every tenth metre of its way when time runs fast,
 * so each is placed where and when it would have left. Calls `make` with the share of the frame that had passed.
 */
export function strew(owed: number, rate: number, seconds: number, make: (share: number) => void, most = 90): number {
  const total = owed + rate * seconds;
  const n = Math.min(most, Math.floor(total));
  for (let i = 1; i <= n; i++) make(n < Math.floor(total) ? i / n : (i - owed) / (total - owed));
  return total % 1;
}
