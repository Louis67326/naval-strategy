import { gunReach } from './captain';
import { clamp } from './math';
import { PERISCOPE_DEPTH, detects } from './sensors';
import { YOU } from './politics';
import type { Ship } from './ship';
import { armed } from './shipSpec';
import { MAX_FLEET, moneyText, type Result, type Trade } from './trade';
import { cargoValue } from './traffic';
import type { World } from './world';

/** Standing order for a warship: run a merchant down and come alongside. */
export interface RaidDuty { kind: 'raid'; targetId: number; demandAt: number; told: boolean; paused: boolean }

export interface PiracyState {
  wanted: number;
  outlaws: number[];
  /** Where the navy last heard of trouble. */
  alarm: { x: number; z: number } | null;
  navyAt: number;
  hotUntil: number;
  /** How much of the wanted level each ship attacked has added. */
  blame?: [number, number][];
}

export const MAX_WANTED = 5;
const COOLING = 600; // seconds for the navy to forget one level
/** How much of a crime counts towards the wanted level, and the most that one victim can add. */
const NOTICED = 0.4;
const MOST_EACH = 1;
const HAIL_RANGE = 3000;
const RANSOM = 0.3;
/** Money aboard, as a share of the ship's price, even when it sails empty. */
const SAFE = 0.01;
const WORDS = 0.7;
/** Ships the navy sends out at each level. */
const RESPONSE: string[][] = [[], ['patrol'], ['corvette'], ['frigate', 'corvette'], ['frigate', 'destroyer'], ['cruiser', 'destroyer', 'submarine']];
/** The navy keeps its missiles and torpedoes for serious criminals. */
const ALL_OUT = 3;
const NAVY_SCATTER = 0.022;
const ESCORT_SCATTER = 0.03;
const OWN_SCATTER = 0.018;

const ok = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });
const gap = (a: Ship, b: Ship): number => Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);

/**
 * Robbing other people's ships, and what comes of it. Nobody attacks the player unprovoked:
 * escorts and the navy act only against warships that have themselves broken the peace.
 */
export class Piracy {
  /** 0 is clean, 5 is public enemy. */
  wanted = 0;
  private outlaws = new Set<number>();
  private alarm: { x: number; z: number } | null = null;
  private navyAt = 0;
  private hotUntil = 0;
  private warnedAt = -Infinity;
  private blame = new Map<number, number>();

  constructor(private readonly world: World, private readonly trade: Trade) {}

  save(): PiracyState {
    return { wanted: this.wanted, outlaws: [...this.outlaws], alarm: this.alarm && { ...this.alarm }, navyAt: this.navyAt, hotUntil: this.hotUntil, ...(this.blame.size ? { blame: [...this.blame] } : {}) };
  }
  restore(s: PiracyState): void {
    this.wanted = s.wanted;
    this.outlaws = new Set(s.outlaws);
    this.alarm = s.alarm;
    this.navyAt = s.navyAt;
    this.hotUntil = s.hotUntil;
    this.blame = new Map(s.blame);
  }

  isOutlaw(shipId: number): boolean { return this.outlaws.has(shipId); }

  // ---- Crime ---------------------------------------------------------------------

  private raise(amount: number, victim: Ship): void {
    const before = this.blame.get(victim.id) ?? 0;
    const quiet = this.world.politics!.has('escorts', YOU, victim.foreign!.company) ? 0.5 : 1;
    const more = Math.min(amount * NOTICED * quiet, MOST_EACH - before);
    if (more <= 0) return;
    this.blame.set(victim.id, before + more);
    this.wanted = Math.min(MAX_WANTED, this.wanted + more);
  }

