import {
  BufferAttribute, BufferGeometry, Matrix4, Mesh, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, type DataTexture, type Texture,
} from 'three';
import { Rng } from '../sim/math';
import { WAVE_COUNT, type WaveField } from '../sim/waves';
import { AIR, COMMON_GLSL, SHADOW_GLSL, WAVES_GLSL } from './glsl';
import { tile, valueNoise } from './noise';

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
  const octaves = [8, 16, 32, 64].map((n) => valueNoise(rng, n));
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
  return tile(size, data);
}

/** Detail texture repeats every this many metres; the origin offset wraps to match. */
const DETAIL_SPAN = 1470; // common multiple of the tile sizes used in the shader (30, 7, 49)

export class Ocean {
  readonly mesh: Mesh;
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
    uOrigin: { value: new Vector3() },
    uMirror: { value: null as Texture | null },
    uMirrorMatrix: { value: new Matrix4() },
    uMirrorOn: { value: 0 },
    uRight: { value: new Vector2(1, 0) },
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
        ${SHADOW_GLSL}
        uniform sampler2D uMirror;
        uniform mat4 uMirrorMatrix;
        uniform float uMirrorOn;
        uniform vec2 uRight;
        uniform vec3 uOrigin;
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
          R = normalize(R);
          vec3 world = vLocal + uOrigin;
          float open = cloudShade(world) * mix(shipShade(world), 1.0, 0.8 * uGloom);
          vec3 reflection = skyColor(R);
          // Clouds, seen once in each wave face.
          float cloud = cloudCover(world.xz + R.xz / max(R.y, 0.12) * CLOUD_BASE) * smoothstep(0.02, 0.3, R.y) * (1.0 - uGloom);
          reflection = mix(reflection, uHaze * 0.9 + SUN_COLOR * 0.35, cloud * 0.6);
          // Ships and land, mirrored in a flat sea and then bent by the slope of the water.
          if (uMirrorOn > 0.5) {
            vec4 q = uMirrorMatrix * vec4(world.x, 0.0, world.z, 1.0);
            vec2 uv = q.xy / q.w;
            vec2 bend = vec2(dot(N.xz, uRight), dot(N.xz, vec2(uRight.y, -uRight.x)));
            uv += bend * vec2(0.10, 0.20);
            float blur = 0.004 + 0.022 * min(uWaveHeight, 1.5);
            vec4 seen = texture2D(uMirror, uv) * 0.4 + texture2D(uMirror, uv + vec2(0.0, blur)) * 0.3 + texture2D(uMirror, uv - vec2(0.0, blur)) * 0.3;
            reflection = mix(reflection, reflection * (1.0 - seen.a) + seen.rgb, mix(1.0, 0.55, smoothstep(300.0, 4000.0, dist)));
          }

          float crest = clamp(vLocal.y / (uWaveHeight + 0.5), -1.0, 1.0) * 0.5 + 0.5;
          float through = pow(max(dot(V, -uLightDir) * 0.5 + 0.5, 0.0), 2.0);
          vec3 water = mix(vec3(0.004, 0.030, 0.055), vec3(0.010, 0.105, 0.120), crest * crest * 0.7);
          water += vec3(0.01, 0.10, 0.09) * through * crest * max(1.0 - N.y, 0.0) * 4.0;
          water *= 0.45 + 0.55 * open;

          // Over shallow ground the sea bed shows through.
          float shore = shoreAt(world.xz);
          float deep = max(shore * 0.12 + vLocal.y * 0.5, 0.0);
          vec3 bed = vec3(0.42, 0.36, 0.24) * (0.8 + 0.4 * texture2D(uCloudMap, world.xz / 90.0).g) * (0.4 + 0.6 * open);
          water = mix(water, bed, exp(-deep * vec3(0.95, 0.34, 0.30)) * 0.85);
          water *= uLevel;

          vec3 color = mix(water, reflection, clamp(fresnel, 0.0, 1.0));
          float glint = pow(max(dot(R, uLightDir), 0.0), mix(420.0, 90.0, smoothstep(100.0, 3000.0, dist)));
          color += SUN_COLOR * open * glint * mix(5.0, 1.2, smoothstep(100.0, 3000.0, dist));

          // Foam: breaking crests, wakes and splashes drawn into the foam map, and surf on the beaches.
          float lace = texture2D(uDetail, (p + drift * 0.3) / 49.0).b * 0.6 + d2.b * 0.4;
          float breaking = smoothstep(0.38, 0.75, vPinch) * smoothstep(0.55, 0.85, lace + 0.1);
          vec2 uv = (vLocal.xz - uFoamCentre) / uFoamSize + 0.5;
          vec2 edge = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - uv);
          vec2 marks = texture2D(uFoamMap, uv).rg * edge.x * edge.y;
          float churn = marks.r;
          // Oil: dark, calm, and with a rainbow where it is thin.
          float film = smoothstep(0.10, 0.5, marks.g * (0.45 + 1.1 * texture2D(uCloudMap, world.xz / 130.0).r));
          vec3 rainbow = 0.5 + 0.5 * cos(6.2832 * (film * 1.6 + d2.b * 0.5 + vec3(0.0, 0.33, 0.67)));
          color = mix(color, color * 0.35 + reflection * 0.22 * (0.35 + rainbow * (1.0 - 0.7 * film)), film * 0.85);
          if (shore < 90.0) {
            // Rows of breakers that roll in and run up the sand.
            float wander = texture2D(uCloudMap, world.xz / 700.0).r * 9.0;
            float roll = fract(shore / 26.0 + uTime * 0.11 + wander);
            float row = smoothstep(0.0, 0.10, roll) * (1.0 - smoothstep(0.12, 0.6, roll));
            float surf = row * smoothstep(75.0, 20.0, shore) * (0.45 + 0.55 * min(uWaveHeight, 1.0)) + smoothstep(9.0, 0.0, shore);
            churn = max(churn, surf * smoothstep(1.02, 0.96, abs(N.y)) * 0.25 + surf * 0.75);
          }
          float foam = max(breaking * 0.7, smoothstep(0.95 - churn, 1.25 - churn * 0.6, lace + 0.25) * step(0.01, churn));
          float light = 0.5 + 0.5 * max(dot(N, uLightDir), 0.0) * open;
          color = mix(color, vec3(0.80, 0.87, 0.90) * light * (1.0 - 0.45 * uGloom) * uLevel, clamp(foam, 0.0, 0.92));
          color += lampLight(world, N) * mix(vec3(0.02, 0.05, 0.06), vec3(0.8), clamp(foam, 0.0, 0.92));

          color = mix(color, skyColor(vec3(-V.x, 0.0, -V.z)), fogAmount(dist));
          gl_FragColor = vec4(color, 1.0);
        }`,
    });
    this.mesh = new Mesh(buildDisc(), material);
    this.mesh.frustumCulled = false;
  }

  /** What the water mirrors, or null for the sky alone. */
  reflect(picture: Texture | null, matrix: Matrix4, right: Vector3): void {
    const u = this.uniforms;
    u.uMirrorOn.value = picture ? 1 : 0;
    u.uMirror.value = picture;
    u.uMirrorMatrix.value.copy(matrix);
    u.uRight.value.set(right.x, right.z).normalize();
  }

  update(waves: WaveField, time: number, camera: Vector3, foamCentre: Vector2): void {
    const u = this.uniforms;
    u.uOrigin.value.set(camera.x, 0, camera.z);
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
