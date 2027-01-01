import './style.css';
import { Vector3 } from 'three';
import type { Ship } from './sim/ship';
import { CARGO_SHIP, SUBMARINE } from './sim/shipSpec';
import {
  FREIGHTER_LOOP, SEA_STATES, TICK, createMilestoneOne, createTradingGame, loadGame, saveGame,
  type SimEvent, type World,
} from './sim/world';
import { Sound } from './audio/sound';
import { View } from './render/view';
import { DUTY } from './ui/activity';
import { Chart } from './ui/chart';
import { Controls } from './ui/controls';
import { DamagePanel } from './ui/damagePanel';
import { byId } from './ui/dom';
import { ArmsPanel } from './ui/armsPanel';
import { Guide } from './ui/guide';
import { Hud, PortLabels, ShipLabels, ThreatMarks } from './ui/hud';
import { RaidPanel } from './ui/raidPanel';
import { PortPanel } from './ui/portPanel';
import { MIDDAY } from './render/daylight';
import { SETTINGS, SETTING_NAMES, type Setting } from './render/quality';
import { GraphicsTest } from './ui/graphicsTest';
import { clearSave, downloadSave, pickSaveFile, readChoice, readSave, writeChoice, writeSave } from './ui/storage';

const WARPS = [1, 5, 15, 30];
/** From this speed up, simple physics will do: waves go by too fast to see. */
const COARSE_WARP = 30;
const SAVE_EVERY_MS = 15_000;
/** Simulation may use this much of a frame; beyond it, sped-up time runs slower instead. */
const STEP_BUDGET_MS = 8;

const practice = location.hash === '#practice';
const testing = location.hash === '#test';
/** The same sea for every graphics test, so that results can be compared. */
const TEST_SEED = 42;
window.addEventListener('hashchange', () => location.reload());

/** A different sea full of ships every time. */
const newSeed = (): number => 1 + Math.floor(Math.random() * 1e6);

function openWorld(): { world: World; notice: string | null; fresh?: boolean } {
  if (practice) {
    const { world } = createMilestoneOne();
    world.addShip(SUBMARINE, -900, 700, 0.6);
    return { world, notice: 'Weapons practice: tap the freighter, then hold Fire. Attack drill is in the menu.' };
  }
  if (testing) return { world: createTradingGame(TEST_SEED, true), notice: null };
  const saved = readSave();
  if (saved) {
    try {
      return { world: loadGame(saved), notice: 'Welcome back. Your game was restored.' };
    } catch (error) {
      console.error(error);
      writeBroken(saved);
      return { world: createTradingGame(newSeed(), true), notice: 'Your saved game could not be read, so a new one was started.' };
    }
  }
  return { world: createTradingGame(newSeed(), true), notice: Guide.finished ? 'Buy grain here, then sell it where the price is higher.' : null, fresh: true };
}
/** Keep an unreadable save aside rather than writing over it. */
function writeBroken(text: string): void {
  try { localStorage.setItem('naval-strategy-save-unreadable', text); } catch { /* no room */ }
}

