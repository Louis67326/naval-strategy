import {
  BufferAttribute, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh,
  RepeatWrapping, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, type Texture,
} from 'three';
import { Rng } from '../sim/math';
import { WAVE_COUNT, type WaveField } from '../sim/waves';
import { AIR, COMMON_GLSL, WAVES_GLSL } from './glsl';

const SECTORS = 320;
const INNER = 3;
const OUTER = 24000;

/** Rings centred on the camera whose cells grow with distance, so detail sits where it shows. */
function buildDisc(): BufferGeometry {
  const step = (2 * Math.PI) / SECTORS;
  const radii: number[] = [];
  for (let r = INNER; r < OUTER; r *= 1 + Math.max(step * 1.2, r < 30 ? 0.12 : 0)) radii.push(r);
  radii.push(OUTER);
  const positions = new Float32Array((1 + radii.length * SECTORS) * 3);
  const index: number[] = [];
  radii.forEach((r, ring) => {
    for (let s = 0; s < SECTORS; s++) {
      const o = (1 + ring * SECTORS + s) * 3;
      positions[o] = r * Math.cos(s * step);
      positions[o + 2] = r * Math.sin(s * step);
      const next = (s + 1) % SECTORS;
      const a = 1 + ring * SECTORS + s;
      const b = 1 + ring * SECTORS + next;
      if (ring === 0) index.push(0, b, a);
      else index.push(a - SECTORS, b - SECTORS, b, a - SECTORS, b, a);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  geometry.boundingSphere = new Sphere(new Vector3(), Infinity);
  return geometry;
}

/** Seamless texture: ripple slopes in R and G, foam pattern in B. */
function buildDetailTexture(): DataTexture {
  const size = 256;
  const rng = new Rng(11);
  const ripples = Array.from({ length: 36 }, () => {
    const angle = rng.range(0, 2 * Math.PI);
    const f = 2 + 22 * rng.next() ** 1.6;
    const kx = Math.round(Math.cos(angle) * f);
    const ky = Math.round(Math.sin(angle) * f);
    return { kx, ky, a: 1 / (1 + Math.hypot(kx, ky)) ** 0.9, p: rng.range(0, 2 * Math.PI) };
  });
  const noise = (cells: number): ((x: number, y: number) => number) => {
    const grid = Array.from({ length: cells * cells }, () => rng.next());
    const at = (x: number, y: number): number => grid[(y % cells) * cells + (x % cells)]!;
    return (u, v) => {
      const x = u * cells; const y = v * cells;
      const xi = Math.floor(x); const yi = Math.floor(y);
      const sx = (x - xi) ** 2 * (3 - 2 * (x - xi)); const sy = (y - yi) ** 2 * (3 - 2 * (y - yi));
      const top = at(xi, yi) * (1 - sx) + at(xi + 1, yi) * sx;
      const low = at(xi, yi + 1) * (1 - sx) + at(xi + 1, yi + 1) * sx;
      return top * (1 - sy) + low * sy;
    };
  };
  const octaves = [noise(8), noise(16), noise(32), noise(64)];
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size; const v = y / size;
      let sx = 0; let sy = 0;
      for (const r of ripples) {
        const c = r.a * Math.cos(2 * Math.PI * (r.kx * u + r.ky * v) + r.p);
        sx += r.kx * c; sy += r.ky * c;
      }
      // Ridged noise looks like the lacy edges of sea foam.
      let foam = 0;
      octaves.forEach((n, i) => { foam += (1 - Math.abs(2 * n(u, v) - 1)) * 0.5 ** (i + 1); });
      const o = (y * size + x) * 4;
      data[o] = 127.5 + 127.5 * Math.tanh(sx * 0.16);
      data[o + 1] = 127.5 + 127.5 * Math.tanh(sy * 0.16);
      data[o + 2] = 255 * Math.min(1, foam);
      data[o + 3] = 255;
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Detail texture repeats every this many metres; the origin offset wraps to match. */
const DETAIL_SPAN = 1470; // common multiple of the tile sizes used in the shader (30, 7, 49)

export class Ocean {
  readonly mesh: Mesh;
  /** Also used for the clouds. */
  readonly detail: Texture;
  private readonly uniforms = {
    uWaves: { value: Array.from({ length: WAVE_COUNT }, () => new Vector4()) },
    uPhases: { value: new Array<number>(WAVE_COUNT).fill(0) },
    uDetail: { value: buildDetailTexture() as Texture },
    uDetailOffset: { value: new Vector2() },
    uTime: { value: 0 },
    uCamera: { value: new Vector3() },
    uFoamMap: { value: null as Texture | null },
    uFoamCentre: { value: new Vector2() },
    uFoamSize: { value: 1 },
    uWaveHeight: { value: 1 },
  };

  constructor(foamMap: Texture, foamSize: number) {
    this.uniforms.uFoamMap.value = foamMap;
    this.uniforms.uFoamSize.value = foamSize;
    const material = new ShaderMaterial({
      uniforms: { ...this.uniforms, ...AIR },
      vertexShader: /* glsl */ `
        ${WAVES_GLSL}
        varying vec3 vLocal; // relative to the mesh origin
        varying vec3 vNormal;
        varying float vPinch;
        void main() {
          float cell = length(position.xz) * ${((2 * Math.PI) / SECTORS).toFixed(5)};
          vec3 offset = waveOffset(position.xz, cell, vNormal, vPinch);
          vLocal = position + offset;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(vLocal, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${COMMON_GLSL}
        uniform sampler2D uDetail, uFoamMap;
        uniform vec2 uDetailOffset, uFoamCentre;
        uniform vec3 uCamera;
        uniform float uTime, uFoamSize, uWaveHeight;
        varying vec3 vLocal;
        varying vec3 vNormal;
        varying float vPinch;
        void main() {
          vec3 toEye = uCamera - vLocal;
          float dist = length(toEye);
          vec3 V = toEye / dist;
          vec2 p = vLocal.xz + uDetailOffset;

          vec2 drift = vec2(0.8, -0.5) * uTime;
          vec3 d1 = texture2D(uDetail, (p + drift) / 30.0).rgb;
          vec3 d2 = texture2D(uDetail, (p.yx - drift * 1.3) / 7.0).rgb;
          vec2 slope = (d1.rg - 0.5) * 0.30 + (d2.gr - 0.5) * 0.22 * exp(-dist / 250.0);
          slope *= mix(0.2, 1.0, exp(-dist / 900.0));
          vec3 N = normalize(vec3(vNormal.x + slope.x, max(vNormal.y, 0.2), vNormal.z + slope.y));

          // Seen at a low angle, waves hide their far sides: reflect less than a flat mirror.
          float cosine = max(dot(N, V), 0.0);
          float fresnel = 0.02 + 0.98 * pow(1.0 - cosine, 5.0);
          fresnel *= mix(0.95, 0.62, smoothstep(50.0, 3000.0, dist));
          vec3 R = reflect(-V, N);
          R.y = abs(R.y);
          vec3 reflection = skyColor(normalize(R));

          float crest = clamp(vLocal.y / (uWaveHeight + 0.5), -1.0, 1.0) * 0.5 + 0.5;
          float through = pow(max(dot(V, -SUN_DIR) * 0.5 + 0.5, 0.0), 2.0);
          vec3 water = mix(vec3(0.004, 0.030, 0.055), vec3(0.010, 0.105, 0.120), crest * crest * 0.7);
          water += vec3(0.01, 0.10, 0.09) * through * crest * max(1.0 - N.y, 0.0) * 4.0;

          vec3 color = mix(water, reflection, clamp(fresnel, 0.0, 1.0));
          float glint = pow(max(dot(R, SUN_DIR), 0.0), mix(420.0, 90.0, smoothstep(100.0, 3000.0, dist)));
          color += SUN_COLOR * glint * mix(5.0, 1.2, smoothstep(100.0, 3000.0, dist));

          // Foam: breaking crests plus wakes and splashes drawn into the foam map.
          float lace = texture2D(uDetail, (p + drift * 0.3) / 49.0).b * 0.6 + d2.b * 0.4;
          float breaking = smoothstep(0.38, 0.75, vPinch) * smoothstep(0.55, 0.85, lace + 0.1);
          vec2 uv = (vLocal.xz - uFoamCentre) / uFoamSize + 0.5;
          vec2 edge = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - uv);
          float churn = texture2D(uFoamMap, uv).r * edge.x * edge.y;
          float foam = max(breaking * 0.7, smoothstep(0.95 - churn, 1.25 - churn * 0.6, lace + 0.25) * step(0.01, churn));
          float light = 0.55 + 0.45 * max(dot(N, SUN_DIR), 0.0);
          color = mix(color, vec3(0.80, 0.87, 0.90) * light * (1.0 - 0.45 * uGloom), clamp(foam, 0.0, 0.92));

          color = mix(color, skyColor(vec3(-V.x, 0.0, -V.z)), fogAmount(dist));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(buildDisc(), material);
    this.detail = this.uniforms.uDetail.value;
    this.mesh.frustumCulled = false;
  }

  update(waves: WaveField, time: number, camera: Vector3, foamCentre: Vector2): void {
    const u = this.uniforms;
    this.mesh.position.set(camera.x, 0, camera.z);
    let energy = 0;
    waves.components.forEach((c, i) => {
      const a = c.amplitude * waves.gain;
      energy += a * a;
      u.uWaves.value[i]!.set(c.dirX * c.k, c.dirZ * c.k, a, a * waves.chop);
      const phase = c.k * (c.dirX * camera.x + c.dirZ * camera.z) - c.omega * time + c.phase;
      u.uPhases.value[i] = phase % (2 * Math.PI);
    });
    u.uWaveHeight.value = Math.sqrt(2 * energy);
    u.uTime.value = time;
    u.uCamera.value.set(0, camera.y, 0);
    u.uDetailOffset.value.set(camera.x % DETAIL_SPAN, camera.z % DETAIL_SPAN);
    u.uFoamCentre.value.set(foamCentre.x - camera.x, foamCentre.y - camera.z);
  }
}
