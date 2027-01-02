import { GROUPS, LEVELS, type Group, type Level } from '../audio/mixer';
import { SETTINGS, SETTING_NAMES, type Setting } from '../render/quality';
import { byId, make, segments } from './dom';
import { readChoice, writeChoice } from './storage';

const SIZES = [['normal', 'Normal'], ['large', 'Large'], ['larger', 'Largest']] as const;
type Size = (typeof SIZES)[number][0];
/** The chosen text size, kept on this device. */
export const textSize = (): Size => SIZES.find(([s]) => s === readChoice('text'))?.[0] ?? 'normal';
export const applyTextSize = (): void => { document.documentElement.dataset.text = textSize(); };

/** What the menu shows and changes. Settings are read again each time it is drawn. */
export interface MenuActions {
  damage(): void;
  guide: (() => void) | null;
  practice(): void;
  /** Exercises while practising. */
  drills: readonly [string, () => void][];
  graphics: { get(): Setting; set(s: Setting): void };
  frameRate: { get(): boolean; set(on: boolean): void };
  test(): void;
  sound: { get(): boolean; set(on: boolean): void; level(group: Group): Level; setLevel(group: Group, level: Level): void };
  day: { get(): boolean; set(changing: boolean): void };
  weather: { get(): boolean; set(changing: boolean): void } | null;
  sea: { names: readonly string[]; get(): number; set(i: number): void } | null;
  saved: { export(): void; import(): void; again(): void } | null;
}

/** Everything that is needed only now and then, and the settings. */
export class MenuPanel {
  private readonly panel = byId('menu-panel');
  constructor(private readonly actions: MenuActions, private readonly inPractice: boolean) {}

  get open(): boolean { return !this.panel.hidden; }
  show(): void { this.panel.hidden = false; this.draw(); this.panel.querySelector('.scroll')!.scrollTop = 0; }
  hide(): void { this.panel.hidden = true; }

  private draw(): void {
    const a = this.actions;
    const scroll = this.panel.querySelector('.scroll')?.scrollTop ?? 0;
    const row = (label: string, control: HTMLElement): HTMLElement => make('div', { class: 'setting' }, make('span', { text: label }), control);
    const pick = <T>(label: string, options: readonly (readonly [T, string])[], now: T, set: (v: T) => void): HTMLElement =>
      row(label, segments(options, now, (v) => { set(v); this.draw(); }, label));
    const on = [[true, 'On'], [false, 'Off']] as const;
    const leave = (act: () => void) => (): void => { this.hide(); act(); };
    const parts = [
      make('button', { text: 'Damage and repair teams', icon: 'warning', on: leave(a.damage) }),
      ...(a.guide ? [make('button', { text: 'Show the guide', icon: 'help', on: leave(a.guide) })] : []),
      make('button', { text: this.inPractice ? 'Back to trading' : 'Weapons practice', icon: this.inPractice ? 'back' : 'target', on: a.practice }),
      ...a.drills.map(([text, act]) => make('button', { text, on: leave(act) })),
      make('h3', { text: 'Graphics' }),
      pick('Quality', SETTINGS.map((s) => [s, s === 'auto' ? 'Auto' : SETTING_NAMES[s]] as const), a.graphics.get(), (s) => a.graphics.set(s)),
      pick('Text size', SIZES, textSize(), (s) => { writeChoice('text', s); applyTextSize(); window.dispatchEvent(new Event('resize')); }),
      pick('Show the frame rate', on, a.frameRate.get(), (v) => a.frameRate.set(v)),
      make('button', { text: 'Graphics test', on: a.test }),
      make('h3', { text: 'Sound' }),
      pick('Sound', on, a.sound.get(), (v) => a.sound.set(v)),
      ...(a.sound.get() ? [
        ...GROUPS.map(([group, name]) => pick(name, LEVELS.map((l, i) => [i as Level, l] as const), a.sound.level(group), (v) => a.sound.setLevel(group, v))),
        make('p', {}, make('small', { text: 'Warnings are always heard while the sound is on.' })),
      ] : []),
      make('h3', { text: 'Time and weather' }),
      pick('Time of day', [[true, 'Changing'], [false, 'Always day']] as const, a.day.get(), (v) => a.day.set(v)),
      ...(a.weather ? [pick('Weather', [[true, 'Changing'], [false, 'Always fine']] as const, a.weather.get(), (v) => a.weather!.set(v))] : []),
      ...(a.sea ? [pick('Sea', a.sea.names.map((n, i) => [i, n] as const), a.sea.get(), (i) => a.sea!.set(i))] : []),
      ...(a.saved ? [make('h3', { text: 'Saved game' }), make('p', {}, make('small', { text: 'The game saves itself. A file is a copy to keep or to move to another iPad.' })),
        make('div', { class: 'pair' }, make('button', { text: 'Save to a file', on: a.saved.export }), make('button', { text: 'Load from a file', on: a.saved.import })),
        make('button', { text: 'Start again', on: a.saved.again })] : []),
      make('small', { class: 'version', text: `Version of ${__BUILT__}` }),
    ];
    this.panel.replaceChildren(make('header', {}, make('h2', { text: 'Menu' }), make('button', { class: 'square', icon: 'close', label: 'Close', on: () => this.hide() })), make('div', { class: 'scroll' }, ...parts));
    this.panel.querySelector('.scroll')!.scrollTop = scroll;
  }
}
