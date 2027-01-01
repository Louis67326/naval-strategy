import './style.css';
import { Vector3 } from 'three';
import type { Ship } from './sim/ship';
import {
  FREIGHTER_LOOP, SEA_STATES, TICK, createMilestoneOne, createTradingGame, loadGame, saveGame,
  type SimEvent, type World,
} from './sim/world';
import { View } from './render/view';
import { Chart } from './ui/chart';
import { Controls } from './ui/controls';
import { byId } from './ui/dom';
import { Hud, PortLabels } from './ui/hud';
import { PortPanel } from './ui/portPanel';
import { clearSave, downloadSave, pickSaveFile, readSave, writeSave } from './ui/storage';

const WARPS = [1, 5, 15];
const SAVE_EVERY_MS = 15_000;
/** Simulation may use this much of a frame; beyond it, sped-up time runs slower instead. */
const STEP_BUDGET_MS = 8;

const practice = location.hash === '#practice';
window.addEventListener('hashchange', () => location.reload());

function openWorld(): { world: World; notice: string | null } {
  if (practice) return { world: createMilestoneOne().world, notice: 'Gun practice: tap the freighter, then hold Fire.' };
  const saved = readSave();
  if (saved) {
    try {
      return { world: loadGame(saved), notice: 'Welcome back. Your game was restored.' };
    } catch (error) {
      console.error(error);
      writeBroken(saved);
      return { world: createTradingGame(), notice: 'Your saved game could not be read, so a new one was started.' };
    }
  }
  return { world: createTradingGame(), notice: 'Buy grain here, then sell it where the price is higher.' };
}
/** Keep an unreadable save aside rather than writing over it. */
function writeBroken(text: string): void {
  try { localStorage.setItem('naval-strategy-save-unreadable', text); } catch { /* no room */ }
}

