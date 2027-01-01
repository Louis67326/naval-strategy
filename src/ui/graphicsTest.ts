import type { Ship } from '../sim/ship';
import { CARGO_SHIP, CONTAINER_SHIP, FRIGATE, PATROL_SHIP, WARSHIP } from '../sim/shipSpec';
import type { WeatherKind } from '../sim/weather';
import type { World } from '../sim/world';
import { MIDDAY } from '../render/daylight';
import { EFFECTS, type Effects } from '../render/quality';
import type { View } from '../render/view';
import { byId, make } from './dom';

const SETTLE = 2;
const WATCH = 7;
const SCENES: { name: string; weather: WeatherKind; phase: number; sea: boolean; battle?: boolean }[] = [
  { name: 'Harbour by day', weather: 'fine', phase: MIDDAY, sea: false },
  { name: 'Harbour at night', weather: 'fine', phase: 0.84, sea: false },
  { name: 'Open sea at sunset', weather: 'fine', phase: 0.64, sea: true },
  { name: 'Open sea in fog', weather: 'fog', phase: MIDDAY, sea: true },
  { name: 'Open sea in a storm', weather: 'storm', phase: MIDDAY, sea: true },
  { name: 'Battle with 20 ships', weather: 'fine', phase: 0.2, sea: true, battle: true },
];
const { high } = EFFECTS;
/** Every effect, with the picture as it is without that effect. */
const PARTS: [string, Effects][] = [
  ['Reflections', { ...high, mirror: 0 }],
  ['Light shafts', { ...high, shafts: 0 }],
  ['Clouds, most of them', { ...high, clouds: 2 }],
  ['Glow', { ...high, glow: false }],
  ['Most of the trees', { ...high, trees: 0.1 }],
];
const BATTLE_PARTS: [string, Effects][] = [
  ['Smoke, fire and spray', { ...high, particles: 0 }],
  ['Detailed ships', { ...high, detail: 0 }],
];

/** Shows the same scenes each time, and says how fast each was and what each effect costs. */
export class GraphicsTest {
  private scene = -1;
  private since = 0;
  private frames: number[] = [];
  /** The first frame of a scene also holds the time taken to set it up. */
  private fresh = true;
  private readonly rows: [string, string][] = [];
  private done = false;
  private readonly title = make('p');

  constructor(private readonly world: World, private readonly ship: Ship, private readonly view: View) {
    document.body.classList.add('testing');
    byId('test-panel').replaceChildren(make('h2', { text: 'Graphics test' }), this.title);
    byId('test-panel').hidden = false;
    world.weather!.changing = false;
    const port = world.land!.ports[ship.dockedAt ?? 0]!;
    [WARSHIP, CONTAINER_SHIP].forEach((spec, i) => {
      const out = 420 + 500 * i;
      const other = world.addShip(spec, port.centre.x + port.seaward.x * out, port.centre.z + port.seaward.z * out, 1);
      world.setHelm(other.id, 0.5, 0);
    });
    this.next();
  }

  private readonly fighters: { ship: Ship; x: number; z: number }[] = [];
  /** Warships in two lines firing at the sea near each other, some of them on fire. */
  private startBattle(): void {
    const { x, z } = this.ship.position;
    for (let i = 0; i < 19; i++) {
      const spec = [WARSHIP, FRIGATE, PATROL_SHIP, FRIGATE, CARGO_SHIP][i % 5]!;
      const side = i % 2 ? 1 : -1;
      const at = { x: x + (Math.floor(i / 2) - 4.5) * 190, z: z + side * (230 + 90 * (i % 3)) };
      const ship = this.world.addShip(spec, at.x, at.z, Math.PI / 2);
      this.world.setHelm(ship.id, 0.7, 0);
      this.fighters.push({ ship, x: at.x + 140, z: z + side * 60 });
    }
  }
  private keepFighting(): void {
    this.fighters.forEach(({ ship, x, z }, i) => {
      this.world.setAim(ship.id, { kind: 'point', x, z });
      this.world.setTrigger(ship.id, true);
      if (i % 5 === 0) ship.damage.fire[3] = 0.8;
    });
  }

  private next(): void {
    this.scene++;
    this.since = 0;
    this.frames = [];
    this.fresh = true;
    const s = SCENES[this.scene];
    if (!s) { this.finish(); return; }
    this.title.textContent = `${s.name}, ${this.scene + 1} of ${SCENES.length}`;
    if (s.sea && this.ship.dockedAt !== null) {
      this.world.place(this.ship, 1000, -4200, { x: 6000, z: -6000 });
      this.world.setHelm(this.ship.id, 1, 0);
    }
    if (s.battle) this.startBattle();
    this.world.weather!.become(s.weather);
    this.view.phase = s.phase;
    this.view.weather.started = false;
    this.view.yaw = 2.1;
    this.view.pitch = 0.12;
  }

  /** Once per drawn frame, with its length in milliseconds. */
  frame(ms: number): void {
    if (this.done) return;
    if (this.fresh) { this.fresh = false; return; }
    this.since += ms / 1000;
    this.view.yaw += ms * 0.00012;
    this.keepFighting();
    if (this.since > SETTLE) this.frames.push(ms);
    if (this.since < SETTLE + WATCH || this.frames.length < 5) return;
    const sorted = [...this.frames].sort((a, b) => a - b);
    const average = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    this.rows.push([SCENES[this.scene]!.name, `${Math.round(1000 / average)} fps, slowest frame ${Math.round(sorted.at(-1)!)} ms`]);
    if (this.scene === 0) this.price(PARTS);
    if (SCENES[this.scene]!.battle) this.price(BATTLE_PARTS);
    this.next();
  }

  private readonly costs: [string, string][] = [];
  private price(parts: typeof PARTS): void {
    const { view } = this;
    const first = view.measure(high, 1);
    const times = Math.max(1, Math.min(40, Math.round(400 / first)));
    const all = view.measure(high, times);
    this.costs.push([parts === PARTS ? 'Harbour by day, whole picture on High' : 'Battle, whole picture on High', `${all.toFixed(1)} ms of 16.7`]);
    for (const [name, without] of parts) this.costs.push([name, `${Math.max(0, all - view.measure(without, times)).toFixed(1)} ms`]);
  }

  private finish(): void {
    this.done = true;
    const canvas = byId<HTMLCanvasElement>('scene');
    const list = (rows: [string, string][]): HTMLElement =>
      make('div', { class: 'results' }, ...rows.map(([a, b]) => make('div', {}, make('span', { text: a }), make('span', { text: b }))));
    byId('test-panel').replaceChildren(
      make('h2', { text: 'Graphics test: results' }),
      list(this.rows), make('h3', { text: 'What each effect costs' }), list(this.costs),
      make('p', { text: `Drawn with ${canvas.width} × ${canvas.height} pixels.` }),
      make('p', { text: 'Take a screenshot of this page if you want to report it.' }),
      make('div', { class: 'choices' },
        make('button', { text: 'Run again', on: () => location.reload() }),
        make('button', { text: 'Back to the game', on: () => { location.hash = ''; } })),
    );
  }
}
