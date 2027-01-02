import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Matrix4, Mesh, SphereGeometry, Vector3, type Material,
} from 'three';
import { GLAZED, LAMP, METAL, PAINT, TILES, modelMaterial } from './material';

export type Point = readonly [number, number, number];
export const GLASS = 0x10202c;
const colours = new Map<number, Color>();
const colour = (c: number): Color => { let v = colours.get(c); if (!v) colours.set(c, v = new Color(c)); return v; };

/** Room for one container: the middle of its floor, and its colour. Cooled ones have a machine at one end. */
export interface Slot { x: number; y: number; z: number; color: number; cooled?: boolean }

/** Collects coloured shapes and merges them so that a whole ship costs one draw call. */
export class Builder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly paint: number[] = [];
  private readonly kinds: number[] = [];
  /** What the next parts are made of: see material.ts. Dark glass is always glazed. */
  kind: number = PAINT;
  /** Places of the hatches over missiles. */
  readonly hatches: [number, number, number][] = [];
  /** Places for containers on deck. They are drawn apart from the ship, as many as it carries: see deckCargo.ts. */
  readonly containers: Slot[] = [];

  /** `fine` models have rails, rounded edges and small fittings; the others are for a distance. */
  constructor(readonly fine = true) {}

  get triangles(): number { return this.kinds.length / 3; }

  /** Runs `make` with another material. */
  of(kind: number, make: (b: this) => void): this {
    const was = this.kind;
    this.kind = kind;
    make(this);
    this.kind = was;
    return this;
  }
  /** Builds something round its own origin, then turns it and sets it down here. `angle` is from +X towards -Z. */
  turned(x: number, y: number, z: number, angle: number, make: (b: this) => void): this {
    const from = this.kinds.length;
    make(this);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    for (let i = from * 3; i < this.kinds.length * 3; i += 3) {
      for (const [list, dx, dz] of [[this.position, x, z], [this.normal, 0, 0]] as const) {
        const [u, v] = [list[i]!, list[i + 2]!];
        list[i] = u * c + v * s + dx;
        list[i + 2] = v * c - u * s + dz;
      }
      this.position[i + 1]! += y;
    }
    return this;
  }
  /** Runs `make` only for detailed models. */
  detail(make: (b: this) => void): this { if (this.fine) make(this); return this; }

  vertex(p: Point | Vector3, n: Point | Vector3, c: Color, kind = this.kind): void {
    if (p instanceof Vector3) this.position.push(p.x, p.y, p.z); else this.position.push(p[0], p[1], p[2]);
    if (n instanceof Vector3) this.normal.push(n.x, n.y, n.z); else this.normal.push(n[0], n[1], n[2]);
    this.paint.push(c.r, c.g, c.b);
    this.kinds.push(kind);
  }

  add(geometry: BufferGeometry, color: number, matrix?: Matrix4): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position!;
    const n = g.attributes.normal!;
    const own = colour(color);
    const kind = color === GLASS ? GLAZED : this.kind;
    for (let i = 0; i < p.count; i++) {
      this.position.push(p.getX(i), p.getY(i), p.getZ(i));
      this.normal.push(n.getX(i), n.getY(i), n.getZ(i));
      this.paint.push(own.r, own.g, own.b);
      this.kinds.push(kind);
    }
    return this;
  }

  /** Flat convex face, seen from the side that looks away from `inside`. */
  face(points: readonly Vector3[], inside: Vector3, color: number): this {
    const n = new Vector3().subVectors(points[1]!, points[0]!).cross(new Vector3().subVectors(points[2]!, points[0]!)).normalize();
    const out = new Vector3().subVectors(points[0]!, inside).dot(n) >= 0;
    if (!out) n.negate();
    const c = colour(color);
    const kind = color === GLASS ? GLAZED : this.kind;
    for (let i = 1; i < points.length - 1; i++) {
      for (const k of out ? [0, i, i + 1] : [0, i + 1, i]) this.vertex(points[k]!, n, c, kind);
    }
    return this;
  }

  lamp(x: number, y: number, z: number, r: number, color: number): this {
    return this.of(LAMP, (b) => b.add(new SphereGeometry(r, 6, 4), color, new Matrix4().makeTranslation(x, y, z)));
  }

  /** Box given by its centre on X and Z, its bottom, and its size. `taper` narrows the top. Edges are bevelled close up. */
  box(x: number, bottom: number, z: number, sx: number, sy: number, sz: number, color: number, taper = 1): this {
    const least = Math.min(sx, sy, sz);
    const c = this.fine && least > 0.9 && color !== GLASS ? Math.min(0.14, least * 0.07) : 0;
    if (!c) {
      const g = new BoxGeometry(sx, sy, sz);
      if (taper !== 1) {
        const p = g.attributes.position!;
        for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * taper, p.getY(i), p.getZ(i) * taper);
        g.computeVertexNormals();
      }
      return this.add(g, color, new Matrix4().makeTranslation(x, bottom + sy / 2, z));
    }
    const middle = new Vector3(x, bottom + sy / 2, z);
    // Every corner has three points, each drawn back from two of the three faces that meet there.
    const at = (i: number, j: number, k: number, axis: number): Vector3 => {
      const t = j > 0 ? taper : 1;
      return new Vector3(
        x + i * ((sx / 2) * t - (axis === 0 ? 0 : c)), middle.y + j * (sy / 2 - (axis === 1 ? 0 : c)), z + k * ((sz / 2) * t - (axis === 2 ? 0 : c)));
    };
    for (const s of [-1, 1]) {
      this.face([at(s, -1, -1, 0), at(s, 1, -1, 0), at(s, 1, 1, 0), at(s, -1, 1, 0)], middle, color);
      this.face([at(-1, s, -1, 1), at(1, s, -1, 1), at(1, s, 1, 1), at(-1, s, 1, 1)], middle, color);
      this.face([at(-1, -1, s, 2), at(1, -1, s, 2), at(1, 1, s, 2), at(-1, 1, s, 2)], middle, color);
      for (const t of [-1, 1]) {
        this.face([at(s, t, -1, 0), at(s, t, 1, 0), at(s, t, 1, 1), at(s, t, -1, 1)], middle, color);
        this.face([at(s, -1, t, 0), at(s, 1, t, 0), at(s, 1, t, 2), at(s, -1, t, 2)], middle, color);
        this.face([at(-1, s, t, 1), at(1, s, t, 1), at(1, s, t, 2), at(-1, s, t, 2)], middle, color);
        for (const u of [-1, 1]) this.face([at(s, t, u, 0), at(s, t, u, 1), at(s, t, u, 2)], middle, color);
      }
    }
    return this;
  }

  /** Pitched roof on walls of this size, with the ridge along `axis`. `hip` pulls in the ends of the ridge. */
  gable(x: number, bottom: number, z: number, sx: number, rise: number, sz: number, roof: number, wall: number, axis: 'x' | 'z' = 'z', hip = 0): this {
    const over = 0.45;
    const long = axis === 'z';
    const at = (along: number, y: number, side: number): Vector3 => (long ? new Vector3(x + side, bottom + y, z + along) : new Vector3(x + along, bottom + y, z + side));
    const [half, wide] = long ? [sz / 2, sx / 2] : [sx / 2, sz / 2];
    const drop = (-over * rise) / wide;
    const end = half + over;
    const ridge = end - hip;
    const inside = at(0, -50, 0);
    this.of(TILES, () => {
      for (const s of [-1, 1]) {
        this.face([at(-end, drop, s * (wide + over)), at(end, drop, s * (wide + over)), at(ridge, rise, 0), at(-ridge, rise, 0)], inside, roof);
        if (hip) this.face([at(s * end, drop, -wide - over), at(s * end, drop, wide + over), at(s * ridge, rise, 0)], inside, roof);
      }
    });
    if (!hip) for (const s of [-1, 1]) this.face([at(s * half, 0, -wide), at(s * half, 0, wide), at(s * half, rise, 0)], at(0, 0, 0), wall);
    return this;
  }

  /** Flat square let into a wall at x or z: a window, door or sign. `faces` is the way the wall looks. */
  pane(x: number, y: number, z: number, width: number, height: number, faces: 'x' | '-x' | 'z' | '-z', color: number): this {
    const s = faces.startsWith('-') ? -1 : 1;
    const w = width / 2;
    const p = faces.endsWith('x') ? [[0, -w], [0, w]] : [[-w, 0], [w, 0]];
    const points = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => new Vector3(x + p[i!]![0]!, y + j! * height, z + p[i!]![1]!));
    return this.face(points, new Vector3(x - (faces.endsWith('x') ? s : 0), y, z - (faces.endsWith('z') ? s : 0)), color);
  }

  post(x: number, bottom: number, z: number, height: number, r0: number, r1: number, color: number): this {
    return this.add(new CylinderGeometry(r1, r0, height, this.fine ? 16 : 8), color, new Matrix4().makeTranslation(x, bottom + height / 2, z));
  }

  /** Cylinder lying along the bow direction, starting at x. */
  barrel(x: number, y: number, z: number, len: number, r: number, color: number, narrow = 0.8): this {
    const m = new Matrix4().makeRotationZ(-Math.PI / 2).setPosition(x + len / 2, y, z);
    return this.add(new CylinderGeometry(r * narrow, r, len, this.fine ? 16 : 8), color, m);
  }

  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number): this {
    const m = new Matrix4().makeScale(rx, ry, rz).setPosition(x, y, z);
    return this.add(new SphereGeometry(1, this.fine ? 20 : 8, this.fine ? 12 : 5), color, m);
  }

  /** Round bar between two points. Only thick ones have ends. */
  rod(a: Point, b: Point, r: number, color: number, sides = 4): this {
    const from = new Vector3(...a);
    const way = new Vector3(...b).sub(from);
    const u = new Vector3(0, 1, 0);
    if (Math.abs(way.y) > 0.9 * way.length()) u.set(1, 0, 0);
    u.cross(way).normalize();
    const v = new Vector3().crossVectors(way, u).normalize();
    const c = colour(color);
    const ring = Array.from({ length: sides + 1 }, (_, i) => {
      const t = (i / sides) * 2 * Math.PI;
      const n = new Vector3().addScaledVector(u, Math.cos(t)).addScaledVector(v, Math.sin(t));
      const p = from.clone().addScaledVector(n, r);
      return { n, p, q: p.clone().add(way) };
    });
    // Thick ones would be seen through from the end.
    if (r > 0.45 && sides > 4) {
      const middle = from.clone().addScaledVector(way, 0.5);
      this.face(ring.slice(0, sides).map((e) => e.p), middle, color).face(ring.slice(0, sides).map((e) => e.q), middle, color);
    }
    for (let i = 0; i < sides; i++) {
      const s = ring[i]!;
      const t = ring[i + 1]!;
      this.vertex(s.p, s.n, c); this.vertex(t.p, t.n, c); this.vertex(s.q, s.n, c);
      this.vertex(t.p, t.n, c); this.vertex(t.q, t.n, c); this.vertex(s.q, s.n, c);
    }
    return this;
  }

  /** Guard rail along a line of points at deck level. */
  rail(points: readonly Point[], color = 0xc9cfd1, height = 1.1): this {
    if (!this.fine) return this;
    return this.of(METAL, () => {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const posts = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 1.9));
        for (let k = 0; k < posts; k++) {
          const p: Point = [a[0] + ((b[0] - a[0]) * k) / posts, a[1] + ((b[1] - a[1]) * k) / posts, a[2] + ((b[2] - a[2]) * k) / posts];
          this.rod(p, [p[0], p[1] + height, p[2]], 0.035, color, 3);
        }
        for (const h of [1, 0.67, 0.34]) this.rod([a[0], a[1] + height * h, a[2]], [b[0], b[1] + height * h, b[2]], h === 1 ? 0.035 : 0.02, color, 3);
      }
    });
  }
  /** Guard rail round a rectangle. */
  fence(x: number, y: number, z: number, sx: number, sz: number, color?: number): this {
    const [a, b, c, d] = [x - sx / 2, x + sx / 2, z - sz / 2, z + sz / 2];
    return this.rail([[a, y, c], [b, y, c], [b, y, d], [a, y, d], [a, y, c]], color);
  }

  ladder(x: number, bottom: number, z: number, height: number, color = 0xc9cfd1, along: 'x' | 'z' = 'z'): this {
    if (!this.fine) return this;
    const at = (s: number, y: number): Point => (along === 'z' ? [x, y, z + s] : [x + s, y, z]);
    return this.of(METAL, () => {
      for (const s of [-0.25, 0.25]) this.rod(at(s, bottom), at(s, bottom + height), 0.035, color, 3);
      for (let y = 0.3; y < height; y += 0.35) this.rod(at(-0.25, bottom + y), at(0.25, bottom + y), 0.02, color, 3);
    });
  }

  /** Open girder of four bars with crossing braces. */
  lattice(a: Point, b: Point, wide: number, narrow: number, color: number, r = 0.09): this {
    if (!this.fine) return this.rod(a, b, wide * 0.4, color, 4);
    const from = new Vector3(...a);
    const way = new Vector3(...b).sub(from);
    const u = new Vector3(0, 0, 1);
    if (Math.abs(way.z) > 0.9 * way.length()) u.set(1, 0, 0);
    u.addScaledVector(way, -u.dot(way) / way.lengthSq()).normalize();
    const v = new Vector3().crossVectors(way, u).normalize();
    const bays = Math.max(1, Math.round(way.length() / (wide * 1.3)));
    const corner = (bay: number, k: number): Point => {
      const f = bay / bays;
      const w = (wide + (narrow - wide) * f) / 2;
      const p = from.clone().addScaledVector(way, f).addScaledVector(u, k & 1 ? w : -w).addScaledVector(v, k & 2 ? w : -w);
      return [p.x, p.y, p.z];
    };
    const sides = [[0, 1], [1, 3], [3, 2], [2, 0]] as const;
    for (let k = 0; k < 4; k++) this.rod(corner(0, k), corner(bays, k), r, color, 4);
    for (let i = 0; i < bays; i++) for (const [p, q] of sides) {
      this.rod(corner(i, i & 1 ? p : q), corner(i + 1, i & 1 ? q : p), r * 0.55, color, 3);
      this.rod(corner(i + 1, p), corner(i + 1, q), r * 0.55, color, 3);
    }
    return this;
  }

  /** Hands over what has been made so far and starts afresh. */
  take(): BufferGeometry {
    const g = this.geometry();
    for (const list of [this.position, this.normal, this.paint, this.kinds]) list.length = 0;
    return g;
  }
  geometry(): BufferGeometry {
    const n = this.kinds.length;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    // Small numbers keep a large model to 32 bytes a corner.
    const normals = new Int16Array(n * 4);
    const paint = new Uint16Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        normals[i * 4 + k] = Math.round(this.normal[i * 3 + k]! * 32767);
        paint[i * 4 + k] = Math.round(Math.min(1, this.paint[i * 3 + k]!) * 65535);
      }
      paint[i * 4 + 3] = 65535;
    }
    g.setAttribute('normal', new BufferAttribute(normals, 4, true));
    g.setAttribute('color', new BufferAttribute(paint, 4, true));
    g.setAttribute('kind', new BufferAttribute(new Float32Array(this.kinds), 1));
    return g;
  }

  build(material: Material = modelMaterial()): Mesh {
    const mesh = new Mesh(this.geometry(), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}