function start(): void {
  const { world, notice, fresh } = openWorld();
  let setting = SETTINGS.find((s) => s === readChoice('graphics')) ?? 'auto' as Setting;
  const view = new View(byId<HTMLCanvasElement>('scene'), world, setting);
  if (readChoice('day') === 'fixed') view.phase = MIDDAY;
  const hud = new Hud();
  const sound = new Sound();
  const guide = world.trade && !testing ? new Guide(world) : null;
  if (Guide.going || (fresh && !Guide.finished)) guide?.start();
  const labels = new PortLabels(world);
  const shipLabels = world.trade ? new ShipLabels(world) : null;
  const marks = new ThreatMarks(world);
  let controlled: Ship = world.mine.find((s) => s.id === world.focusId) ?? world.mine[0]!;
  if (world.trade) world.focusId = controlled.id;
  let warp = 1;
  let paused = false;
  let saving = world.trade !== null && !testing;
  document.body.classList.toggle('practice', practice);

  const save = (): boolean => saving && writeSave(saveGame(world));
  const damagePanel = new DamagePanel(world);
  /** The next ship still afloat, going round the fleet. */
  const nextShip = (): Ship | null => {
    const { mine } = world;
    const at = mine.indexOf(controlled);
    const order = [...mine.slice(at + 1), ...mine.slice(0, Math.max(0, at))];
    return order.find((s) => !s.lost) ?? null;
  };

  const chart = world.land ? new Chart(world, {
    sail: (ship) => sail(ship),
    changed: () => { save(); },
    // With the ship you are steering on its way, back to the view from the bridge.
    sent: (ship, message) => { if (ship === controlled) { chart!.hide(); notify(message); } },
    ordered: (ship) => { if (ship === controlled) controls.sync(controlled.throttleOrder, 0); },
  }, view.portraits) : null;
  const portPanel = world.trade ? new PortPanel(world, () => { save(); }, () => openChart(),
    () => { const next = nextShip(); if (next) sail(next); }, () => sound.coins(), view.portraits) : null;
  const notify = (message: string): void => {
    if (portPanel?.open) portPanel.say(message); else if (chart?.open) chart.say(message); else hud.toast(message);
  };
  const arms = new ArmsPanel(world, (message) => notify(message));
  const raidPanel = world.trade ? new RaidPanel(world, {
    done: (result) => { notify(result.message); save(); },
    captured: () => { if (view.scoped) view.toggleScope(); },
  }) : null;
  const openChart = (): void => { portPanel?.hide(); damagePanel.hide(); chart?.show(controlled); };

  /** Working a route or escorting by itself. */
  const onDuty = (ship: Ship): boolean => ship.duty !== null && !ship.duty.paused;

  const sail = (ship: Ship): void => {
    world.setTrigger(controlled.id, false);
    if (!world.ships.includes(controlled)) {
      // She has gone down; there is nobody left to give orders to.
    } else if (practice) {
      // The freighter goes back to its route; the destroyer holds course and speed.
      if (controlled.spec === CARGO_SHIP) world.setWaypoints(controlled.id, FREIGHTER_LOOP, 0.6);
    } else if (controlled.destination === null && !onDuty(controlled)) {
      world.setHelm(controlled.id, 0, 0); // never leave a ship running unattended
    }
    if (view.scoped) view.toggleScope();
    controlled = ship;
    if (world.trade) world.focusId = ship.id;
    controls.sync(ship.throttleOrder, 0);
    view.yaw = 0;
    portPanel?.hide();
    chart?.hide();
    damagePanel.hide();
    if (ship.dockedAt !== null && !onDuty(ship)) portPanel?.show(ship);
  };

  const controls = new Controls(byId<HTMLCanvasElement>('scene'), {
    orbit: (dx, dy) => view.orbit(dx, dy),
    zoom: (factor) => view.zoom(factor),
    tap: (x, y) => {
      if (!world.weapons(controlled.id)) return;
      const aim = view.pick(x, y, controlled);
      if (!aim) return;
      world.setAim(controlled.id, aim);
      // Holes at the waterline sink a merchant, and its cargo with it.
      if (aim.kind === 'ship' && world.ship(aim.shipId).foreign?.role === 'merchant') world.setAimHeight(controlled.id, 'deck');
    },
    helm: (throttle, rudder) => {
      if (onDuty(controlled)) notify(`You have the helm. The ${DUTY[controlled.duty!.kind].name} is interrupted.`);
      else if (controlled.destination !== null) notify('You have the helm. Course cancelled.');
      world.setHelm(controlled.id, throttle, rudder);
      if (throttle !== 0) portPanel?.hide();
    },
    trigger: (held) => world.setTrigger(controlled.id, held),
    scope: () => { if (controlled.spec.guns) view.toggleScope(); },
    switchShip: () => { const next = nextShip(); if (next) sail(next); },
    nextSea: () => world.setSeaState((world.seaState + 1) % SEA_STATES.length),
  });
  controls.sync(controlled.throttleOrder, 0);

  const tap = (id: string, action: () => void): void => byId(id).addEventListener('click', action);
  tap('chart', () => { if (chart?.open) chart.hide(); else openChart(); });
  tap('damage', () => {
    if (damagePanel.open) { damagePanel.hide(); return; }
    chart?.hide();
    portPanel?.hide();
    damagePanel.show(controlled);
  });
  tap('shell', () => {
    const arm = world.weapons(controlled.id);
    if (arm) world.setShell(controlled.id, arm.shell === 'HE' ? 'AP' : 'HE');
  });
  tap('height', () => {
    const arm = world.weapons(controlled.id);
    if (arm) world.setAimHeight(controlled.id, arm.height === 'deck' ? 'waterline' : 'deck');
  });
  tap('drill', () => {
    byId('menu-panel').hidden = true;
    world.drill(controlled.id);
    damagePanel.show(controlled);
  });
  tap('attack', () => { byId('menu-panel').hidden = true; world.ordnance.drill(controlled.id); });
  tap('pause', () => { paused = !paused; });
  tap('resume', () => { world.fleet!.resume(controlled.id); portPanel?.hide(); save(); });
  tap('warp', () => { paused = false; warp = WARPS[(WARPS.indexOf(warp) + 1) % WARPS.length]!; });
  tap('port', () => {
    if (controlled.dockedAt === null && !world.dock(controlled.id)) return;
    chart?.hide();
    damagePanel.hide();
    portPanel?.show(controlled);
  });
  tap('menu', () => { byId('menu-panel').hidden = !byId('menu-panel').hidden; });
  const soundText = (): void => { byId('sound').textContent = `Sound: ${sound.on ? 'on' : 'off'}`; };
  soundText();
  tap('sound', () => { sound.toggle(); soundText(); });
  const graphicsText = (): void => {
    byId('graphics').textContent = `Graphics: ${SETTING_NAMES[setting]}`;
    byId('day-mode').textContent = `Time of day: ${view.phase === null ? 'changing' : 'always day'}`;
  };
  graphicsText();
  tap('graphics', () => {
    setting = SETTINGS[(SETTINGS.indexOf(setting) + 1) % SETTINGS.length]!;
    writeChoice('graphics', setting);
    view.quality = setting;
    graphicsText();
  });
  tap('day-mode', () => {
    view.phase = view.phase === null ? MIDDAY : null;
    writeChoice('day', view.phase === null ? 'changing' : 'fixed');
    graphicsText();
  });
  tap('test', () => { save(); location.hash = '#test'; });
  tap('weather-mode', () => { world.weather!.setChanging(!world.weather!.changing); save(); });
  tap('show-guide', () => { byId('menu-panel').hidden = true; guide!.start(); });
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
  byId('mode').textContent = practice ? 'Back to trading' : 'Weapons practice';

  /** Practice never runs out of ships. */
  const replaceTarget = (lostId: number): void => {
    const wasPlayer = lostId === controlled.id;
    const { x, z } = controlled.position;
    const spec = wasPlayer ? controlled.spec : world.ships.some((s) => s.spec === CARGO_SHIP) ? SUBMARINE : CARGO_SHIP;
    const ship = world.addShip(spec, wasPlayer ? x : x + 900, wasPlayer ? z + 400 : z - 1200, 1.4);
    if (spec === CARGO_SHIP) world.setWaypoints(ship.id, [[1400, -1400], [1400, 1400], [-1400, 1400], [-1400, -1400]]
      .map(([dx, dz]) => ({ x: x + dx!, z: z + dz! })), 0.6);
    if (wasPlayer) sail(ship);
  };

  const report = (event: SimEvent): void => {
    // What happens to other people's ships is their business, unless it is news.
    const own = (id: number): boolean => world.ships.some((s) => s.id === id && !s.foreign);
    if (event.type === 'news') {
      notify(event.message);
      if (event.urgent) warp = 1;
      return;
    }
    if (event.type === 'incoming') {
      if (!own(event.shipId) || practice && event.shipId !== controlled.id) return;
      warp = 1;
      const what = event.kind === 'missile' ? 'Missile' : 'Torpedo';
      notify(event.shipId !== controlled.id ? `${what} heading for ${world.ship(event.shipId).name}.`
        : event.kind === 'missile' ? 'Missile coming! Tap Decoys when it is close.' : 'Torpedo coming! Turn away, go fast and tap Decoys.');
      return;
    }
    if (event.type === 'explosion') {
      const hit = world.ships.find((s) => s.id === event.shipId);
      if (!hit) return;
      const known = !hit.foreign || (world.contacts!.list.get(hit.id)?.identified ?? false);
      if (own(hit.id) || Math.hypot(hit.position.x - controlled.position.x, hit.position.z - controlled.position.z) < 10_000) {
        notify(`${known ? hit.name : 'The target'} was hit by a ${event.kind}.`);
      }
      return;
    }
    if (event.type === 'alongside') {
      if (!own(event.shipId)) return;
      warp = 1;
      const raider = world.ship(event.shipId);
      notify(raider === controlled ? 'Alongside. Choose what to take.' : `${raider.name} is alongside its prey. Switch to it to choose what to take.`);
      return;
    }
    if ((event.type === 'docked' || event.type === 'aground' || event.type === 'lost') && !own(event.shipId)) return;
    if ((event.type === 'sold' || event.type === 'delivered') && !own(event.shipId)) return;
    if (event.type === 'collision' && ![event.shipId, event.otherId].every((id) => world.ships.some((s) => s.id === id))) return;
    if (event.type === 'collision' && !own(event.shipId) && !own(event.otherId)) return;
    if (event.type === 'docked' && onDuty(world.ship(event.shipId))) {
      if (event.shipId === controlled.id) controls.sync(0, 0);
    } else if (event.type === 'sold') {
      if (event.shipId === controlled.id) notify(event.message);
    } else if (event.type === 'docked') {
      const port = world.land!.ports[event.portId]!;
      const ship = world.ship(event.shipId);
      warp = 1;
      if (ship === controlled) {
        controls.sync(0, 0); // or the next touch of the rudder would repeat the old speed
        chart?.hide();
        damagePanel.hide();
        portPanel!.show(ship);
      }
      notify(`${ship.name} docked at ${port.name}.`);
      save();
    } else if (event.type === 'aground') {
      notify(`${world.ship(event.shipId).name} is aground. Go astern to get off, or send a tug.`);
      warp = 1;
    } else if (event.type === 'collision') {
      notify(`${world.ship(event.shipId).name} has collided with ${world.ship(event.otherId).name}.`);
      warp = 1;
    } else if (event.type === 'lost') {
      warp = 1;
      const given = event.replacementId === null ? '' : ' The harbour master has lent you a coaster.';
      notify(`${event.name} is going down.${given}`);
      if (event.shipId === controlled.id) {
        if (view.scoped) view.toggleScope();
        controls.sync(0, 0);
        chart?.hide();
        portPanel?.hide();
      }
      save();
    } else if (event.type === 'sunk') {
      if (practice) replaceTarget(event.shipId);
      if (event.shipId === controlled.id) { const next = nextShip() ?? (world.trade ? world.mine[0] : world.ships[0]); if (next) sail(next); }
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
  const test = testing ? new GraphicsTest(world, controlled, view) : null;
  if (!testing && controlled.dockedAt !== null && !onDuty(controlled)) portPanel?.show(controlled);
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
    world.coarse = warp >= COARSE_WARP;
    if (!paused) pending += dt * warp;
    const began = performance.now();
    while (pending >= TICK) {
      world.step();
      pending -= TICK;
      if (warp > 1 && performance.now() - began > STEP_BUDGET_MS) pending %= TICK;
    }
    const events = world.drainEvents();
    events.forEach(report);
    const ears = view.camera.position;
    for (const e of events) sound.handle(e, ears, (id) => world.ships.some((s) => s.id === id && !s.foreign));
    sound.update(world, controlled, 1 / (1 + Math.max(0, ears.distanceTo(new Vector3(controlled.position.x, 0, controlled.position.z)) - 150) / 300), paused);
    if (controlled.destination !== null || onDuty(controlled)) controls.sync(controlled.throttleOrder, 0);

    const aim = world.aim(controlled.id);
    view.render(controlled, aim, pending / TICK, ms, events);
    test?.frame(ms);
    const at = view.aimPoint(aim);
    hud.reticle(at && view.project(at));
    labels.update(controlled, (x, y, z) => view.project(new Vector3(x, y, z)));
    marks.update(controlled, (x, y, z) => view.project(new Vector3(x, y, z)));
    shipLabels?.update(controlled, (x, y, z) => view.project(new Vector3(x, y, z)));
    const refreshed = hud.update(dt, {
      world, ship: controlled, next: nextShip(), scoped: view.scoped, warp, paused,
      aimRange: at && Math.hypot(at.x - controlled.position.x, at.z - controlled.position.z),
    });
    if (refreshed) {
      arms.refresh(controlled);
      raidPanel?.refresh(controlled, chart!.open || portPanel!.open || damagePanel.open);
      if (guide && chart) chart.hint = guide.refresh(controlled, { port: portPanel!.open, map: chart.open, chosen: chart.chosen, warp, shop: chart.shopping });
      damagePanel.refresh(); chart?.refresh(); portPanel?.refresh();
    }
    if (now - lastSave > SAVE_EVERY_MS) { lastSave = now; save(); }
  };
  requestAnimationFrame(frame);
  if (import.meta.env.DEV) Object.assign(window, { game: { world, view } });
}

// Keeps a copy of the game on the device, so that it starts without a connection.
if (import.meta.env.PROD && 'serviceWorker' in navigator) watchForUpdates();

/** An app on the Home Screen can stay open for days, so it looks for a newer version itself and offers it. */
function watchForUpdates(): void {
  const { serviceWorker } = navigator;
  const first = serviceWorker.controller === null;
  let changes = 0;
  serviceWorker.addEventListener('controllerchange', () => {
    if (first && ++changes === 1) return; // the first visit, not an update
    byId('update').hidden = false;
  });
  byId('update').addEventListener('click', () => location.reload()); // leaving the page saves the game
  window.addEventListener('load', () => {
    serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((registration) => {
      const look = (): void => { if (!document.hidden) registration.update().catch(() => { /* no connection */ }); };
      document.addEventListener('visibilitychange', look);
      setInterval(look, 10 * 60_000);
    }).catch(() => { /* plays online only */ });
  });
}
byId('version').textContent = `Version of ${__BUILT__}`;

try {
  start();
} catch (error) {
  console.error(error);
  const message = byId('error');
  message.hidden = false;
  message.textContent = 'The 3D view could not start. Close other tabs, then reload this page.';
}
