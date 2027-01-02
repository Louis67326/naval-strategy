import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Camera, DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter,
  NoBlending, Scene, ShaderMaterial, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { AIR, COMMON_GLSL, MAX_LAMPS, SHADOW_GLSL } from './glsl';

const MIPS = 4;
const COVER = 'varying vec2 vUv;\nvoid main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const half = (): WebGLRenderTarget => new WebGLRenderTarget(8, 8, {
  type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter,
});

/** Draws the scene with its full range of brightness, then adds light shafts and glow and turns it into screen colours. */
export class Picture {
  /** Light shafts: samples along each line of sight, 0 for none. */
  steps = 14;
  glow = true;
  private readonly main = new WebGLRenderTarget(8, 8, { type: HalfFloatType, samples: 4, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly haze = new WebGLRenderTarget(8, 8, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
  private readonly mips = Array.from({ length: MIPS }, half);
  private readonly sheet: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly stage = new Scene();
  private readonly lens = new Camera();
  private readonly view = {
    uDepth: { value: null as unknown }, uUnproject: { value: new Matrix4() }, uEye: { value: new Matrix4() },
  };
  private readonly shafts: ShaderMaterial;
  private readonly shrink: ShaderMaterial;
  private readonly spread: ShaderMaterial;
  private readonly finish: ShaderMaterial;

  constructor(private readonly renderer: WebGLRenderer) {
    this.main.depthTexture = new DepthTexture(8, 8, UnsignedIntType);
    this.view.uDepth.value = this.main.depthTexture;
    const plain = { depthTest: false, depthWrite: false, blending: NoBlending, vertexShader: COVER };
    const where = /* glsl */ `
      uniform sampler2D uDepth;
      uniform mat4 uUnproject;
      float far(vec2 uv) { // distance from the eye in metres
        float d = texture2D(uDepth, uv).r;
        vec4 v = uUnproject * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
        return d > 0.9999999 ? 30000.0 : length(v.xyz / v.w);
      }`;

    this.shafts = new ShaderMaterial({
      ...plain, uniforms: { ...AIR, ...this.view, uSteps: { value: 14 } },
      fragmentShader: /* glsl */ `
        ${COMMON_GLSL}
        ${SHADOW_GLSL}
        ${where}
        uniform mat4 uEye;
        uniform float uLampHaze[${MAX_LAMPS}];
        uniform int uSteps;
        varying vec2 vUv;
        void main() {
          float dist = far(vUv);
          vec4 ray = uUnproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 dir = normalize(mat3(uEye) * (ray.xyz / ray.w));
          vec3 eye = uEye[3].xyz;
          // Thicker air, more of it shows.
          float air = 0.00005 + uFogDensity * 0.3;
          float reach = min(dist, 4500.0);
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float sum = 0.0;
          float last = 0.0;
          for (int i = 0; i < 20; i++) {
            if (i >= uSteps) break;
            float f = (float(i) + jitter) / float(uSteps);
            float t = reach * f * f;
            vec3 p = eye + dir * t;
            float open = cloudShade(p);
            open *= open;
            if (t < 700.0) open *= shipShade(p);
            sum += open * exp(-air * t) * (t - last);
            last = t;
          }
          float c = dot(dir, uLightDir);
          float g = 0.62;
          float phase = (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * c, 1.5));
          vec3 light = uLightColor * (1.0 - 0.82 * uGloom) * phase * air * sum * 3.2;
          // Lamps: the exact sum along the line of sight.
          for (int i = 0; i < ${MAX_LAMPS}; i++) {
            if (i >= uLampCount || uNight < 0.01) break;
            vec3 to = uLamps[i].xyz - eye;
            float along = dot(to, dir);
            float off = sqrt(max(dot(to, to) - along * along, 0.0) + 9.0);
            float seen = (atan((dist - along) / off) + atan(along / off)) / off;
            light += uLampColors[i] * uLamps[i].w * uLampHaze[i] * seen * air * 1.7 * uNight;
          }
          gl_FragColor = vec4(light, dist);
        }`,
    });
    const blur = /* glsl */ `
      uniform sampler2D uFrom;
      uniform vec2 uTexel;
      varying vec2 vUv;`;
    this.shrink = new ShaderMaterial({
      ...plain, uniforms: { uFrom: { value: null }, uTexel: { value: new Vector2() }, uFirst: { value: 1 } },
      fragmentShader: /* glsl */ `
        ${blur}
        uniform float uFirst;
        vec3 get(vec2 o) {
          vec3 c = min(texture2D(uFrom, vUv + o * uTexel).rgb, vec3(24.0));
          // Only what is brighter than white glows.
          float b = max(c.r, max(c.g, c.b));
          return uFirst > 0.5 ? c * smoothstep(0.9, 2.2, b) / (1.0 + b * 0.12) : c;
        }
        void main() {
          vec3 c = get(vec2(0.0)) * 0.25;
          c += (get(vec2(-1.0, -1.0)) + get(vec2(1.0, -1.0)) + get(vec2(-1.0, 1.0)) + get(vec2(1.0, 1.0))) * 0.1875;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.spread = new ShaderMaterial({
      ...plain, blending: AdditiveBlending, transparent: true, uniforms: { uFrom: { value: null }, uTexel: { value: new Vector2() } },
      fragmentShader: /* glsl */ `
        ${blur}
        void main() {
          vec3 c = texture2D(uFrom, vUv).rgb * 0.25;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            if (i == 0 && j == 0) continue;
            c += texture2D(uFrom, vUv + vec2(float(i), float(j)) * uTexel).rgb * (i == 0 || j == 0 ? 0.125 : 0.0625);
          }
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.finish = new ShaderMaterial({
      ...plain, uniforms: {
        ...this.view, uScene: { value: this.main.texture }, uHazeMap: { value: this.haze.texture }, uGlowMap: { value: this.mips[0]!.texture },
        uHazeSize: { value: new Vector2(1, 1) }, uHazeOn: { value: 0 }, uGlowOn: { value: 0 }, uTint: { value: new Vector3(1, 1, 1) },
      },
      fragmentShader: /* glsl */ `
        ${where}
        uniform sampler2D uScene, uHazeMap, uGlowMap;
        uniform vec2 uHazeSize;
        uniform float uHazeOn, uGlowOn;
        varying vec2 vUv;
        /** Enlarged without leaking across edges: nearby samples count only where they are about as far away. */
        vec3 shafts() {
          float here = far(vUv);
          vec2 at = vUv * uHazeSize - 0.5;
          vec2 base = floor(at);
          vec2 f = at - base;
          vec3 sum = vec3(0.0);
          float total = 0.0;
          for (int j = -1; j <= 2; j++) for (int i = -1; i <= 2; i++) {
            vec4 s = texture2D(uHazeMap, (base + vec2(float(i), float(j)) + 0.5) / uHazeSize);
            vec2 d = vec2(float(i), float(j)) - f;
            float w = exp(-0.55 * dot(d, d)) / (0.02 + abs(s.a - here) / here);
            sum += s.rgb * w;
            total += w;
          }
          return sum / total;
        }
        void main() {
          vec3 c = texture2D(uScene, vUv).rgb;
          if (uHazeOn > 0.5) c += shafts();
          if (uGlowOn > 0.5) c += texture2D(uGlowMap, vUv).rgb * 0.11;
          vec2 v = vUv - 0.5;
          c *= 1.0 - 0.28 * dot(v, v);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          // A touch more colour, warm lights and cool shadows.
          float l = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          gl_FragColor.rgb = max(mix(vec3(l), gl_FragColor.rgb, 1.1) * mix(vec3(0.97, 1.0, 1.045), vec3(1.02, 1.0, 0.975), smoothstep(0.0, 0.7, l)), 0.0);
          #include <colorspace_fragment>
          gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
        }`,
    });
    const triangle = new BufferGeometry();
    triangle.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.sheet = new Mesh(triangle, this.finish);
    this.sheet.frustumCulled = false;
    this.stage.add(this.sheet);
  }

  resize(width: number, height: number): void {
    this.main.setSize(width, height);
    this.haze.setSize(Math.ceil(width / 4), Math.ceil(height / 4));
    (this.finish.uniforms.uHazeSize!.value as Vector2).set(this.haze.width, this.haze.height);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, width >> (i + 2)), Math.max(2, height >> (i + 2))));
  }

  private pass(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.sheet.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.stage, this.lens);
  }

  render(scene: Scene, camera: PerspectiveCamera): void {
    const { renderer } = this;
    renderer.setRenderTarget(this.main);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.autoClear = false;
    this.view.uUnproject.value.copy(camera.projectionMatrixInverse);
    this.view.uEye.value.copy(camera.matrixWorld);

    const shafts = this.steps > 0;
    this.finish.uniforms.uHazeOn!.value = shafts ? 1 : 0;
    if (shafts) { this.shafts.uniforms.uSteps!.value = this.steps; this.pass(this.shafts, this.haze); }

    this.finish.uniforms.uGlowOn!.value = this.glow ? 1 : 0;
    if (this.glow) {
      const u = this.shrink.uniforms;
      let from: WebGLRenderTarget = this.main;
      this.mips.forEach((to, i) => {
        u.uFrom!.value = from.texture;
        (u.uTexel!.value as Vector2).set(i ? 1 / from.width : 1.6 / from.width, i ? 1 / from.height : 1.6 / from.height);
        u.uFirst!.value = i ? 0 : 1;
        this.pass(this.shrink, to);
        from = to;
      });
      for (let i = MIPS - 1; i > 0; i--) {
        const wide = this.mips[i]!;
        this.spread.uniforms.uFrom!.value = wide.texture;
        (this.spread.uniforms.uTexel!.value as Vector2).set(1 / wide.width, 1 / wide.height);
        this.pass(this.spread, this.mips[i - 1]!);
      }
    }
    this.pass(this.finish, null);
    renderer.autoClear = true;
  }
}
