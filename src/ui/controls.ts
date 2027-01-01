import { clamp } from '../sim/math';

const element = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found as T;
};

/** Slider that follows one finger. Value runs 0..1 along its long axis. */
class Slider {
  private pointer: number | null = null;
  constructor(
    private readonly track: HTMLElement, private readonly vertical: boolean,
    private readonly onMove: (value: number) => void, private readonly onRelease?: () => void,
  ) {
    track.addEventListener('pointerdown', (e) => {
      if (this.pointer !== null) return;
      this.pointer = e.pointerId;
      track.setPointerCapture(e.pointerId);
      this.move(e);
    });
    track.addEventListener('pointermove', (e) => { if (e.pointerId === this.pointer) this.move(e); });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = null;
      this.onRelease?.();
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
  }
  private move(e: PointerEvent): void {
    const r = this.track.getBoundingClientRect();
    const pad = 22; // half the knob
    this.onMove(clamp(this.vertical
      ? 1 - (e.clientY - r.top - pad) / (r.height - 2 * pad)
      : (e.clientX - r.left - pad) / (r.width - 2 * pad), 0, 1));
  }
  show(value: number): void { this.track.style.setProperty('--value', String(value)); }
}

export interface ControlHandlers {
  orbit(dx: number, dy: number): void;
  zoom(factor: number): void;
  tap(x: number, y: number): void;
  helm(throttle: number, rudder: number): void;
  trigger(held: boolean): void;
  scope(): void;
  switchShip(): void;
  nextSea(): void;
}

const ASTERN = 0.4;

/** Touch, mouse and keyboard. Turns gestures into calls on the handlers. */
export class Controls {
  throttle = 0;
  rudder = 0;
  private readonly throttleSlider: Slider;
  private readonly rudderSlider: Slider;
  private readonly keys = new Set<string>();

  constructor(canvas: HTMLCanvasElement, private readonly on: ControlHandlers) {
    this.throttleSlider = new Slider(element('throttle'), true, (v) => {
      let t = v * (1 + ASTERN) - ASTERN;
      if (Math.abs(t) < 0.06) t = 0;
      this.setHelm(t, this.rudder);
    });
    this.rudderSlider = new Slider(element('rudder'), false,
      (v) => this.setHelm(this.throttle, v * 2 - 1), () => this.setHelm(this.throttle, 0));

    this.bindView(canvas);
    const fire = element('fire');
    fire.addEventListener('pointerdown', (e) => { fire.setPointerCapture(e.pointerId); on.trigger(true); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      fire.addEventListener(type, () => on.trigger(false));
    }
    element('scope').addEventListener('click', () => on.scope());
    element('switch').addEventListener('click', () => on.switchShip());
    element('sea').addEventListener('click', () => on.nextSea());
    this.bindKeys();

    // Safari: no page zoom, text selection or long-press menu during play.
    for (const type of ['gesturestart', 'gesturechange', 'contextmenu', 'dblclick', 'selectstart']) {
      document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    }
    document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    window.addEventListener('blur', () => { this.keys.clear(); on.trigger(false); });
  }

  /** Show a ship's present orders without sending new ones. */
  sync(throttle: number, rudder: number): void {
    this.throttle = throttle;
    this.rudder = rudder;
    this.throttleSlider.show((throttle + ASTERN) / (1 + ASTERN));
    this.rudderSlider.show((rudder + 1) / 2);
  }

  private setHelm(throttle: number, rudder: number): void {
    this.sync(throttle, rudder);
    this.on.helm(throttle, rudder);
  }

  private bindView(canvas: HTMLCanvasElement): void {
    const fingers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    let started = 0;
    const spread = (): number => {
      const [a, b] = [...fingers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) { travelled = 0; started = e.timeStamp; } else travelled = Infinity;
    });
    canvas.addEventListener('pointermove', (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const before = spread();
      const dx = e.clientX - f.x;
      const dy = e.clientY - f.y;
      f.x = e.clientX;
      f.y = e.clientY;
      travelled += Math.hypot(dx, dy);
      if (fingers.size === 1) {
        if (travelled > 8) this.on.orbit(dx, dy);
      } else if (before > 0) this.on.zoom(spread() / before);
    });
    canvas.addEventListener('pointerup', (e) => {
      if (fingers.delete(e.pointerId) && travelled <= 8 && e.timeStamp - started < 500) this.on.tap(e.clientX, e.clientY);
    });
    canvas.addEventListener('pointercancel', (e) => fingers.delete(e.pointerId));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.on.zoom(Math.exp(-e.deltaY * 0.001)); }, { passive: false });
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Space') { e.preventDefault(); this.on.trigger(true); }
      if (e.code === 'KeyF') this.on.scope();
      if (e.code === 'KeyC') this.on.switchShip();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space') this.on.trigger(false);
      if (e.code === 'KeyA' || e.code === 'KeyD') this.setHelm(this.throttle, 0);
    });
  }

  update(dt: number): void {
    const held = (a: string, b: string): number => Number(this.keys.has(a)) - Number(this.keys.has(b));
    const t = held('KeyW', 'KeyS');
    const r = held('KeyD', 'KeyA');
    if (t || r) this.setHelm(clamp(this.throttle + t * dt * 0.5, -ASTERN, 1), r || this.rudder);
  }
}
