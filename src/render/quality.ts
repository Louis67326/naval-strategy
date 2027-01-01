export interface Effects {
  /** Size of the mirrored picture compared with the screen; 0 for none. */
  mirror: number;
  /** Samples of lit air along each line of sight; 0 for none. */
  shafts: number;
  clouds: number;
  shadow: number;
  trees: number;
  /** Share of the smoke, spray and sparks. */
  particles: number;
  /** Ships nearer than this many metres are drawn in every detail. */
  detail: number;
  glow: boolean;
}
export type Setting = 'auto' | 'low' | 'medium' | 'high';
export const SETTINGS: readonly Setting[] = ['auto', 'low', 'medium', 'high'];
export const SETTING_NAMES: Record<Setting, string> = { auto: 'Automatic', low: 'Low', medium: 'Medium', high: 'High' };

const HIGH: Effects = { mirror: 0.5, shafts: 14, clouds: 24, shadow: 2048, trees: 1, particles: 1, detail: 900, glow: true };
const LOW: Effects = { mirror: 0, shafts: 0, clouds: 10, shadow: 1024, trees: 0.45, particles: 0.35, detail: 260, glow: false };
export const EFFECTS: Record<Exclude<Setting, 'auto'>, Effects> = {
  high: HIGH,
  medium: { mirror: 0.35, shafts: 8, clouds: 16, shadow: 1024, trees: 0.7, particles: 0.65, detail: 550, glow: true },
  low: LOW,
};

/** One rung: how many pixels to draw for each point of the screen, and with which effects. */
export interface Rung { ratio: number; effects: Effects }

/** From cheapest to best. `start` is a rung any recent iPad should manage. */
export function ladder(setting: Setting, screen: number): { rungs: Rung[]; start: number } {
  const ratios = [0.7, 0.85, 1, 1.25, 1.5, 1.75, 2].filter((r) => r <= screen || r <= 1);
  const usual = ratios.filter((r) => r <= 1.5).length - 1;
  if (setting !== 'auto') return { rungs: ratios.map((ratio) => ({ ratio, effects: EFFECTS[setting] })), start: usual };
  // Given up one after another: light shafts, sharp reflections, trees and smoke, sharp shadows, and only then pixels and the rest.
  const less: Effects[] = [
    { ...HIGH, shafts: 0 },
    { ...HIGH, shafts: 0, mirror: 0.3 },
    { ...HIGH, shafts: 0, mirror: 0.3, trees: 0.6, particles: 0.55, detail: 550, clouds: 14 },
    { ...HIGH, shafts: 0, mirror: 0.3, trees: 0.6, particles: 0.55, detail: 550, clouds: 14, shadow: 1024 },
  ];
  const last = less.at(-1)!;
  const rungs: Rung[] = [
    ...ratios.slice(0, usual).map((ratio) => ({ ratio, effects: ratio < 1 ? LOW : last })),
    ...[...less].reverse().map((effects) => ({ ratio: ratios[usual]!, effects })),
    ...ratios.slice(usual).map((ratio) => ({ ratio, effects: HIGH })),
  ];
  return { rungs, start: usual + less.length };
}
