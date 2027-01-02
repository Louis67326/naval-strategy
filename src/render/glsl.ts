import { Color, Matrix4, Vector2, Vector3, Vector4, type Texture } from 'three';
import { WAVE_COUNT } from '../sim/waves';
import { daylight, MIDDAY } from './daylight';

export const FOG_DENSITY = 0.00013;
/** Lamps that light things near them. */
export const MAX_LAMPS = 8;
/** Side of the square of sea and land described by the shore map, in metres. */
export const SHORE_SPAN = 27000;
/** Seconds after which drifting clouds and ripples start again, so that numbers stay small. */
export const CLOUD_LOOP = 36000;

const noon = daylight(MIDDAY);
/** Shared by every material, so one change of light or weather reaches them all. Colours are linear. */
export const AIR = {
  /** Seconds since the game was opened, for flags and wings. */
  uClock: { value: 0 },
  uHaze: { value: noon.horizon },
  uSkyMid: { value: noon.middle },
  uSkyTop: { value: noon.top },
  uSunDir: { value: noon.sun },
  uMoonDir: { value: noon.moon },
  /** Towards the sun by day and the moon by night. */
  uLightDir: { value: noon.light },
  uLightColor: { value: noon.colour },
  uGlow: { value: new Color(0, 0, 0) },
  /** Brightness of things without light of their own, 1 on a clear day. */
  uLevel: { value: 1 },
  uNight: { value: 0 },
  uFogDensity: { value: FOG_DENSITY },
  uGloom: { value: 0 },
  /** How wet rain has made everything. */
  uWet: { value: 0 },
  uCover: { value: 0.36 },
  uCloudShift: { value: new Vector2() },
  uCloudMap: { value: null as Texture | null },
  /** Distance to the coast in metres, positive at sea. */
  uShore: { value: null as Texture | null },
  uLamps: { value: Array.from({ length: MAX_LAMPS }, () => new Vector4(0, -1e5, 0, 0)) },
  uLampColors: { value: Array.from({ length: MAX_LAMPS }, () => new Vector3()) },
  uLampHaze: { value: new Array<number>(MAX_LAMPS).fill(1) },
  uLampCount: { value: 0 },
  uShadowMap: { value: null as Texture | null },
  uShadowMatrix: { value: new Matrix4() },
  uShadowOn: { value: 0 },
};

export const COMMON_GLSL = /* glsl */ `
uniform vec3 uHaze, uSkyMid, uSkyTop, uSunDir, uMoonDir, uLightDir, uLightColor, uGlow;
uniform float uLevel, uNight, uFogDensity, uCover, uWet;
uniform float uGloom; // 0 on a clear day, 1 under thick cloud
uniform vec2 uCloudShift;
uniform sampler2D uCloudMap, uShore;
uniform vec4 uLamps[${MAX_LAMPS}];
uniform vec3 uLampColors[${MAX_LAMPS}];
uniform int uLampCount;
#define SUN_COLOR (uLightColor * (1.0 - 0.95 * uGloom))

vec3 skyColor(vec3 dir) {
  float h = max(dir.y, 0.0);
  vec3 c = mix(uHaze, uSkyMid, 1.0 - exp(-h * 5.0));
  c = mix(c, uSkyTop, smoothstep(0.15, 0.9, h));
  c = mix(c, uHaze * (1.0 - 0.25 * h), uGloom);
  float s = max(dot(dir, uSunDir), 0.0);
  // A low sun colours the whole horizon on its side.
  c += uGlow * (1.0 - uGloom) * exp(-h * 5.5) * (0.25 + 0.75 * s * s * s);
  float l = max(dot(dir, uLightDir), 0.0);
  return c + SUN_COLOR * (0.28 * pow(l, 8.0) + 0.35 * pow(l, 60.0));
}
float fogAmount(float d) { float f = d * uFogDensity; return 1.0 - exp(-f * f); }

const float CLOUD_BASE = 900.0;
/** Cloud thickness over a point of the map, 0 to 1. */
float cloudCover(vec2 p) {
  p += uCloudShift;
  float n = texture2D(uCloudMap, p / 9000.0).r * 0.72 + texture2D(uCloudMap, p / 2300.0).g * 0.28;
  return smoothstep(1.0 - uCover, 1.24 - uCover, n);
}
/** Share of sun or moon light that gets through the clouds to this point. */
float cloudShade(vec3 p) {
  vec2 up = uLightDir.xz / max(uLightDir.y, 0.12) * (CLOUD_BASE + 200.0 - p.y);
  return 1.0 - 0.72 * cloudCover(p.xz + up) * (1.0 - uGloom);
}
/** Lamps on quays and ships. */
vec3 lampLight(vec3 p, vec3 n) {
  vec3 sum = vec3(0.0);
  if (uNight > 0.01) {
    for (int i = 0; i < ${MAX_LAMPS}; i++) {
      if (i >= uLampCount) break;
      vec3 to = uLamps[i].xyz - p;
      float d2 = dot(to, to);
      float fall = uLamps[i].w / (d2 + 60.0) * smoothstep(1.0, 0.3, d2 / (uLamps[i].w * 260.0));
      sum += uLampColors[i] * fall * (0.25 + 0.75 * max(dot(n, to * inversesqrt(d2)), 0.0));
    }
  }
  return sum * uNight;
}
float shoreAt(vec2 p) { return texture2D(uShore, p / ${SHORE_SPAN.toFixed(1)} + 0.5).r; }
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

/** Shadow of the ship being watched, for materials that three.js does not light. */
export const SHADOW_GLSL = /* glsl */ `
uniform sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
float shipShade(vec3 world) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 q = uShadowMatrix * vec4(world, 1.0);
  vec3 s = q.xyz / q.w;
  if (any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) return 1.0;
  return texture(uShadowMap, vec3(s.xy, s.z - 0.002));
}
`;

/**
 * Same Gerstner sum as WaveField in the simulation. Phases are supplied relative to
 * uOrigin so that 32-bit floats stay exact however far the ships have sailed.
 */
export const WAVES_GLSL = /* glsl */ `
uniform vec4 uWaves[${WAVE_COUNT}]; // kx, kz, amplitude, horizontal displacement
uniform float uPhases[${WAVE_COUNT}];

// Waves shorter than a few mesh cells are faded out to prevent shimmering.
vec3 waveOffset(vec2 p, float cell, out vec3 normal, out float pinch) {
  vec3 offset = vec3(0.0);
  normal = vec3(0.0, 1.0, 0.0);
  pinch = 0.0;
  for (int i = 0; i < ${WAVE_COUNT}; i++) {
    vec4 w = uWaves[i];
    float k = length(w.xy);
    float keep = 1.0 - smoothstep(0.8, 2.0, k * cell);
    float theta = dot(w.xy, p) + uPhases[i];
    float s = sin(theta) * keep;
    float c = cos(theta) * keep;
    vec2 dir = w.xy / k;
    offset.xz -= dir * w.w * s;
    offset.y += w.z * c;
    normal.xz += w.xy * w.z * s;
    normal.y -= k * w.w * c;
    pinch += k * w.w * c;
  }
  return offset;
}
`;
