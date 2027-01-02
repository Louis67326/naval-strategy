import { DirectionalLight, HemisphereLight, Group, Mesh, MeshLambertMaterial, PerspectiveCamera, Scene, WebGLRenderTarget, type WebGLRenderer } from 'three';
import type { ShipSpec } from '../sim/shipSpec';
import { designOf, shapesOf } from './shipModel';

const WIDE = 360;
const HIGH = 168;

/** Small pictures of ships for the shipyard, drawn once each from the same models as the game. */
export class Portraits {
  private readonly done = new Map<ShipSpec, string>();
  private readonly material = new MeshLambertMaterial({ vertexColors: true });
  private target: WebGLRenderTarget | null = null;

  constructor(private readonly renderer: WebGLRenderer) {}

  ready(spec: ShipSpec): string | null { return this.done.get(spec) ?? null; }

  /** Takes a few milliseconds the first time. */
  of(spec: ShipSpec): string {
    const known = this.done.get(spec);
    if (known) return known;
    const { renderer } = this;
    const scene = new Scene();
    const sun = new DirectionalLight(0xfff0dc, 3.2);
    sun.position.set(0.5, 0.9, 0.75);
    scene.add(new HemisphereLight(0xdcebf7, 0x39505e, 2.3), sun);
    const shapes = shapesOf(spec);
    const model = new Group();
    model.add(new Mesh(shapes.simple, this.material));
    if (shapes.deck) model.add(new Mesh(shapes.deck.whole, this.material));
    const { radar } = designOf(spec);
    if (shapes.radar && radar) { const m = new Mesh(shapes.radar, this.material); m.position.set(...radar); model.add(m); }
    (spec.guns ?? []).forEach((gun, i) => {
      for (const g of [shapes.turrets[i]!.mount, shapes.turrets[i]!.barrel]) {
        const m = new Mesh(g, this.material);
        m.position.set(gun.pivot.x, gun.pivot.y, gun.pivot.z);
        m.rotation.y = -gun.facing;
        model.add(m);
      }
    });
    // The bow to the right, turned a little towards the viewer, and as large as fits.
    model.rotation.y = -0.42;
    scene.add(model);
    const camera = new PerspectiveCamera(20, WIDE / HIGH, 1, 6000);
    const tall = spec.superstructure.reduce((a, s) => Math.max(a, s.max.y), spec.freeboard) + spec.length * 0.05;
    const away = Math.max((spec.length * 0.65) / (Math.tan(Math.PI / 18) * (WIDE / HIGH)), (tall * 0.8) / Math.tan(Math.PI / 18));
    camera.position.set(0, tall * 0.45 + away * 0.16, away);
    camera.lookAt(0, tall * 0.34, 0);

    const target = this.target ??= new WebGLRenderTarget(WIDE, HIGH, { samples: 4 });
    const before = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(scene, camera);
    const pixels = new Uint8Array(WIDE * HIGH * 4);
    renderer.readRenderTargetPixels(target, 0, 0, WIDE, HIGH, pixels);
    renderer.setRenderTarget(before);
    renderer.shadowMap.enabled = shadows;

    const canvas = document.createElement('canvas');
    canvas.width = WIDE;
    canvas.height = HIGH;
    const g = canvas.getContext('2d')!;
    const image = g.createImageData(WIDE, HIGH);
    // The picture comes upside down and in linear light.
    for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
      const from = ((HIGH - 1 - y) * WIDE + x) * 4;
      const to = (y * WIDE + x) * 4;
      const alpha = pixels[from + 3]!;
      for (let k = 0; k < 3; k++) image.data[to + k] = alpha ? 255 * Math.min(1, pixels[from + k]! / alpha) ** (1 / 2.2) : 0;
      image.data[to + 3] = alpha;
    }
    g.putImageData(image, 0, 0);
    const url = canvas.toDataURL('image/png');
    this.done.set(spec, url);
    return url;
  }
}
