import './style.css';
import { TICK, SEA_STATES, createMilestoneOne, FREIGHTER_LOOP } from './sim/world';
import { View } from './render/view';
import { Controls } from './ui/controls';
import { Hud } from './ui/hud';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const { world, warship, cargo } = createMilestoneOne();
let controlled = warship;

function start(): void {
  const view = new View(canvas, world);
  const hud = new Hud();

  const controls = new Controls(canvas, {
    orbit: (dx, dy) => view.orbit(dx, dy),
    zoom: (factor) => view.zoom(factor),
    tap: (x, y) => {
      if (!world.gun(controlled.id)) return;
      const aim = view.pick(x, y, controlled);
      if (aim) world.setAim(controlled.id, aim);
    },
    helm: (throttle, rudder) => world.setHelm(controlled.id, throttle, rudder),
    trigger: (held) => world.setTrigger(warship.id, held && controlled === warship),
    scope: () => { if (controlled === warship) view.toggleScope(); },
    switchShip: () => {
      world.setTrigger(warship.id, false);
      // The freighter goes back to its route; the destroyer holds course and speed.
      if (controlled === cargo) world.setWaypoints(cargo.id, FREIGHTER_LOOP, 0.6);
      else if (view.scoped) view.toggleScope();
      controlled = controlled === warship ? cargo : warship;
      controls.sync(controlled.throttleOrder, controlled.waypoints ? 0 : controlled.rudderOrder);
      view.yaw = 0;
    },
    nextSea: () => world.setSeaState((world.seaState + 1) % SEA_STATES.length),
  });
  controls.sync(0, 0);
  window.addEventListener('resize', () => view.resize());

  let last = performance.now();
  let pending = 0;
  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    const ms = Math.max(0, now - last);
    last = now;
    const dt = Math.min(ms / 1000, 0.1); // after a pause, carry on rather than catch up
    controls.update(dt);
    pending += dt;
    while (pending >= TICK) { world.step(); pending -= TICK; }

    const aim = world.aim(controlled.id);
    view.render(controlled, aim, pending / TICK, ms);
    const at = view.aimPoint(aim);
    hud.reticle(at && view.project(at));
    hud.update(dt, world, controlled, controlled === warship ? cargo : warship, view.scoped,
      at && Math.hypot(at.x - controlled.position.x, at.z - controlled.position.z));
  };
  requestAnimationFrame(frame);
  if (import.meta.env.DEV) Object.assign(window, { game: { world, view } });
}

try {
  start();
} catch (error) {
  console.error(error);
  const message = document.getElementById('error')!;
  message.hidden = false;
  message.textContent = 'The 3D view could not start. Close other tabs, then reload this page.';
}