function start(): void {
  const { world, notice } = openWorld();
  const view = new View(byId<HTMLCanvasElement>('scene'), world);
  const hud = new Hud();
  const labels = new PortLabels(world);
  let controlled: Ship = world.ships.find((s) => s.id === world.focusId) ?? world.ships[0]!;
  if (world.trade) world.focusId = controlled.id;
  let warp = 1;
  let saving = world.trade !== null;
  document.body.classList.toggle('practice', practice);

  const save = (): boolean => saving && writeSave(saveGame(world));
  const nextShip = (): Ship | null =>
    world.ships.length < 2 ? null : world.ships[(world.ships.indexOf(controlled) + 1) % world.ships.length]!;

  const chart = world.land ? new Chart(world, (port) => {
    const result = world.setCourse(controlled.id, port.id);
    if (result.ok) { chart!.hide(); portPanel!.hide(); }
    notify(result.message);
  }) : null;
  const portPanel = world.trade ? new PortPanel(world, () => { save(); }, () => openChart()) : null;
  const notify = (message: string): void => {
    if (portPanel?.open) portPanel.say(message); else hud.toast(message);
  };
  const openChart = (): void => { portPanel?.hide(); chart?.show(controlled); };

  const sail = (ship: Ship): void => {
    world.setTrigger(controlled.id, false);
    if (practice) {
      // The freighter goes back to its route; the destroyer holds course and speed.
      if (!world.gun(controlled.id)) world.setWaypoints(controlled.id, FREIGHTER_LOOP, 0.6);
    } else if (controlled.destination === null) {
      world.setHelm(controlled.id, 0, 0); // never leave a ship running unattended
    }
    if (view.scoped) view.toggleScope();
    controlled = ship;
    if (world.trade) world.focusId = ship.id;
    controls.sync(ship.throttleOrder, 0);
    view.yaw = 0;
    portPanel?.hide();
    chart?.hide();
    if (ship.dockedAt !== null) portPanel?.show(ship);
  };

  const controls = new Controls(byId<HTMLCanvasElement>('scene'), {
    orbit: (dx, dy) => view.orbit(dx, dy),
    zoom: (factor) => view.zoom(factor),
    tap: (x, y) => {
      if (!world.gun(controlled.id)) return;
      const aim = view.pick(x, y, controlled);
      if (aim) world.setAim(controlled.id, aim);
    },
    helm: (throttle, rudder) => {
      if (controlled.destination !== null) notify('You have the helm. Course cancelled.');
      world.setHelm(controlled.id, throttle, rudder);
      if (throttle !== 0) portPanel?.hide();
    },
    trigger: (held) => world.setTrigger(controlled.id, held),
    scope: () => { if (world.gun(controlled.id)) view.toggleScope(); },
    switchShip: () => { const next = nextShip(); if (next) sail(next); },
    nextSea: () => world.setSeaState((world.seaState + 1) % SEA_STATES.length),
  });
  controls.sync(controlled.throttleOrder, 0);

  const tap = (id: string, action: () => void): void => byId(id).addEventListener('click', action);
  tap('chart', () => { if (chart?.open) chart.hide(); else openChart(); });
  tap('warp', () => { warp = WARPS[(WARPS.indexOf(warp) + 1) % WARPS.length]!; });
  tap('port', () => {
    if (controlled.dockedAt === null && !world.dock(controlled.id)) return;
    chart?.hide();
    portPanel?.show(controlled);
  });
  tap('menu', () => { byId('menu-panel').hidden = !byId('menu-panel').hidden; });
  tap('mode', () => { save(); location.hash = practice ? '' : '#practice'; });
  tap('export', () => downloadSave(saveGame(world)));
  tap('import', () => void pickSaveFile().then((text) => {
    if (!text) return;
    try { loadGame(text); } catch { notify('That file is not a saved game this version can read.'); return; }
    if (!writeSave(text)) { notify('The save could not be stored on this iPad.'); return; }
    saving = false;
    location.reload();
  }));
  tap('new-game', () => {
    if (!confirm('Start again? Your money and ships will be lost.')) return;
    saving = false;
    clearSave();
    location.reload();
  });
  byId('mode').textContent = practice ? 'Back to trading' : 'Gun practice';

  const report = (event: SimEvent): void => {
    if (event.type === 'docked') {
      const port = world.land!.ports[event.portId]!;
      const ship = world.ship(event.shipId);
      warp = 1;
      if (ship === controlled) {
        controls.sync(0, 0); // or the next touch of the rudder would repeat the old speed
        chart?.hide();
        portPanel!.show(ship);
      }
      notify(`${ship.name} docked at ${port.name}.`);
      save();
    } else if (event.type === 'aground') {
      notify(`${world.ship(event.shipId).name} is aground. Go astern to get off.`);
      warp = 1;
    } else if (event.type === 'delivered') {
      notify(`${world.ship(event.shipId).name} is ready at ${world.land!.ports[event.portId]!.name}.`);
      save();
    } else if (event.type === 'advance') {
      notify('You were nearly out of money, so the harbour master advanced you $20,000.');
    }
  };

  window.addEventListener('resize', () => view.resize());
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  window.addEventListener('pagehide', save);
  if (controlled.dockedAt !== null) portPanel?.show(controlled);
  if (notice) notify(notice);

  let last = performance.now();
  let lastSave = last;
  let pending = 0;
  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    const ms = Math.max(0, now - last);
    last = now;
    const dt = Math.min(ms / 1000, 0.1); // after a pause, carry on rather than catch up
    controls.update(dt);
    pending += dt * warp;
    const began = performance.now();
    while (pending >= TICK) {
      world.step();
      pending -= TICK;
      if (warp > 1 && performance.now() - began > STEP_BUDGET_MS) pending %= TICK;
    }
    const events = world.drainEvents();
    events.forEach(report);
    if (controlled.destination !== null) controls.sync(controlled.throttleOrder, 0);

    const aim = world.aim(controlled.id);
    view.render(controlled, aim, pending / TICK, ms, events);
    const at = view.aimPoint(aim);
    hud.reticle(at && view.project(at));
    labels.update(controlled, (x, y, z) => view.project(new Vector3(x, y, z)));
    const refreshed = hud.update(dt, {
      world, ship: controlled, next: nextShip(), scoped: view.scoped, warp,
      aimRange: at && Math.hypot(at.x - controlled.position.x, at.z - controlled.position.z),
    });
    if (refreshed) { chart?.refresh(); portPanel?.refresh(); }
    if (now - lastSave > SAVE_EVERY_MS) { lastSave = now; save(); }
  };
  requestAnimationFrame(frame);
  if (import.meta.env.DEV) Object.assign(window, { game: { world, view } });
}

try {
  start();
} catch (error) {
  console.error(error);
  const message = byId('error');
  message.hidden = false;
  message.textContent = 'The 3D view could not start. Close other tabs, then reload this page.';
}
