import { Group, Mesh, type BufferGeometry, type MeshStandardMaterial } from 'three';
import * as Q from '../sim/newWarships';
import * as S from '../sim/shipSpec';
import { armed, type ShipSpec } from '../sim/shipSpec';
import { Builder } from './builder';
import { Hull, type HullStyle } from './hull';
import { modelMaterial, newWear, type Wear } from './material';
import * as M from './merchants';
import { DARK, GREY, LIGHT, funnelOf, gunBarrels, turret, type Place } from './shipParts';
import * as N from './newWarships';
import * as W from './warships';

export interface ShipModel {
  /** Design-space group: origin amidships on the waterline. */
  root: Group;
  /** The same ship for close up and for a distance. Only one of each pair is shown. */
  fine: Mesh[];
  simple: Mesh;
  /** One per gun, in the order of the ship's design. */
  turrets: { mount: Group; barrel: Group; length: number }[];
  /** Turning radar. */
  radar: Mesh | null;
  /** Height of the containers on deck, from which a fire breaks out. */
  cargo: number;
  /** Top of the funnel, design space. */
  funnel: [number, number, number];
  /** The hull as drawn, or nothing for the round submarine. */
  hull: Hull | null;
  wear: Wear;
  /** Colour of the hull as built. */
  colour: number;
  materials: MeshStandardMaterial[];
}

interface Design {
  hull: HullStyle | null;
  funnel: Place;
  cargo?: number;
  radar?: Place;
  /** Height of what the radar stands on, if the ship's own mast does not reach it. */
  stalk?: number;
  make: (b: Builder, spec: ShipSpec, hull: Hull) => void;
}

