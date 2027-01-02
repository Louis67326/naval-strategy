import {
  ACESFilmicToneMapping, Color, DirectionalLight, Group, HemisphereLight, PerspectiveCamera, Quaternion,
  DoubleSide, Mesh, Scene, Vector2, Vector3, WebGLRenderer, type Material,
} from 'three';
import { clamp, scale, sub, add, vec, wrapAngle, type Vec3 } from '../sim/math';
import type { Ship } from '../sim/ship';
import { halfBreadth } from '../sim/shipSpec';
import { TICK, type Aim, type SimEvent, type World } from '../sim/world';
import { Effects } from './effects';
import { FoamMap } from './foam';
import { AIR } from './glsl';
import { phaseAt } from './daylight';
import { Searchlight, shineLamps, type Lamp } from './lamps';
import { Mirror } from './mirror';
import { cloudTexture } from './noise';
import { Picture } from './picture';
import { ladder, type Effects as Quality, type Rung, type Setting } from './quality';
import { groundHeight, shoreMap } from './terrain';
import { Ocean } from './ocean';
import { Governor } from './resolution';
import { NO_SIGN } from './material';
import { ShipLife, Sign } from './shipLife';
import { LandView } from './landView';
import { Scars } from './scars';
import { plume, strew } from './plume';
import { Portraits } from './portraits';
import { PAINTS } from './paints';
import { HelpersView } from './helpersView';
import { containersFor } from './deckCargo';
import { buildShip, fitDetail, flagHeight, loadDeck, type ShipModel } from './shipModel';
import { Sky } from './sky';
import { WIND, WeatherView } from './weatherView';

interface ShipView {
  ship: Ship; group: Group; model: ShipModel; ghost: boolean; smoke: number; burning: number; bubbles: number;
  spray: number; oil: number; close: boolean; scars: Scars;
  /** Where it was in the frame before. */
  was: Vector3;
  sign: Sign; screw: Mesh;
  /** Seconds since it began to break up. */
  broken: number;
  /** Where the guns stand on a whole ship. */
  mounts: Vector3[];
  /** Containers on deck as they come aboard or go ashore, or nothing before the first look. */
  stowed: number | null;
}

const NORMAL_FOV = 50;
const SCOPE_FOV = 9;
/** Seconds to fill an empty deck with containers. */
const LOADING = 8;
const STILL = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)');
const DECK_LIGHT = new Color(1, 0.82, 0.6);
const FIRELIGHT = new Color(1, 0.42, 0.12);
const BEAM_LIGHT = new Color(0.8, 0.9, 1);

/** Draws the world. Reads the simulation and never changes it. */
export class View {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(NORMAL_FOV, 1, 2, 30000);
  /** Orbit angles: yaw is relative to the ship's heading, or to the target when scoped. */
  yaw = 0;
  pitch = 0.2;
  distance = 260;
  scoped = false;

  private readonly scene = new Scene();
  private readonly ocean: Ocean;
  private readonly sky: Sky;
  private readonly foam: FoamMap;
  private readonly effects3d: Effects;
  private readonly sun = new DirectionalLight(0xffe2bd, 3.1);
  private readonly ships: ShipView[] = [];
  readonly weather: WeatherView;
  private readonly land: LandView | null;
  private readonly helpers: HelpersView;
  private readonly life: ShipLife;
  readonly portraits: Portraits;
  private readonly mirror = new Mirror();
  private readonly picture: Picture;
  private readonly searchlight = new Searchlight();
  private governor: Governor<Rung>;
  private effectsNow: Quality;
  /** Time of day from 0 to 1 if it does not follow the game's clock. */
  phase: number | null = null;
  private readonly focus = new Vector3();
  private bearing = 0;
  private followed: Ship | null = null;
  /** Game time of the last frame, and how much has passed since. */
  private drawnAt: number | null = null;
  private gone = 0;
  private chimneys = 0;
  /** What is left of the last blow. */
  private jolt = 0;

