import {
  BackSide, HalfFloatType, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector2, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { AIR, COMMON_GLSL } from './glsl';

const MAX_STEPS = 28;
/** Clouds are soft, so they are drawn with few pixels and many samples, and then smoothed. */
const CLOUD_SCALE = 1 / 3;

const DOME = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
    gl_Position.z = gl_Position.w * 0.999999;
  }`;

/** Sky dome with sun, moon, stars and a layer of clouds with real depth. Drawn last, behind everything. */
export class Sky {
  readonly mesh: Mesh;
  private readonly picture = new WebGLRenderTarget(8, 8, { type: HalfFloatType, depthBuffer: false });
  private readonly uniforms = { uSteps: { value: 20 }, uClouds: { value: this.picture.texture }, uSize: { value: new Vector2(1, 1) } };
  private readonly stage = new Scene();

  constructor() {
    this.mesh = new Mesh(new SphereGeometry(1, 32, 16), new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { ...this.uniforms, ...AIR },
      vertexShader: DOME,
      fragmentShader: /* glsl */ `
        ${COMMON_GLSL}
        uniform sampler2D uClouds;
        uniform vec2 uSize;
        varying vec3 vDir;
        float stars(vec3 dir) {
          vec3 q = dir * 230.0;
          vec3 cell = floor(q);
          float pick = hash12(cell.xy + cell.z * 17.3);
          return smoothstep(0.45, 0.1, length(fract(q) - 0.5)) * smoothstep(0.985, 1.0, pick);
        }
        void main() {
          vec3 dir = normalize(vDir);
          vec3 color = skyColor(dir);
          float up = max(dir.y, 0.0);
          if (uNight > 0.3 && up > 0.0) color += vec3(0.5, 0.56, 0.7) * stars(dir) * (uNight - 0.3) * (1.0 - uGloom) * smoothstep(0.02, 0.3, up);
          float s = max(dot(dir, uSunDir), 0.0);
          color += uLightColor * (1.0 - uNight) * (1.0 - 0.95 * uGloom) * smoothstep(0.99985, 0.99995, s) * 14.0;
          float m = max(dot(dir, uMoonDir), 0.0);
          color += vec3(0.9, 0.93, 1.0) * uNight * (1.0 - 0.9 * uGloom) * (smoothstep(0.99975, 0.99984, m) * 1.3 + 0.05 * pow(m, 900.0));

          // Under a closed sky the clouds become darker and lighter patches.
          vec2 p = dir.xz / (up + 0.12);
          float n = texture2D(uCloudMap, p * 0.05 + uCloudShift / 90000.0).r;
          color *= 1.0 - uGloom * 0.35 * (smoothstep(0.35, 0.8, n) - 0.4) * smoothstep(0.0, 0.3, up);
          float seen = smoothstep(0.03, 0.2, dir.y) * (1.0 - smoothstep(0.7, 1.0, uGloom));
          if (seen > 0.0) {
            vec2 uv = gl_FragCoord.xy / uSize;
            vec2 texel = 1.0 / vec2(textureSize(uClouds, 0));
            vec4 c = texture2D(uClouds, uv) * 0.2;
            for (int i = 0; i < 4; i++) {
              vec2 o = vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0);
              c += texture2D(uClouds, uv + o * texel * 0.75) * 0.12 + texture2D(uClouds, uv + vec2(o.x + o.y, o.x - o.y) * texel * 0.9) * 0.08;
            }
            color = mix(color, color * c.a + c.rgb, seen);
          }
          gl_FragColor = vec4(color, 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;

    const clouds = new Mesh(this.mesh.geometry, new ShaderMaterial({
      side: BackSide, depthWrite: false, depthTest: false, uniforms: { ...this.uniforms, ...AIR }, vertexShader: DOME,
      fragmentShader: /* glsl */ `
        ${COMMON_GLSL}
        uniform int uSteps;
        varying vec3 vDir;
        const float DEEP = 750.0;
        float cloudAt(vec2 p, float h) {
          float shape = smoothstep(0.1, 1.0, h) * 0.95 + 0.6 * (1.0 - smoothstep(0.0, 0.25, h));
          return max(0.0, cloudCover(p) - shape);
        }
        /** Light collected on the way through the layer, and the share of the sky behind it still seen. */
        vec4 clouds(vec3 dir) {
          float start = (CLOUD_BASE - cameraPosition.y) / dir.y;
          float stride = min(DEEP / dir.y, 3600.0) / float(uSteps);
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float s = max(dot(dir, uLightDir), 0.0);
          vec3 direct = SUN_COLOR * (0.72 + 1.5 * pow(s, 9.0));
          vec3 shade = uHaze * 0.72 + uSkyMid * 0.35 + uGlow * 0.25;
          vec3 sum = vec3(0.0);
          float through = 1.0;
          for (int i = 0; i < ${MAX_STEPS}; i++) {
            if (i >= uSteps || through < 0.03) break;
            vec3 p = cameraPosition + dir * (start + (float(i) + 0.25 + 0.5 * jitter) * stride);
            float h = (p.y - CLOUD_BASE) / DEEP;
            float d = cloudAt(p.xz, h);
            if (d < 0.01) continue;
            float toSun = cloudAt(p.xz + uLightDir.xz * 230.0, h + 0.22);
            float lit = exp(-3.0 * toSun) * mix(0.75, 1.0, h);
            float stop = 1.0 - exp(-d * stride * 0.008);
            sum += through * stop * (direct * lit + shade * mix(0.75, 1.0, h));
            through *= 1.0 - stop;
          }
          return vec4(sum, through);
        }
        void main() {
          vec3 dir = normalize(vDir);
          gl_FragColor = dir.y > 0.025 ? clouds(dir) : vec4(0.0, 0.0, 0.0, 1.0);
        }`,
    }));
    clouds.frustumCulled = false;
    this.stage.add(clouds);
  }

  resize(width: number, height: number): void {
    this.uniforms.uSize.value.set(width, height);
    this.picture.setSize(Math.ceil(width * CLOUD_SCALE), Math.ceil(height * CLOUD_SCALE));
  }

  /** To be done before the scene itself is drawn. */
  render(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    if (AIR.uGloom.value >= 1) return;
    renderer.setRenderTarget(this.picture);
    renderer.render(this.stage, camera);
    renderer.setRenderTarget(null);
  }

  set steps(n: number) { this.uniforms.uSteps.value = Math.min(MAX_STEPS, n); }
}