const DESIGNS = new Map<ShipSpec, Design>([
  [S.WARSHIP, { hull: { side: GREY, deck: 0x50585e, flare: 0.35, sheer: 2.2 }, funnel: [-4, 17.5, 0], radar: [5, 31.9, 0], make: W.destroyer }],
  [S.FRIGATE, { hull: { side: 0x8b969d, deck: 0x50585e, flare: 0.35, sheer: 2 }, funnel: [-14, 17.8, 0], radar: [-20, 15.6, 0], stalk: 3.6, make: W.frigate }],
  [S.PATROL_SHIP, { hull: { side: 0x98a3a8, deck: 0x565e63, flare: 0.35, sheer: 1.6 }, funnel: [-11, 12.7, 0], radar: [-1, 20.9, 0], make: W.patrol }],
  [S.SUBMARINE, { hull: null, funnel: [6, 7.8, 0], make: W.submarine }],
  [S.MISSILE_BOAT, { hull: { side: 0x6f7d84, deck: 0x50585e, flare: 0.4, sheer: 1.5 }, funnel: [-26, 2.6, 0], radar: [3, 9.4, 0], make: W.missileBoat }],
  [S.CORVETTE, { hull: { side: 0x8f9ba1, deck: 0x50585e, flare: 0.35, sheer: 1.8 }, funnel: [-10.5, 14, 0], radar: [2.5, 21.6, 0], make: W.corvette }],
  [S.CRUISER, { hull: { side: 0x77838b, deck: 0x4b5359, flare: 0.35, sheer: 2.6 }, funnel: [-9, 20.5, 0], radar: [-39, 30.2, 0], make: W.cruiser }],
  [S.HELICOPTER_CARRIER, { hull: { side: 0x808c93, deck: 0x50585e, flare: 0.1, sheer: 0 }, funnel: [-12, 29.6, 11.6], radar: [6, 40.2, 11.6], make: W.carrier }],
  [S.SMALL_SUBMARINE, { hull: null, funnel: [3.8, 5.7, 0], make: W.submarine }],
  [S.BATTLESHIP, { hull: { side: 0x6b7780, deck: 0x8d7350, flare: 0.3, sheer: 3.4 }, funnel: [-1, 29.6, 0], radar: [-25, 38.5, 0], make: W.battleship }],
  [Q.GUNBOAT, { hull: { side: 0x8d999f, deck: 0x50585e, flare: 0.4, sheer: 1.3 }, funnel: [-4.6, 7.8, 0], radar: [-1.6, 13.3, 0], make: N.gunboat }],
  [Q.TORPEDO_BOAT, { hull: { side: 0x5f6d75, deck: 0x454d53, flare: 0.4, sheer: 1.4 }, funnel: [-16, 4.6, 0], radar: [-2.4, 11.6, 0], make: N.torpedoBoat }],
  [Q.ROCKET_SHIP, { hull: { side: 0x828e86, deck: 0x50585e, flare: 0.3, sheer: 1.8 }, funnel: [-34, 10, 0], radar: [-2, 21.6, 0], make: N.rocketShip }],
  [Q.STEALTH_CORVETTE, { hull: { side: 0x6f7b84, deck: 0x59646c, flare: 0.1, sheer: 1.2 }, funnel: [-14, 13.4, 0], make: N.stealth }],
  [Q.SUBMARINE_HUNTER, { hull: { side: 0x87939a, deck: 0x50585e, flare: 0.35, sheer: 2 }, funnel: [-6, 15.9, 0], radar: [7, 28.9, 0], make: N.hunter }],
  [Q.MINELAYER, { hull: { side: 0x7c8a8c, deck: 0x50585e, flare: 0.3, sheer: 1.8 }, funnel: [-1, 15, 0], radar: [3, 23.9, 0], make: N.minelayer }],
  [Q.MINEHUNTER, { hull: { side: 0xa9b2b2, deck: 0x6a5a48, flare: 0.3, sheer: 1.5 }, funnel: [-2, 10.4, 0], radar: [1.6, 16.5, 0], make: N.minehunter }],
  [Q.AIR_DEFENCE, { hull: { side: 0x7f8b93, deck: 0x50585e, flare: 0.3, sheer: 2.2 }, funnel: [-14, 18.6, 0], radar: [-37.5, 15.4, 0], stalk: 3, make: N.airDefence }],
  [Q.RAILGUN_CRUISER, { hull: { side: 0x6a767f, deck: 0x4b5359, flare: 0.25, sheer: 2.4 }, funnel: [-24, 22.6, 0], radar: [6, 34.9, 0], make: N.railgunCruiser }],
  [Q.ARSENAL_SHIP, { hull: { side: 0x79858c, deck: 0x50585e, flare: 0.15, sheer: 2 }, funnel: [-72, 16, 0], radar: [-56, 28.9, 0], make: N.arsenalShip }],
  [Q.MISSILE_SUBMARINE, { hull: null, funnel: [10, 11.3, 0], make: N.missileSubmarine }],
  [Q.AIRCRAFT_CARRIER, { hull: { side: 0x7b868e, deck: 0x50585e, flare: 0.1, sheer: 0 }, funnel: [-20, 34, 15.5], radar: [-4, 51, 15.5], make: N.aircraftCarrier }],
  [S.COASTER, { hull: { side: 0x2f5d46, deck: 0x6e4a35, flare: 0.15, sheer: 1.6, bulwark: 0.66 }, funnel: funnelOf(3.5, -33, 8, 8.5), radar: [-32, 23, 0], make: M.coaster }],
  [S.CARGO_SHIP, { hull: { side: 0x1f4e6b, deck: 0x7a3b2e, flare: 0.12, sheer: 2, bulwark: 0.72, bulb: true }, funnel: funnelOf(6, -71, 15, 15.5), radar: [-70, 32.5, 0], cargo: 6, make: M.freighter }],
  [S.TANKER, { hull: { side: 0x3b2f38, deck: 0x7d3d31, flare: 0.08, sheer: 2, bulwark: 0.8, bulb: true }, funnel: funnelOf(5, -87, 15, 17), radar: [-86, 33, 0], make: M.tanker }],
  [S.CONTAINER_SHIP, { hull: { side: 0x27333b, deck: 0x69402f, flare: 0.25, sheer: 3, bulwark: 0.75, bulb: true }, funnel: funnelOf(8, -78, 12, 29), radar: [-77, 48, 0], cargo: 13, make: M.containerShip }],
  [S.FEEDER, { hull: { side: 0xb5532c, deck: 0x6e4a35, flare: 0.2, sheer: 2, bulwark: 0.7, bulb: true }, funnel: funnelOf(4.5, -46, 9, 13), radar: [-45, 28, 0], cargo: 6, make: M.feeder }],
  [S.BULK_CARRIER, { hull: { side: 0x7a2f2a, deck: 0x6b3a30, flare: 0.06, sheer: 2, bulwark: 0.84, bulb: true }, funnel: funnelOf(6, -84, 14, 18), radar: [-83, 35, 0], make: M.bulkCarrier }],
  [S.REEFER, { hull: { side: 0xe7ebe8, deck: 0x5f7d75, flare: 0.25, sheer: 2.6, bulwark: 0.74, bulb: true }, funnel: funnelOf(6, -51, 14, 14.5), radar: [-50, 31.5, 0], make: M.reefer }],
  [S.CAR_CARRIER, { hull: { side: 0x2b5f8a, deck: 0x6d8a7c, flare: 0.1, sheer: 1.5, bulwark: 0.78, bulb: true }, funnel: [-72, 33, 0], radar: [54, 38.4, 0], cargo: 14, make: M.carCarrier }],
  [S.GAS_CARRIER, { hull: { side: 0x8f3b2b, deck: 0x7d4a3a, flare: 0.12, sheer: 2.4, bulwark: 0.78, bulb: true }, funnel: funnelOf(8, -98, 17, 24), radar: [-97, 43, 0], make: M.gasCarrier }],
  [S.SUPERTANKER, { hull: { side: 0x232a33, deck: 0x73392e, flare: 0.05, sheer: 2.2, bulwark: 0.88, bulb: true }, funnel: funnelOf(8.5, -140, 17, 22), radar: [-139, 41.5, 0], make: M.supertanker }],
  [S.GIANT, { hull: { side: 0x1d5c63, deck: 0x69402f, flare: 0.25, sheer: 3.4, bulwark: 0.82, bulb: true }, funnel: [-114, 46.5, 0], radar: [67, 64, 0], cargo: 18, make: M.giant }],
  [S.TUG, { hull: { side: 0xb8402a, deck: 0x6e4a35, flare: 0.25, sheer: 1.8, bulwark: 0.5 }, funnel: [-2.6, 12, 0], radar: [2.2, 17.6, 0], make: M.tug }],
  [S.SALVAGE_SHIP, { hull: { side: 0xd8702a, deck: 0x5d6a5c, flare: 0.25, sheer: 2, bulwark: 0.66, bulb: true }, funnel: [7.6, 16.5, 4.6], radar: [19, 25.5, 0], make: M.salvageShip }],
  [S.SUPPLY_SHIP, { hull: { side: 0x8b979e, deck: 0x50585e, flare: 0.25, sheer: 2.6, bulwark: 0.8, bulb: true }, funnel: [-64, 32, 0], radar: [41.5, 30.4, 0], make: M.supplyShip }],
]);

