import {
  HalfFloatType, Matrix4, PerspectiveCamera, Plane, Vector3, Vector4, WebGLRenderTarget, type Object3D, type Scene, type WebGLRenderer,
} from 'three';

const FLIP = new Matrix4().makeScale(1, -1, 1);
const TO_TEXTURE = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/** The world upside down below the sea: what a flat sea would reflect. The waves then bend it. */
export class Mirror {
  readonly target = new WebGLRenderTarget(8, 8, { type: HalfFloatType });
  /** From a point on the sea surface to a place in the picture. */
  readonly matrix = new Matrix4();
  private readonly camera = new PerspectiveCamera();

  constructor() { this.camera.matrixAutoUpdate = false; this.camera.matrixWorldAutoUpdate = false; }

  render(renderer: WebGLRenderer, scene: Scene, eye: PerspectiveCamera, hidden: readonly Object3D[]): void {
    const c = this.camera;
    eye.updateMatrixWorld();
    c.matrixWorld.multiplyMatrices(FLIP, eye.matrixWorld).multiply(FLIP);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    c.projectionMatrix.copy(eye.projectionMatrix);
    this.matrix.copy(TO_TEXTURE).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);

    // Cut off everything under water by tilting the near plane on to the surface.
    const sea = new Plane(new Vector3(0, 1, 0), 0.4).applyMatrix4(c.matrixWorldInverse);
    const cut = new Vector4(sea.normal.x, sea.normal.y, sea.normal.z, sea.constant);
    const p = c.projectionMatrix.elements;
    const q = new Vector4((Math.sign(cut.x) + p[8]!) / p[0]!, (Math.sign(cut.y) + p[9]!) / p[5]!, -1, (1 + p[10]!) / p[14]!);
    cut.multiplyScalar(2 / cut.dot(q));
    p[2] = cut.x; p[6] = cut.y; p[10] = cut.z + 1; p[14] = cut.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();

    const shown = hidden.map((o) => o.visible);
    hidden.forEach((o) => { o.visible = false; });
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, c);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = shadows;
    hidden.forEach((o, i) => { o.visible = shown[i]!; });
  }
}