  constructor(canvas: HTMLCanvasElement, private readonly world: World, setting: Setting = 'auto') {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;

    this.renderer.info.autoReset = false;
    AIR.uCloudMap.value ??= cloudTexture();
    AIR.uShore.value = shoreMap(world.land);

    const skylight = new HemisphereLight(0xb9d4ef, 0x2b4452, 2.5);
    this.scene.add(skylight, this.sun, this.sun.target);
    this.weather = new WeatherView(this.scene, this.renderer, this.sun, skylight);
    this.sun.castShadow = true;
    Object.assign(this.sun.shadow.camera, { near: 10, far: 800 });
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.35;
    AIR.uShadowMatrix.value = this.sun.shadow.matrix;

    this.foam = new FoamMap(world.ships);
    this.ocean = new Ocean(this.foam.target.texture, this.foam.size);
    this.sky = new Sky();
    this.effects3d = new Effects(this.scene);
    this.effects3d.particles.wind = WIND;
    this.scene.add(this.ocean.mesh, this.sky.mesh);

    this.picture = new Picture(this.renderer);

    this.life = new ShipLife(this.scene);
    this.land = world.land ? new LandView(this.scene, world) : null;
    this.portraits = new Portraits(this.renderer);
    this.helpers = new HelpersView(this.scene, world);
    this.governor = this.newGovernor(setting);
    this.effectsNow = this.governor.current.effects;
    this.resize();
  }

  private newGovernor(setting: Setting): Governor<Rung> {
    const { rungs, start } = ladder(setting, Math.min(window.devicePixelRatio || 1, 2));
    return new Governor(rungs, start);
  }
  set quality(setting: Setting) { this.governor = this.newGovernor(setting); this.resize(); }
  /** Right-hand side of the camera, along the sea. */
  get right(): { x: number; z: number } { const e = this.camera.matrixWorld.elements; const l = Math.hypot(e[0]!, e[2]!) || 1; return { x: e[0]! / l, z: e[2]! / l }; }
  get night(): boolean { return AIR.uNight.value > 0.6; }
  get effects(): Quality { return this.effectsNow; }
  get ratio(): number { return this.governor.current.ratio; }

  private apply(e: Quality): void {
    this.effectsNow = e;
    this.picture.steps = e.shafts;
    this.picture.glow = e.glow;
    this.sky.steps = e.clouds;
    if (this.land) { this.land.forest.density = e.trees; this.land.detailed = e.detail > 400; }
    this.effects3d.particles.density = e.particles;
    for (const v of this.ships) this.chooseModel(v);
    const { shadow } = this.sun;
    if (shadow.mapSize.x !== e.shadow) {
      shadow.mapSize.set(e.shadow, e.shadow);
      AIR.uShadowOn.value = 0;
      AIR.uShadowMap.value = null;
      shadow.map?.dispose();
      shadow.map = null;
    }
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    const k = e.mirror || 0.1;
    this.mirror.target.setSize(Math.ceil(size.x * k), Math.ceil(size.y * k));
  }

  /** Ships can join the fleet at any time. */
  private viewOf(ship: Ship): ShipView {
    let view = this.ships.find((v) => v.ship === ship);
    if (!view) {
      const model = buildShip(ship.model);
      const group = new Group();
      const c = ship.centreOfGravity;
      model.root.position.set(-c.x, -c.y, -c.z);
      group.add(model.root);
      this.scene.add(group);
      view = { ship, group, model, ghost: false, smoke: 0, burning: 0, bubbles: 0, spray: 0, oil: 0, close: true, scars: new Scars(ship, model.hull, model.wear), was: new Vector3(ship.position.x, ship.position.y, ship.position.z),
        sign: new Sign(ship, model.wear, NO_SIGN), screw: this.life.fitScrew(ship.spec, model.root), broken: 0, mounts: model.turrets.map((t) => t.mount.position.clone()), stowed: null };
      this.ships.push(view);
    }
    return view;
  }

  resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height, false);
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    this.picture.resize(size.x, size.y);
    this.sky.resize(size.x, size.y);
    this.apply(this.governor.current.effects);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** `alpha` is how far we are between the last two simulation ticks. */
  render(followed: Ship, aim: Aim | null, alpha: number, frameMs: number, events: SimEvent[]): void {
    if (this.governor.frame(frameMs)) this.resize();
    const dt = Math.min(frameMs / 1000, 0.1);
    const time = this.world.time - TICK * (1 - alpha);

    this.gone = clamp(time - (this.drawnAt ?? time), 0, 4);
    this.drawnAt = time;
    this.effects3d.particles.advance(this.gone);

    for (const event of events) {
      // Fire and smoke come out of the tube whose hatch has opened.
      const tube = event.type === 'launched' && ['missile', 'interceptor', 'supersonic', 'cruise'].includes(event.kind) ? this.life.launched(event.position, this.world.ships) : null;
      this.effects3d.handle(tube ? { ...event, position: tube } as SimEvent : event);
      this.jolt = Math.min(1, this.jolt + this.shock(event, followed));
      if (event.type === 'splash') this.foam.addSplash(event.position.x, event.position.z, time);
    }
    for (const view of this.ships.filter((v) => !this.world.ships.includes(v.ship))) {
      this.scene.remove(view.group);
      for (const m of view.model.materials) m.dispose(); // the shapes are shared with other ships
      view.sign.dispose();
      if (view.model.deck) view.model.deck.from.spare.push(view.model.deck.mesh.geometry);
      this.ships.splice(this.ships.indexOf(view), 1);
    }
    this.land?.flags.start();
    this.life.start();
    for (const ship of this.world.ships) this.poseShip(this.viewOf(ship), alpha, dt);
    this.life.end(this.gone, (s) => this.groupOf(s));
    this.prepare(dt);
    this.placeCamera(followed, aim, alpha, time, dt);
    this.shake(dt);
    this.helpers.update((s) => this.groupOf(s), alpha, dt, this.camera.position, time);
    // The sight stands among the masts of the ship, which would block the view.
    if (this.scoped) this.groupOf(followed).visible = false;

    this.foam.record(time);
    this.foam.centreOn(this.scoped ? this.focus : this.groupOf(followed).position, time);
    this.ocean.update(this.world.waves, time, this.camera.position, this.foam.centre);
    AIR.uClock.value = (AIR.uClock.value + dt) % 5000;
    this.land?.update(this.world.waves, time, this.groupOf(followed).position, dt);
    this.smokeTown();
    this.land?.flags.end();
    this.weather.update(this.world.weather?.kind ?? 'fine', dt, this.phase ?? phaseAt(this.world.time), time);
    const lit = this.scoped && aim?.kind === 'ship' ? this.world.ship(aim.shipId) : followed;
    this.sun.target.position.copy(this.groupOf(lit).position);
    this.sun.position.copy(this.sun.target.position).addScaledVector(AIR.uLightDir.value, 350);
    // Fitted to the ship, so that small ones have finely drawn shadows too.
    const reach = Math.max(60, 0.62 * lit.spec.length);
    const box = this.sun.shadow.camera;
    if (box.right !== reach) {
      Object.assign(box, { left: -reach, right: reach, top: reach, bottom: -reach });
      box.updateProjectionMatrix();
    }
    this.light(followed, aim);

    this.effects3d.update(dt, this.gone, this.world.shells, this.world.ordnance.items, alpha);
    this.draw();
  }

  /** Lamps on quays and ships, burning ships, and the searchlight of a warship that is aiming at something. */
  private light(followed: Ship, aim: Aim | null): void {
    const lamps: Lamp[] = this.land?.lamps ?? [];
    for (const { ship, group, model } of this.ships) {
      if (ship.lost || ship.submerged || group.position.distanceTo(this.camera.position) > 5000) continue;
      const [x, y] = model.funnel;
      const heat = ship.damage.fire.reduce((a, b) => a + b, 0);
      const at = ship.toWorld(vec(x + 6, y + 8, 0)) as Vector3;
      lamps.push(heat > 0.05 ? { at: new Vector3(at.x, at.y, at.z), colour: FIRELIGHT, power: 200 * Math.min(1.5, heat) * (0.85 + 0.15 * Math.random()) }
        : { at: new Vector3(at.x, at.y, at.z), colour: DECK_LIGHT, power: 70 });
    }
    for (const f of this.effects3d.flashes) lamps.push({ at: new Vector3(f.x, f.y + 3, f.z), colour: FIRELIGHT, power: f.power * Math.max(0, f.left / f.life) });
    const target = aim?.kind === 'ship' && !followed.submerged && !this.guess(this.world.ship(aim.shipId)) ? this.groupOf(this.world.ship(aim.shipId)).position : null;
    const near = target && target.distanceTo(this.groupOf(followed).position) < 4500 ? target : null;
    const start = this.searchlight.fit(this.viewOf(followed).model.root, followed.spec, near && near.clone().setY(10));
    if (start && near && !followed.lost) {
      lamps.push({ at: start, colour: BEAM_LIGHT, power: 40 });
      // What it lights up. The air there does not glow: the light comes from the ship.
      lamps.push({ at: start.clone().sub(near).setY(0).setLength(45).add(near).setY(22), colour: BEAM_LIGHT, power: 420, haze: 0 });
    }
    shineLamps(lamps, this.scoped ? this.focus : this.groupOf(followed).position);
  }

  /** Everything the graphics chip does for one frame. */
  private draw(): void {
    const { renderer, scene, camera } = this;
    renderer.info.reset();
    this.foam.render(renderer);
    const mirrored = this.effectsNow.mirror > 0;
    if (mirrored) {
      // Simple models will do for a reflection that the waves break up.
      for (const v of this.ships) this.showModel(v, false);
      this.land?.simplify(true);
      this.mirror.render(renderer, scene, camera, [this.ocean.mesh, this.sky.mesh, this.effects3d.particles.mesh, this.weather.rain, ...(this.land?.unmirrored ?? [])]);
      this.land?.simplify(false);
      for (const v of this.ships) this.showModel(v, v.close);
    }
    this.ocean.reflect(mirrored ? this.mirror.target.texture : null, this.mirror.matrix, new Vector3().setFromMatrixColumn(camera.matrixWorld, 0));
    this.sky.render(renderer, camera);
    this.picture.render(scene, camera);
    AIR.uShadowMap.value = this.sun.shadow.map?.depthTexture ?? null;
    AIR.uShadowOn.value = AIR.uShadowMap.value ? 1 : 0;
  }

  /** Milliseconds the last frame takes to draw with these effects, waiting for the graphics chip to finish each time. */
  measure(effects: Quality, times: number): number {
    const before = this.effectsNow;
    const gl = this.renderer.getContext();
    const pixel = new Uint8Array(4);
    const wait = (): void => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    this.apply(effects);
    for (let i = 0; i < 2; i++) this.draw(); // settle in
    wait();
    const began = performance.now();
    for (let i = 0; i < times; i++) { this.draw(); wait(); }
    const ms = (performance.now() - began) / times;
    this.apply(before);
    return ms;
  }

  private groupOf(ship: Ship): Group { return this.viewOf(ship).group; }

  private poseShip(view: ShipView, alpha: number, dt: number): void {
    const { ship, group, model } = view;
    view.was.copy(group.position);
    group.position.lerpVectors(ship.prevPosition as Vector3, ship.position as Vector3, alpha);
    const a = ship.prevOrientation;
    const b = ship.orientation;
    group.quaternion.set(a.x, a.y, a.z, a.w).slerp(new Quaternion(b.x, b.y, b.z, b.w), alpha);
    this.world.weapons(ship.id)?.guns.forEach((gun, i) => {
      const { mount, barrel } = model.turrets[i]!;
      mount.rotation.y = -(gun.spec.facing + gun.traverse);
      barrel.rotation.z = gun.elevation;
      // Recoil: back sharply, then eased forward.
      const since = gun.spec.reload - gun.cooldown;
      barrel.position.x = gun.cooldown > 0 && gun.spec.barrels !== 8 ? -1.3 * (gun.spec.calibre / 127) * Math.exp(-since * 4) : 0;
    });
    model.wear.uPaint.value.set(ship.paint === null ? model.colour : PAINTS[ship.paint]?.colour ?? model.colour);
    model.wear.uLivery.value.x = ship.livery;
    this.showCargo(view);
    this.showDamage(view);
    this.showThroughWater(view);
    // The gun sight brings things nearer.
    const away = group.position.distanceTo(this.camera.position);
    const seen = away * (this.camera.fov / NORMAL_FOV);
    this.chooseModel(view);
    // It falls with the mast of a gutted section.
    if (model.radar) model.radar.visible &&= !ship.lost && (ship.damage.wreck[ship.damage.compartmentAt(model.radar.position.x)] ?? 0) < 0.5;
    if (model.radar && !ship.lost) model.radar.rotation.y -= dt * (ship.dockedAt === null ? 2.2 : 0);
    if (away > 2500) return;
    this.dress(view, away, dt);
    if (!ship.lost && !ship.submerged && seen < 1400) this.throwSpray(view);
    if (ship.lost || ship.spec.submarine) return;
    const v = ship.velocity;
    const puff = plume(ship.spec.length, Math.hypot(v.x - WIND.x, v.z - WIND.z), Math.abs(ship.throttle), ship.dockedAt !== null);
    const [x, y, z] = model.funnel;
    view.smoke = strew(view.smoke, puff.rate, this.gone, (share) =>
      this.effects3d.funnelSmoke(this.earlier(view, vec(x, y, z), share), Math.abs(ship.throttle), puff, this.gone * (1 - share)));
  }

  /** Lettering, flag, crew and screw. */
  private dress(view: ShipView, away: number, dt: number): void {
    const { ship, group, model } = view;
    view.sign.update(view.close);
    // The sea hides the screws of ships that float upright.
    view.screw.visible = view.close && (ship.spec.submarine === true || ship.lost);
    if (view.screw.visible && !ship.lost) view.screw.rotation.x += dt * (1 + 9 * ship.throttle);
    group.updateMatrix();
    this.life.walk(ship, group, away);
    if (!this.land || away > 900 || ship.lost || ship.submerged || ship.spec.submarine) return;
    const c = ship.centreOfGravity;
    const top = new Vector3(-ship.spec.length * 0.497 - c.x, ship.spec.freeboard + flagHeight(ship.spec) + 0.2 - c.y, -c.z).applyMatrix4(group.matrix);
    this.land.flags.fly(top, Math.min(3, 1 + ship.spec.length * 0.009), model.wear.uPaint.value);
  }

  /** Chimneys of the town close by. */
  private smokeTown(): void {
    const all = this.land?.chimneys ?? [];
    const seen = all.filter((c) => Math.hypot(c.x - this.camera.position.x, c.z - this.camera.position.z) < 3500).slice(-22);
    this.chimneys = strew(this.chimneys, 1.1 * seen.length, this.gone, (share) => {
      const c = seen[Math.floor(Math.random() * seen.length)]!;
      const big = c.strength > 0.3;
      this.effects3d.funnelSmoke(c, big ? 0.15 + 0.3 * c.strength : 0.1, { life: big ? 16 : 7, rate: 1, grow: big ? 1.5 * c.strength + 0.6 : 0.5 }, this.gone * (1 - share));
    }, 40);
  }

  /** Where a place on the ship was when this share of the frame had passed. */
  private earlier(view: ShipView, place: Vec3, share: number): Vec3 {
    const p = view.ship.toWorld(place);
    const { was, group: { position: now } } = view;
    // A ship that has been put somewhere else did not sail there.
    if (was.distanceTo(now) > 40 * (this.gone + 0.1)) return p;
    return add(p, scale(sub(was, now), 1 - share));
  }

  /** Spray from the bow, more at speed and when the ship pitches into a wave. */
  private throwSpray(view: ShipView): void {
    const { ship } = view;
    const speed = Math.max(0, ship.speed);
    if (speed < 3.5) return;
    const { spec } = ship;
    const at = spec.length * 0.46;
    const bow = ship.toWorld(vec(at, 0, 0));
    const wave = this.world.waves.sample(bow.x, bow.z, this.world.time).height;
    const dip = clamp((wave - bow.y) / 2.5, -0.5, 1.5);
    const force = clamp((speed - 3) / 11, 0, 1.3) + Math.max(0, dip) * 0.9;
    const rate = 130 * force * force * this.effectsNow.particles;
    const h = ship.heading;
    const ahead = { x: Math.sin(h), z: -Math.cos(h) };
    view.spray = strew(view.spray, rate, this.gone, (share) => {
      const side = Math.random() < 0.5 ? 1 : -1;
      const along = at - Math.random() * spec.length * 0.1;
      const p = this.earlier(view, vec(along, 0, side * (halfBreadth(spec, along) + 1.1)), share);
      this.effects3d.bowSpray({ x: p.x, y: wave, z: p.z }, { x: -ahead.z * side, z: ahead.x * side }, ahead, force, this.gone * (1 - share));
    }, 60);
  }

  /** The sea hides everything below it, so the player's own submarines are drawn as a faint shape on top. */
  private showThroughWater(view: ShipView): void {
    const ghost = view.ship.submerged && !view.ship.foreign;
    view.group.visible = ghost || !view.ship.submerged;
    if (view.ghost === ghost) return;
    view.ghost = ghost;
    view.group.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const m = o.material as Material;
      m.transparent = ghost;
      m.opacity = ghost ? 0.3 : 1;
      m.depthTest = !ghost;
      m.needsUpdate = true;
      o.renderOrder = ghost ? 2 : 0;
      o.castShadow = !ghost;
    });
  }

  /**
   * Detailed shapes take a moment to make, so they are made when a kind of ship first comes near: the nearest first,
   * one at a time and with a pause between them. Until then the simple shape stands in.
   */
  private prepare(dt: number): void {
    this.rest -= dt;
    if (this.rest > 0) return;
    let next: ShipView | null = null;
    let nearest = Infinity;
    for (const v of this.ships) {
      if (v.model.detailed) continue;
      const away = v.group.position.distanceTo(this.camera.position) * (this.camera.fov / NORMAL_FOV);
      if (away < nearest && away < 1.6 * this.effectsNow.detail) { next = v; nearest = away; }
    }
    // Those near the player at the start are made without a pause.
    if (!next) { this.begun = true; return; }
    if (fitDetail(next.model) && this.begun) this.rest = 0.4;
  }
  private rest = 0;
  private begun = false;

  private chooseModel(view: ShipView): void {
    const seen = view.group.position.distanceTo(this.camera.position) * (this.camera.fov / NORMAL_FOV);
    view.close = seen < this.effectsNow.detail * (view.close ? 1.1 : 1);
    this.showModel(view, view.close);
  }
  private showModel(view: ShipView, close: boolean): void {
    for (const m of view.model.fine) m.visible = close;
    view.model.simple.visible = !close;
  }

  /** As many containers on deck as the ship has cargo aboard: a tenth of them for a tenth of a full load. */
  private showCargo(view: ShipView): void {
    const { deck } = view.model;
    if (!deck) return;
    const { count } = deck.from;
    const aboard = containersFor(count, this.world.laden(view.ship));
    // Cranes take a few seconds to load and unload.
    const step = (this.gone * count) / LOADING;
    view.stowed = view.stowed === null ? aboard : view.stowed + clamp(aboard - view.stowed, -step, step);
    const shown = Math.round(view.stowed);
    if (shown !== deck.shown) loadDeck(deck, shown);
  }

  /** Scorched holes on the hull, fires, and the boil of water over a sinking ship. */
  private showDamage(view: ShipView): void {
    const { ship } = view;
    const { damage } = ship;
    const dt = this.gone;
    view.scars.update();
    const heat = damage.fire.reduce((a, b) => a + b, 0);
    view.model.wear.uFire.value = ship.lost ? 0 : heat * 2;
    this.breakUp(view);
    view.burning = strew(view.burning, 20 * Math.min(2, heat) * (0.35 + 0.65 * this.effectsNow.particles), dt, (share) => {
      let pick = Math.random() * heat;
      const i = Math.max(0, damage.fire.findIndex((f) => (pick -= f) < 0));
      this.effects3d.blaze(this.earlier(view, vec(
        damage.centreX(i) + (Math.random() - 0.5) * damage.length, (view.model.deck?.from.tops[view.model.deck.shown] || ship.spec.freeboard + view.model.cargo) + 1,
        (Math.random() - 0.5) * damage.halfWidth[i]!), share), damage.fire[i]!, dt * (1 - share));
    }, 60);
    // Fuel leaks from a holed ship, and much more from one that goes down.
    if (ship.lost ? ship.position.y > -45 : damage.holes.length > 2) {
      view.oil += dt * (ship.lost ? 0.7 : 0.12);
      if (view.oil > 1) {
        view.oil = 0;
        const p = ship.toWorld(vec((Math.random() - 0.7) * ship.spec.length * 0.6, 0, 0));
        this.foam.addOil(p.x + (Math.random() - 0.5) * 14, p.z + (Math.random() - 0.5) * 14, this.world.time, ship.lost ? 1.6 : 1);
      }
    }
    if (ship.lost && ship.position.y > -45) {
      view.bubbles += dt * 2.5;
      if (view.bubbles > 1) {
        view.bubbles = 0;
        const p = ship.toWorld(vec((Math.random() - 0.5) * ship.spec.length * 0.9, 0, 0));
        this.foam.addSplash(p.x + (Math.random() - 0.5) * 20, p.z + (Math.random() - 0.5) * 20, this.world.time);
      }
    }
  }

  /** Large ships break where they were hit worst as they go down. */
  private breakUp(view: ShipView): void {
    const { ship, model } = view;
    if (!ship.lost || ship.spec.submarine || ship.spec.length < 60) return;
    const { uBreak } = model.wear;
    if (view.broken === 0) {
      const { damage } = ship;
      const worst = damage.wreck.map((w, i) => ({ i, bad: w + damage.holes.filter((h) => Math.abs(h.x - damage.centreX(i)) < damage.length / 2).reduce((a, h) => a + h.area, 0) }))
        .slice(1, -1).reduce((a, b) => (b.bad > a.bad ? b : a));
      uBreak.value.x = Math.max(-0.28, Math.min(0.28, damage.centreX(worst.i) / ship.spec.length)) * ship.spec.length;
      for (const m of model.materials) { m.side = DoubleSide; m.needsUpdate = true; }
    }
    view.broken += this.gone;
    const t = Math.min(1, view.broken / 14);
    uBreak.value.y = Math.max(1e-4, 0.3 * t * t * (3 - 2 * t));
    // Guns and radar are parts of their own and go with the half they stand on.
    const along = (p: Vector3, from: Vector3): void => {
      const off = from.x - uBreak.value.x;
      const turn = (off > 0 ? 1 : -0.75) * uBreak.value.y;
      p.set(uBreak.value.x + off * Math.cos(turn) - from.y * Math.sin(turn) + Math.sign(off) * uBreak.value.y * 9, off * Math.sin(turn) + from.y * Math.cos(turn) - uBreak.value.y * 14, from.z);
    };
    model.turrets.forEach(({ mount }, i) => { along(mount.position, view.mounts[i]!); mount.rotation.z = (view.mounts[i]!.x > uBreak.value.x ? 1 : -0.75) * uBreak.value.y; });
  }

  private placeCamera(ship: Ship, aim: Aim | null, alpha: number, time: number, dt: number): void {
    const at = this.groupOf(ship).position;
    if (this.followed !== ship) {
      this.followed = ship;
      this.bearing = ship.heading;
      this.distance = 1.75 * ship.spec.length;
    }
    this.bearing += wrapAngle(ship.heading - this.bearing) * (1 - Math.exp(-dt * 1.5));

    const target = this.scoped ? this.aimPoint(aim, alpha, time) : null;
    const fov = this.scoped ? SCOPE_FOV : NORMAL_FOV;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-dt * 10));
      this.camera.updateProjectionMatrix();
    }
    if (this.scoped) {
      // Optical sight above the bridge, steadied against roll.
      const eye = new Vector3(at.x, 32, at.z);
      let bearing = this.bearing;
      let down = 0.02;
      if (target) {
        bearing = Math.atan2(target.x - eye.x, -(target.z - eye.z));
        down = Math.atan2(eye.y - target.y, Math.hypot(target.x - eye.x, target.z - eye.z));
      }
      bearing += this.yaw;
      const level = -down - (this.pitch - 0.2) * 0.3;
      this.camera.position.copy(eye);
      const look = new Vector3(
        Math.sin(bearing) * Math.cos(level), Math.sin(level), -Math.cos(bearing) * Math.cos(level));
      this.camera.lookAt(look.add(eye));
      this.focus.copy(target ?? at);
      return;
    }
    const bearing = this.bearing + this.yaw;
    // As near as the player likes, but never inside the ship.
    const { length, beam, freeboard } = ship.spec;
    const nearest = 1 / Math.hypot(Math.cos(this.yaw) / (length / 2 + 22), Math.sin(this.yaw) / (beam / 2 + 22));
    const distance = Math.max(this.distance, nearest, freeboard + 0.2 * length);
    const flat = Math.cos(this.pitch) * distance;
    this.focus.set(at.x, Math.max(2, at.y + 7), at.z); // stay at the surface when a ship goes down
    this.camera.position.set(
      at.x - Math.sin(bearing) * flat, 9 + Math.sin(this.pitch) * distance, at.z + Math.cos(bearing) * flat);
    const surface = this.world.waves.sample(this.camera.position.x, this.camera.position.z, time).height;
    const ground = this.world.land ? groundHeight(this.world.land, this.camera.position.x, this.camera.position.z) : -Infinity;
    this.camera.position.y = Math.max(this.camera.position.y, surface + 4, ground + 12);
    this.camera.lookAt(this.focus);
  }

  /** How hard an event shakes the picture, 0 to 1. */
  private shock(event: SimEvent, followed: Ship): number {
    const own = 'shipId' in event && event.shipId === followed.id;
    const force = event.type === 'explosion' ? (own ? 1 : 0.7) : event.type === 'depthcharge' ? 0.4 : event.type === 'hit' && own ? Math.min(0.6, event.calibre / 400)
      : event.type === 'fired' && event.calibre > 300 && own ? 0.3 : event.type === 'collision' && (own || event.otherId === followed.id) ? 0.4 : 0;
    return force && 'position' in event ? force / (1 + (Math.hypot(event.position.x - this.camera.position.x, event.position.z - this.camera.position.z) / 500) ** 2) : force;
  }
  /** Trembles for a moment after a blow, by half a degree at most. Not for those who have asked for less movement. */
  private shake(dt: number): void {
    this.jolt *= Math.exp(-dt / 0.28);
    if (this.jolt < 0.01 || STILL?.matches) return;
    const t = performance.now() / 1000;
    const size = 0.008 * this.jolt;
    this.camera.rotateX(size * Math.sin(t * 71) * Math.cos(t * 23));
    this.camera.rotateZ(size * Math.sin(t * 57 + 1) * Math.cos(t * 31));
    this.camera.updateMatrixWorld();
  }

  /** Where the player thinks a ship is, when it is only heard. */
  private guess(ship: Ship): { x: number; z: number } | null {
    const contact = ship.foreign ? this.world.contacts?.list.get(ship.id) : undefined;
    return contact && (contact.error > 0 || this.world.time - contact.seenAt > 5) ? contact : null;
  }

  aimPoint(aim: Aim | null, alpha = 1, time = this.world.time): Vector3 | null {
    if (!aim) return null;
    if (aim.kind === 'ship') {
      const ship = this.world.ship(aim.shipId);
      const guess = this.guess(ship);
      if (guess) return new Vector3(guess.x, 6, guess.z);
      const p = add(ship.prevPosition, scale(sub(ship.position, ship.prevPosition), alpha));
      return new Vector3(p.x, 6, p.z);
    }
    return new Vector3(aim.x, this.world.waves.sample(aim.x, aim.z, time).height, aim.z);
  }

  /** Screen position in CSS pixels, or null when behind the camera. */
  project(p: Vector3): { x: number; y: number } | null {
    const q = p.clone().project(this.camera);
    if (q.z > 1 || Math.abs(q.x) > 1 || Math.abs(q.y) > 1) return null;
    return { x: (q.x * 0.5 + 0.5) * window.innerWidth, y: (0.5 - q.y * 0.5) * window.innerHeight };
  }

  /** What a tap at CSS pixel (px, py) selects. */
  pick(px: number, py: number, shooter: Ship): Aim | null {
    const ndc = new Vector3((px / window.innerWidth) * 2 - 1, 1 - (py / window.innerHeight) * 2, 0.5);
    const eye = this.camera.position;
    const ray = ndc.unproject(this.camera).sub(eye).normalize();
    // A fingertip is wide: accept taps within about 28 pt of a ship.
    const slack = Math.tan((this.camera.fov * Math.PI) / 360) * (56 / window.innerHeight);
    let best: Ship | null = null;
    let bestScore = 1;
    for (const ship of this.world.ships) {
      if (ship.lost) continue;
      const contact = ship.foreign && this.world.contacts?.list.get(ship.id);
      if (ship.foreign && (!contact || this.world.time - contact.seenAt > 15)) continue;
      const guess = this.guess(ship);
      for (let i = -2; i <= 2; i++) {
        const spot = guess ? vec(guess.x, 6, guess.z) : ship.toWorld(vec((i * ship.spec.length) / 5, 6, 0));
        const to = new Vector3(spot.x, spot.y, spot.z).sub(eye);
        const along = to.dot(ray);
        if (along <= 0) continue;
        const miss = to.addScaledVector(ray, -along).length();
        const score = miss / (ship.spec.length * 0.11 + along * slack);
        if (score < bestScore) { bestScore = score; best = ship; }
      }
    }
    if (best) return best === shooter ? null : { kind: 'ship', shipId: (best as Ship).id };
    if (ray.y > -0.0005) return null;
    const reach = -eye.y / ray.y;
    const point: Vec3 = vec(eye.x + ray.x * reach, 0, eye.z + ray.z * reach);
    return { kind: 'point', x: point.x, z: point.z };
  }

  orbit(dx: number, dy: number): void {
    const speed = (0.0055 * this.camera.fov) / NORMAL_FOV;
    this.yaw = wrapAngle(this.yaw + dx * speed);
    this.pitch = clamp(this.pitch + dy * speed, 0.02, 1.45);
  }
  zoom(factor: number): void { this.distance = clamp(this.distance / factor, 30, 1400); }
  toggleScope(): void { this.scoped = !this.scoped; this.yaw = 0; this.pitch = 0.2; }
}