export const designOf = (spec: ShipSpec): { radar?: Place } => DESIGNS.get(spec)!;
export const MODELLED: readonly ShipSpec[] = [...DESIGNS.keys()];

interface Shapes { fine: BufferGeometry; simple: BufferGeometry; radar: BufferGeometry | null; hatches: Place[]; turrets: { mount: BufferGeometry; barrel: BufferGeometry }[] }
const shapes = new Map<ShipSpec, Shapes>();

/** Height over the deck of the flag at the stern. */
export const flagHeight = (spec: ShipSpec): number => Math.min(7, 2.6 + spec.length * 0.022);

/** Lights that every ship shows at night: red to port, green to starboard, white aft and aloft. */
function lights(b: Builder, spec: ShipSpec, [x, y, over]: Place): void {
  const fin = spec.submarine ? spec.superstructure[0]! : null;
  const r = Math.min(0.4, spec.length / 180);
  b.post(x, y - 1, over, 4, 0.14, 0.1, DARK).lamp(x, y + 3, over, r, 0xfff2d8).lamp(fin ? fin.min.x - 0.8 : -spec.length * 0.49, fin ? fin.max.y - 0.2 : spec.freeboard + 1.5, 0, r * 0.9, 0xfff2d8);
  if (!fin) b.detail(() => {
    // Staff for the flag, the rudder and the shaft
    const top = spec.freeboard + flagHeight(spec);
    b.rod([-spec.length * 0.488, spec.freeboard, 0], [-spec.length * 0.497, top + 0.3, 0], 0.07, 0xd9dcd8, 6);
    const deep = spec.draft;
    b.box(-spec.length * 0.484, -deep * 0.97, 0, spec.length * 0.018 + 0.6, deep * 0.9, 0.35, 0x6a2a22).rod([-spec.length * 0.42, -deep * 0.62, 0], [-spec.length * 0.46, -deep * 0.62, 0], 0.3, 0x8d9498, 8);
  });
  // The side lights stand in small open boxes at the edge of the deck.
  const z = fin ? fin.max.z - 0.1 : spec.beam / 2 - 0.35;
  const at = spec.length * (fin ? 0.11 : 0.12);
  const deck = spec.freeboard + (fin ? 0.6 * (fin.max.y - spec.freeboard) : (spec.helicopters ?? 0) > 1 ? 0.5 : 0);
  for (const side of [-1, 1]) {
    b.lamp(at, deck + 1.75, side * z, b.fine ? 0.2 : 0.35, side < 0 ? 0xff2a1a : 0x1aff5a);
    b.detail(() => b.box(at - 0.35, deck + 1.35, side * z, 0.1, 0.8, 0.9, DARK).box(at, deck + 1.35, side * (z - 0.4), 0.8, 0.8, 0.1, DARK).rod([at, deck, side * (z - 0.2)], [at, deck + 1.4, side * (z - 0.2)], 0.07, DARK, 4));
  }
}

