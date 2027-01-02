import { PORT_TRADE, type GoodId } from './market';
import { clamp, vec, type Vec3 } from './math';

/** Terrain, coastline and harbours. Heights in metres, sea level 0, deterministic. */
export interface Island { name: string; x: number; z: number; rx: number; rz: number; peak: number; twist: number }

export const ISLANDS: Island[] = [
  { name: 'Calder Island', x: -8000, z: -800, rx: 2700, rz: 5000, peak: 420, twist: 0.4 },
  { name: 'Reach Island', x: 6000, z: -6000, rx: 2500, rz: 1800, peak: 260, twist: 2.1 },
  { name: 'Midway', x: 300, z: 400, rx: 1300, rz: 1000, peak: 150, twist: 3.7 },
  { name: 'Sable Island', x: 6800, z: 4600, rx: 2000, rz: 2700, peak: 330, twist: 5.2 },
  { name: 'Skerry', x: -900, z: -7800, rx: 1900, rz: 1200, peak: 210, twist: 1.3 },
  { name: 'Tarn Island', x: -1300, z: 7600, rx: 2200, rz: 1300, peak: 190, twist: 4.4 },
  { name: 'Gull Rock', x: 3400, z: -1500, rx: 420, rz: 560, peak: 70, twist: 0.9 },
  { name: 'Seal Rock', x: -3600, z: 3700, rx: 520, rz: 380, peak: 60, twist: 2.8 },
];

export interface PortDefinition {
  name: string;
  /** Which island, and the direction from its centre, clockwise from east on the map. */
  island: number; angle: number;
  shipyard: boolean;
  /** Longest ship the berth takes. */
  maxLength: number;
  /** Goods this port makes (twice for two factories) and goods it is short of. */
  makes: GoodId[];
  needs: GoodId[];
}
/** Islands and harbours that have been built since the start of the game. */
export interface LandState { islands: Island[]; ports: PortDefinition[]; /** Harbours that have been dredged, and the longest ship they take now. */ deepened?: [portId: number, maxLength: number][] }

const DEG = Math.PI / 180;

/** Order matters: markets and saved games refer to ports by position in this list. */
export const PORT_DEFINITIONS: Omit<PortDefinition, 'makes' | 'needs'>[] = [
  { name: 'Westhaven', island: 0, angle: -32 * DEG, shipyard: true, maxLength: 400 },
  { name: 'Port Calder', island: 0, angle: 30 * DEG, shipyard: false, maxLength: 400 },
  { name: 'Skerry Point', island: 4, angle: 75 * DEG, shipyard: false, maxLength: 120 },
  { name: 'Northreach', island: 1, angle: 125 * DEG, shipyard: false, maxLength: 400 },
  { name: 'Midway Cay', island: 2, angle: -20 * DEG, shipyard: false, maxLength: 200 },
  { name: 'Eastmark', island: 3, angle: 205 * DEG, shipyard: true, maxLength: 400 },
  { name: 'Sable Bay', island: 3, angle: 150 * DEG, shipyard: false, maxLength: 200 },
  { name: 'Tarn Harbour', island: 5, angle: -60 * DEG, shipyard: true, maxLength: 400 },
];

export interface Port extends PortDefinition {
  id: number;
  /** On the waterline, where the quay stands. */
  quay: { x: number; z: number };
  /** Unit vector pointing out to sea. */
  seaward: { x: number; z: number };
  /** Centre of the harbour water. */
  centre: { x: number; z: number };
}

export const HARBOUR_RADIUS = 400;
const HARBOUR_OFFSET = 500;
const SEABED_SLOPE = 0.12;
const DEEPEST = -200;

const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash(x: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const u = smoothstep(0, 1, x - xi);
  const v = smoothstep(0, 1, z - zi);
  const top = hash(xi, zi) * (1 - u) + hash(xi + 1, zi) * u;
  const low = hash(xi, zi + 1) * (1 - u) + hash(xi + 1, zi + 1) * u;
  return top * (1 - v) + low * v;
}

/** Roughly how far inland a point is; negative at sea. Never overstates distance offshore. */
function inland(i: Island, x: number, z: number): number {
  const dx = (x - i.x) / i.rx;
  const dz = (z - i.z) / i.rz;
  const a = Math.atan2(dz, dx);
  const edge = 1 + 0.09 * Math.sin(2 * a + i.twist) + 0.06 * Math.sin(3 * a + 2.3 * i.twist)
    + 0.035 * Math.sin(5 * a + 3.1 * i.twist) + 0.015 * Math.sin(11 * a + i.twist);
  return (edge - Math.hypot(dx, dz)) * Math.min(i.rx, i.rz);
}