  private crime(culprit: Ship, amount: number, victim: Ship): void {
    if (this.wanted === 0) this.navyAt = this.world.time + 60; // time to raise steam
    this.raise(amount, victim);
    this.outlaws.add(culprit.id);
    const { politics } = this.world;
    const company = victim.foreign!.company;
    politics!.wronged(company, amount, `You attacked ${victim.name}`);
    this.alarm = { x: culprit.position.x, z: culprit.position.z };
    this.hotUntil = this.world.time + 120;
    // Only the victim's own escorts turn on the culprit, or the victim itself if it is a warship. Nobody else minds.
    for (const s of this.world.ships) {
      if (s !== victim && !(s.duty?.kind === 'escort' && s.duty.target.kind === 'ship' && s.duty.target.id === victim.id)) continue;
      if (s.foreign?.role === 'escort' && !s.lost && !s.foreign.retiring && s.foreign.prey === null && gap(s, culprit) < 6000) {
        s.foreign.prey = culprit.id;
        s.waypoints = null;
        s.destination = null;
        this.warn(culprit, s);
      }
    }
  }

  private warn(ship: Ship, by: Ship): void {
    if (this.world.time - this.warnedAt < 120) return;
    this.warnedAt = this.world.time;
    this.news(`${ship.name} is under attack from ${by.foreign!.role === 'navy' ? `the navy's ${by.name}` : by.name}.`, true);
  }
  private news(message: string, urgent = false): void { this.world.report({ type: 'news', message, urgent }); }

  /** A missile or torpedo is on its way to someone else's ship. */
  onLaunch(shooter: Ship, victim: Ship): void {
    this.crime(shooter, victim.foreign!.role === 'merchant' ? 0.3 : 0.05, victim);
  }
  /** Something fired by the player's ship struck someone else's. `weight` is 1 for a shell. */
  onHit(shooter: Ship, victim: Ship, weight = 1): void {
    const f = victim.foreign!;
    // A shell meant for somebody else: a warship that merely stood in the way does not join in.
    const aim = this.world.weapons(shooter.id)?.aim;
    if (f.role === 'escort' && f.prey === null && aim?.kind === 'ship' && aim.shipId !== victim.id) return;
    this.crime(shooter, f.role !== 'merchant' ? 0.03 : f.surrendered ? 0.3 * weight : 0.12 * weight, victim);
    this.scare(victim, 0.3 * weight);
  }
  /** One of the player's mines has gone off under somebody else's ship. */
  onMine(ownerId: number, victim: Ship): void {
    const layer = this.world.ships.find((s) => s.id === ownerId);
    const f = victim.foreign!;
    if (layer) this.crime(layer, f.role === 'merchant' ? 0.6 : 0.1, victim);
    else { this.raise(0.6, victim); this.hotUntil = this.world.time + 120; this.world.politics!.wronged(f.company, 0.6, `Your mine hit ${victim.name}`); }
    this.alarm = { x: victim.position.x, z: victim.position.z };
    this.scare(victim, 0.8);
  }
  onSplash(shooter: Ship, x: number, z: number): void {
    for (const s of this.world.ships) {
      if (s.foreign?.role !== 'merchant' || s.lost || Math.hypot(s.position.x - x, s.position.z - z) > 250) continue;
      this.crime(shooter, 0.03, s);
      this.scare(s, 0.12);
    }
  }
  onSunk(victim: Ship): void {
    this.outlaws.delete(victim.id);
    if (!victim.foreign || this.world.time > this.hotUntil) return;
    if (victim.foreign.role !== 'navy') this.raise(1, victim);
    if (victim.foreign.role !== 'navy') this.world.politics!.wronged(victim.foreign.company, 1, `You sank ${victim.name}`);
    this.world.politics!.note(`${victim.name} of ${victim.foreign.company} has been sunk.`, { company: victim.foreign.company, stir: -0.02 });
    this.news(`${victim.name} is going down${victim.foreign.cargo.length ? ' with its cargo' : ''}.`);
  }

  private guarded(merchant: Ship): boolean {
    return this.world.ships.some((s) => s.foreign && s.foreign.role !== 'merchant' && !s.foreign.retiring && !s.lost && gap(s, merchant) < 3500);
  }

  private scare(ship: Ship, amount: number): void {
    const f = ship.foreign!;
    if (f.role !== 'merchant' || f.surrendered) return;
    f.fear += amount * (this.guarded(ship) ? 0.35 : 1);
    if (f.fear < f.courage) return;
    f.surrendered = true;
    f.nextAt = this.world.time + 120;
    ship.waypoints = null;
    ship.destination = null;
    this.news(`${ship.name} has surrendered and is stopping.`, true);
  }

  // ---- Orders ----------------------------------------------------------------------

  /** The merchant a warship could rob, or why not. */
  private victim(shipId: number, targetId: number): { ship: Ship; target: Ship } | string {
    const ship = this.world.ship(shipId);
    const target = this.world.ships.find((s) => s.id === targetId);
    if (!target?.foreign || target.lost) return 'That ship is gone.';
    if (!armed(ship.spec) || ship.foreign) return 'Only a warship can do that.';
    if (ship.submerged) return 'Surface first.';
    if (ship.lost) return `${ship.name} is sinking.`;
    if (target.foreign.role !== 'merchant') return 'Warships do not surrender.';
    if (this.world.land!.harbourAt(target.position.x, target.position.z)) return `${target.name} is safe in harbour.`;
    return { ship, target };
  }

  /** Order a merchant to stop. Some do as they are told; others need to hear the guns. */
  demand(shipId: number, targetId: number): Result {
    const v = this.victim(shipId, targetId);
    if (typeof v === 'string') return fail(v);
    const { ship, target } = v;
    const f = target.foreign!;
    if (f.surrendered) return fail(`${target.name} has already surrendered.`);
    if (f.robbed) return fail(`${target.name} has nothing left to give.`);
    const range = gap(ship, target);
    if (range > HAIL_RANGE) return fail('Too far away to threaten. Get within 3 km.');
    this.crime(ship, f.threats === 0 ? 0.25 : 0, target);
    const menace = (ship.spec.length / 110) * (range < 1000 ? 0.45 : 0.3);
    const scared = Math.min(menace, WORDS - f.threats);
    f.threats += scared;
    this.scare(target, scared);
    if (f.surrendered) return ok(`${target.name} is stopping.`);
    return ok(this.guarded(target) ? `${target.name} has warships near and keeps going.`
      : f.threats >= WORDS - 0.01 ? `${target.name} ignores you. Fire near it, or hit it.` : `${target.name} keeps going.`);
  }

  /** Send a warship to chase a merchant down. */
  raid(shipId: number, targetId: number): Result {
    const v = this.victim(shipId, targetId);
    if (typeof v === 'string') return fail(v);
    if (v.ship.spec.submarine) return fail('A submarine cannot chase ships down by itself. Steer it yourself.');
    if (this.world.fleet!.escortsOf({ kind: 'ship', id: shipId }).length) return fail(`${v.ship.name} has escorts of its own.`);
    v.ship.waypoints = null;
    v.ship.destination = null;
    v.ship.course = null;
    v.ship.duty = { kind: 'raid', targetId, demandAt: 0, told: false, paused: false };
    return ok(`${v.ship.name} is going after ${v.target.name}.`);
  }

  /** Why a boarding party cannot cross now, or null if it can. */
  boardingProblem(shipId: number, targetId: number): string | null {
    const v = this.victim(shipId, targetId);
    if (typeof v === 'string') return v;
    const { ship, target } = v;
    if (!target.foreign!.surrendered) return `${target.name} has not surrendered.`;
    if (this.world.air.over(shipId, targetId)) return null;
    if (gap(ship, target) > 0.5 * (ship.spec.length + target.spec.length) + 130) return 'Come closer to board';
    const dv = Math.hypot(ship.velocity.x - target.velocity.x, ship.velocity.z - target.velocity.z);
    return dv > 2.5 ? 'Slow down to board' : null;
  }

  ransom(target: Ship): number { return target.foreign!.robbed ? 0
    : Math.round(RANSOM * cargoValue(target.foreign!.cargo) + SAFE * this.world.classOf(target).price); }

  takeMoney(shipId: number, targetId: number): Result {
    const problem = this.boardingProblem(shipId, targetId);
    if (problem) return fail(problem);
    const target = this.world.ship(targetId);
    const money = this.ransom(target);
    if (money <= 0) return fail(`${target.name} has nothing left to give.`);
    this.crime(this.world.ship(shipId), 0.5, target);
    this.trade.money += money;
    this.world.companies!.charge(target.foreign!.company, 'robbery', money);
    this.world.politics!.note(`${target.name} of ${target.foreign!.company} has been robbed of ${moneyText(money)}.`, { company: target.foreign!.company, stir: -0.01 });
    const f = target.foreign!;
    f.robbed = true;
    f.surrendered = false;
    f.fear = 0;
    f.bound ??= 0;
    this.endRaid(shipId);
    return ok(`${target.name} paid ${moneyText(money)} to be let go.`);
  }

  /** Put a crew aboard: ship and cargo are yours, if you can get them to a port. */
  takeShip(shipId: number, targetId: number): Result {
    const problem = this.boardingProblem(shipId, targetId);
    if (problem) return fail(problem);
    if (this.world.mine.length + this.trade.orders.length >= MAX_FLEET) return fail(`Your fleet is limited to ${MAX_FLEET} ships.`);
    const target = this.world.ship(targetId);
    this.crime(this.world.ship(shipId), 1, target);
    this.world.politics!.note(`${target.name} of ${target.foreign!.company} has been taken by pirates.`, { company: target.foreign!.company, stir: -0.02 });
    this.trade.seize(target.id, target.foreign!.cargo);
    target.foreign = null;
    target.duty = null;
    target.throttleOrder = 0;
    this.endRaid(shipId);
    return ok(`${target.name} is yours, with everything aboard. Send it to a port to sell the cargo.`);
  }

  private endRaid(shipId: number): void {
    const ship = this.world.ship(shipId);
    if (ship.duty?.kind === 'raid') { ship.duty = null; ship.throttleOrder = 0; ship.rudderOrder = 0; }
  }

  // ---- The law -----------------------------------------------------------------------

  get fine(): number { return Math.ceil(100 * this.world.politics!.laws.fines * Math.max(0, this.wanted) ** 1.5) * 1000; }

  payFine(): Result {
    const cost = this.fine;
    if (cost === 0) return fail('You are not wanted for anything.');
    if (cost > this.trade.money) return fail('You cannot afford the fine yet.');
    this.trade.money -= cost;
    this.world.navy!.receive(cost);
    this.pardon();
    return ok(`Fine paid. Nobody is looking for you now.`);
  }

  private pardon(): void {
    this.wanted = 0;
    this.blame.clear();
    this.outlaws.clear();
    this.alarm = null;
    for (const s of this.world.ships) {
      if (!s.foreign) continue;
      s.foreign.prey = null;
      if (s.foreign.role === 'navy') s.foreign.retiring = true;
      s.course = null;
    }
  }

  // ---- Simulation ----------------------------------------------------------------------

  /** Decisions, twice a second. */
  step(dt: number): void {
    const { world } = this;
    const { time } = world;
    if (this.wanted > 0 && time > this.hotUntil) {
      this.wanted = Math.max(0, this.wanted - dt / COOLING);
      if (this.wanted === 0) { this.pardon(); this.news('The navy has stopped looking for you.'); }
    }
    if (this.wanted >= 1) this.sendNavy();
    if (world.tick % 600 < 30) this.sendSweepers();

    const wanted = world.mine.filter((s) => this.outlaws.has(s.id) && !s.lost);
    for (const ship of world.ships.filter((s) => s.foreign && !s.lost && s.foreign.role !== 'merchant')) {
      const f = ship.foreign!;
      // Beaten ships break off and go home.
      if (!f.retiring && (ship.damage.reserve < 0.6 || ship.damage.output('engine') < 0.35 || f.role === 'navy' && world.navy!.spent(ship))) { f.retiring = true; f.prey = null; ship.duty = null; }
      // Minehunters go about their own work.
      if (f.role === 'navy' && ship.spec.mineSonar) { if (!world.mines.nearestKnown(ship.position)) f.retiring = true; world.captain.shoot(ship, null, 0); continue; }
      if (f.retiring) { ship.depthOrder = 0; ship.pinging = false; world.captain.shoot(ship, null, 0); continue; }
      if (f.role === 'navy' || f.prey !== null) {
        const near = f.role === 'navy' ? Infinity : 7000;
        const seen = wanted.filter((s) => gap(s, ship) < near && !world.land!.harbourAt(s.position.x, s.position.z) && detects(world, ship, s))
          .sort((a, b) => gap(a, ship) - gap(b, ship))[0];
        f.prey = seen?.id ?? null;
        if (seen && f.role === 'navy') this.alarm = { x: seen.position.x, z: seen.position.z };
      }
      const prey = f.prey === null ? null : world.ship(f.prey);
      // Ships hunting a submarine ping for it; submarines themselves never do.
      ship.pinging = !ship.spec.submarine && ship.spec.sonar !== undefined && ship.dockedAt === null
        && wanted.some((s) => s.submerged) && (prey?.submerged ?? (f.role === 'navy' && !!this.alarm && Math.hypot(ship.position.x - this.alarm.x, ship.position.z - this.alarm.z) < 4000));
      if (prey && (this.wanted >= ALL_OUT || prey.submerged || ship.spec.submarine)) world.captain.launch(ship, prey, true);
      if (prey && (prey.submerged ? gap(ship, prey) < 3000 : world.captain.canEngage(ship, prey))) { this.warn(prey, ship); this.hotUntil = Math.max(this.hotUntil, time + 30); }
      world.captain.shoot(ship, prey, f.role === 'navy' ? NAVY_SCATTER : ESCORT_SCATTER);
    }
    for (const ship of world.mine) this.stepOwn(ship);
  }

  /** The player's other ships defend themselves, and press home a raid. The one being steered is the player's to fight. */
  private stepOwn(ship: Ship): void {
    if (!armed(ship.spec) || ship.lost) return;
    const { world } = this;
    const duty = ship.duty?.kind === 'raid' && !ship.duty.paused ? ship.duty : null;
    const target = duty ? world.ships.find((s) => s.id === duty.targetId && s.foreign && !s.lost) ?? null : null;
    if (duty && (!target || target.foreign!.robbed || world.land!.harbourAt(target.position.x, target.position.z))) {
      this.news(`${ship.name} has lost its prey${target ? ` to ${target.foreign!.robbed ? 'others' : 'a safe harbour'}` : ''}.`);
      this.endRaid(ship.id);
      return;
    }
    if (duty && target && !target.foreign!.surrendered && gap(ship, target) < 1600 && world.time >= duty.demandAt) {
      const first = duty.demandAt === 0;
      duty.demandAt = world.time + 12;
      if (target.foreign!.threats < WORDS - 0.01) {
        const reply = this.demand(ship.id, target.id);
        if (first && !target.foreign!.surrendered) this.news(reply.message);
      }
    }
    if (duty && target && !duty.told && !this.boardingProblem(ship.id, target.id)) {
      duty.told = true;
      world.report({ type: 'alongside', shipId: ship.id, targetId: target.id });
    }
    if (ship.id === world.focusId) return;
    const foe = this.foeOf(ship);
    const stubborn = target && !target.foreign!.surrendered && target.foreign!.threats >= WORDS - 0.01 && gap(ship, target) < 2000;
    if (this.wanted >= ALL_OUT || foe?.submerged) world.captain.launch(ship, foe, true);
    world.captain.shoot(ship, foe ?? (stubborn ? target : null), OWN_SCATTER);
  }

  private foeOf(ship: Ship): Ship | null {
    return this.world.ships.filter((s) => s.foreign && s.foreign.prey !== null && !s.lost && gap(s, ship) < (ship.spec.helicopters ? 9000 : gunReach(ship)))
      .sort((a, b) => gap(a, ship) - gap(b, ship))[0] ?? null;
  }

  private sendNavy(): void {
    const { world } = this;
    if (world.time < this.navyAt || !this.alarm) return;
    const due = RESPONSE[clamp(Math.floor(this.wanted), 0, MAX_WANTED)]!;
    const out = world.ships.filter((s) => s.foreign?.role === 'navy' && !s.spec.mineSonar && !s.lost && !s.foreign.retiring).map((s) => world.classOf(s).id);
    const missing = due.filter((id) => due.filter((d) => d === id).length > out.filter((o) => o === id).length);
    if (!missing.length || out.length >= due.length) return;
    this.navyAt = world.time + 45;
    // Only ships the navy owns, and has loaded, can go.
    let ship: Ship | null = null;
    for (const id of missing) ship ??= world.navy!.dispatch(id, this.alarm);
    if (!ship) return;
    this.news(`The navy has sent a ${ship.spec.name.toLowerCase()} from ${world.land!.ports[ship.dockedAt!]!.name}.`);
  }

  /** A minehunter goes out to mines that somebody has met, if the navy has one. */
  private sendSweepers(): void {
    const { world } = this;
    const mine = world.mines.nearestKnown({ x: 0, z: 0 });
    if (!mine || world.ships.some((s) => s.foreign?.role === 'navy' && s.spec.mineSonar && !s.lost)) return;
    const ship = world.navy!.dispatch('minehunter', mine, true);
    if (ship) this.news('The navy has sent a minehunter to clear the mines.');
  }

  /** Steering for ships in a fight or a chase. Returns true if it took the helm. */
  steer(ship: Ship, dt: number): boolean {
    const { world } = this;
    if (ship.lost) return false;
    const f = ship.foreign;
    if (f) {
      if (f.role === 'merchant' || f.retiring) return false;
      const prey = world.ships.find((s) => s.id === f.prey);
      if (ship.spec.submarine) ship.depthOrder = PERISCOPE_DEPTH;
      if (prey) { if (ship.spec.submarine) world.captain.stalk(ship, prey); else world.captain.fight(ship, prey); return true; }
      if (f.role === 'navy' && ship.spec.mineSonar) {
        const mine = world.mines.nearestKnown(ship.position);
        if (!mine) return false;
        world.captain.travel(ship, mine);
        if (Math.hypot(mine.x - ship.position.x, mine.z - ship.position.z) < 1100) ship.throttleOrder = Math.min(ship.throttleOrder, 0.35);
        return true;
      }
      if (f.role === 'navy') {
        // Search around the last report.
        const a = this.alarm ?? { x: ship.position.x, z: ship.position.z };
        const turn = world.time / 240 + ship.id * 2.1;
        const point = { x: a.x + 1800 * Math.cos(turn), z: a.z + 1800 * Math.sin(turn) };
        world.captain.travel(ship, world.land!.shoreDistance(point.x, point.z) > 400 ? point : a);
        if (ship.pinging || ship.spec.submarine && Math.hypot(a.x - ship.position.x, a.z - ship.position.z) < 4000) ship.throttleOrder = Math.min(ship.throttleOrder, 0.5);
        return true;
      }
      return false;
    }
    const duty = ship.duty;
    if (duty?.kind !== 'raid' || duty.paused) return false;
    const target = world.ships.find((s) => s.id === duty.targetId);
    if (!target?.foreign) return false;
    const foe = ship.id === world.focusId ? null : this.foeOf(ship);
    if (foe) { world.captain.fight(ship, foe); return true; }
    ship.dockedAt = null;
    const side = (ship.position.x - target.position.x) * -target.forward.z + (ship.position.z - target.position.z) * target.forward.x > 0 ? 1 : -1;
    const out = target.foreign.surrendered ? 0.5 * (ship.spec.beam + target.spec.beam) + 90 : 450;
    const at = target.forward;
    const point = { x: target.position.x - at.z * side * out, z: target.position.z + at.x * side * out };
    world.captain.keepStation(ship, point, target.foreign.surrendered ? null : target.velocity, dt);
    return true;
  }
}