/** Made once for each class and shared by all its ships. */
export function shapesOf(spec: ShipSpec): Shapes {
  let s = shapes.get(spec);
  if (s) return s;
  const design = DESIGNS.get(spec);
  if (!design) throw new Error(`No model for ${spec.name}`);
  let hatches: Place[] = [];
  const whole = (fine: boolean): BufferGeometry => {
    const b = new Builder(fine);
    const hull = new Hull(spec, design.hull ?? { side: GREY, deck: GREY, flare: 0, sheer: 0 });
    if (design.hull) hull.addTo(b);
    design.make(b, spec, hull);
    // Every radar turns on a small platform with a stalk under it, reaching down to what it stands on.
    if (design.radar) {
      const [x, y, z] = design.radar;
      const down = design.stalk ?? 0.5;
      b.post(x, y - 0.55, z, 0.18, 0.85, 0.85, DARK).post(x, y - 0.4 - down, z, down, down > 1 ? 0.75 : 0.3, 0.28, LIGHT);
    }
    lights(b, spec, design.funnel);
    hatches = b.hatches;
    return b.geometry();
  };
  let radar: BufferGeometry | null = null;
  if (design.radar) {
    const wide = armed(spec) ? (spec.length < 60 ? 3 : 4.6) : 3.4;
    radar = new Builder().box(0, 0.35, 0, 0.5, 0.55, wide, armed(spec) ? DARK : 0xe2e5e2).post(0, -0.4, 0, 0.8, 0.22, 0.22, DARK).geometry();
  }
  s = {
    fine: whole(true), simple: whole(false), radar, hatches,
    turrets: (spec.guns ?? []).map((gun) => {
      const mount = new Builder();
      turret(mount, gun);
      const barrel = new Builder();
      gunBarrels(barrel, gun);
      return { mount: mount.geometry(), barrel: barrel.geometry() };
    }),
  };
  shapes.set(spec, s);
  return s;
}

export function buildShip(spec: ShipSpec): ShipModel {
  const s = shapesOf(spec);
  const design = DESIGNS.get(spec)!;
  const wear = newWear(spec.submarine ? 0.08 : armed(spec) ? 0.1 : 0.3);
  wear.uSections.value.set(-spec.length / 2, spec.length / spec.compartments);
  wear.uPaint.value.set(design.hull?.side ?? 0x262b2f);
  wear.uBreak.value.z = spec.submarine ? 1e4 : spec.superstructure.reduce((a, b) => Math.max(a, b.max.y), spec.freeboard) + 0.5;
  const skin = modelMaterial(wear);
  const fittings = modelMaterial(newWear(wear.uAge.value));
  const root = new Group();
  const part = (g: BufferGeometry, material: MeshStandardMaterial, to: Group): Mesh => {
    const mesh = new Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    to.add(mesh);
    return mesh;
  };
  const fine = [part(s.fine, skin, root)];
  const simple = part(s.simple, skin, root);
  let radar: Mesh | null = null;
  if (s.radar && design.radar) {
    radar = part(s.radar, fittings, root);
    radar.position.set(...design.radar);
    fine.push(radar);
  }
  const turrets = (spec.guns ?? []).map((gun, i) => {
    const mount = new Group();
    mount.position.set(gun.pivot.x, gun.pivot.y, gun.pivot.z);
    part(s.turrets[i]!.mount, fittings, mount);
    const barrel = new Group();
    part(s.turrets[i]!.barrel, fittings, barrel);
    mount.add(barrel);
    root.add(mount);
    return { mount, barrel, length: gun.barrelLength };
  });
  return { root, fine, simple, turrets, radar, funnel: [...design.funnel], cargo: design.cargo ?? 0, hull: design.hull && new Hull(spec, design.hull), wear, colour: design.hull?.side ?? 0x262b2f, materials: [skin, fittings] };
}