export class Land {
  readonly islands: Island[] = [...ISLANDS];
  readonly ports: Port[] = [];

  constructor(built?: LandState) {
    PORT_DEFINITIONS.forEach((definition, id) => {
      const trade = PORT_TRADE[id]!;
      this.addPort({ ...definition, makes: [...trade.makes], needs: [...trade.needs] });
    });
    for (const island of built?.islands ?? []) this.addIsland(island);
    for (const port of built?.ports ?? []) this.addPort(port);
    for (const [id, maxLength] of built?.deepened ?? []) this.ports[id]!.maxLength = maxLength;
  }

  /** What has been added to the map, to go in a saved game. */
  save(): LandState {
    return {
      islands: this.islands.slice(ISLANDS.length).map((i) => ({ ...i })),
      ports: this.ports.slice(PORT_DEFINITIONS.length).map(({ name, island, angle, shipyard, maxLength, makes, needs }) =>
        ({ name, island, angle, shipyard, maxLength, makes: [...makes], needs: [...needs] })),
      deepened: this.ports.slice(0, PORT_DEFINITIONS.length).flatMap((p, i) => (p.maxLength !== PORT_DEFINITIONS[i]!.maxLength ? [[i, p.maxLength] as [number, number]] : [])),
    };
  }

  addIsland(island: Island): number { return this.islands.push({ ...island }) - 1; }
  addPort(definition: PortDefinition): Port {
    const port = this.survey(definition);
    this.ports.push(port);
    return port;
  }

  /** Where a harbour would lie if it were built here. */
  survey(definition: PortDefinition): Port {
    const island = this.islands[definition.island]!;
    const dx = Math.cos(definition.angle);
    const dz = Math.sin(definition.angle);
    let near = 0;
    let far = 2 * Math.max(island.rx, island.rz);
    for (let i = 0; i < 40; i++) {
      const mid = (near + far) / 2;
      if (inland(island, island.x + dx * mid, island.z + dz * mid) > 0) near = mid; else far = mid;
    }
    const quay = { x: island.x + dx * near, z: island.z + dz * near };
    const gx = this.shoreDistance(quay.x + 20, quay.z) - this.shoreDistance(quay.x - 20, quay.z);
    const gz = this.shoreDistance(quay.x, quay.z + 20) - this.shoreDistance(quay.x, quay.z - 20);
    const size = Math.hypot(gx, gz);
    const seaward = { x: gx / size, z: gz / size };
    return {
      ...definition, id: this.ports.length, quay, seaward,
      centre: { x: quay.x + seaward.x * HARBOUR_OFFSET, z: quay.z + seaward.z * HARBOUR_OFFSET },
    };
  }

  /** Approximate distance to the nearest coast: positive at sea, negative ashore. */
  shoreDistance(x: number, z: number): number {
    let best = Infinity;
    for (const i of this.islands) best = Math.min(best, -inland(i, x, z));
    return best;
  }

  /** Ground height; the sea bed is negative. */
  height(x: number, z: number): number {
    let s = -Infinity;
    let owner = this.islands[0]!;
    for (const i of this.islands) {
      const d = inland(i, x, z);
      if (d > s) { s = d; owner = i; }
    }
    if (s <= 0) return Math.max(DEEPEST, s * SEABED_SLOPE);
    const size = Math.min(owner.rx, owner.rz);
    const rough = 0.6 * noise(x / 620, z / 620) + 0.28 * noise(x / 230, z / 230) + 0.12 * noise(x / 90, z / 90);
    let hills = owner.peak * smoothstep(60, size * 0.85, s) * (0.25 + 1.3 * rough);
    // Level ground for the town behind each quay.
    for (const p of this.ports) hills *= smoothstep(300, 1000, Math.hypot(x - p.quay.x, z - p.quay.z));
    return 5 * (1 - Math.exp(-s / 50)) + hills;
  }

  /** Horizontal unit vector towards deeper water. */
  downhill(x: number, z: number): Vec3 {
    const gx = this.shoreDistance(x + 15, z) - this.shoreDistance(x - 15, z);
    const gz = this.shoreDistance(x, z + 15) - this.shoreDistance(x, z - 15);
    const size = Math.hypot(gx, gz) || 1;
    return vec(gx / size, 0, gz / size);
  }

  /** The harbour whose water contains this point. */
  harbourAt(x: number, z: number): Port | null {
    return this.ports.find((p) => Math.hypot(x - p.centre.x, z - p.centre.z) < HARBOUR_RADIUS) ?? null;
  }
}
