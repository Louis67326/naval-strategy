import { Color, Vector3 } from 'three';
import { WAVE_COUNT } from '../sim/waves';

export const SUN_DIRECTION = new Vector3(-0.55, 0.42, -0.72).normalize();
/** Colour of distant haze, in linear space. Shared by sky, sea and ship fog. */
export const HAZE = new Color(0.52, 0.66, 0.78);
export const FOG_DENSITY = 0.00013;
/** Shared by every material that shows the weather, so one change reaches them all. */
export const AIR = { uHaze: { value: HAZE }, uFogDensity: { value: FOG_DENSITY }, uGloom: { value: 0 } };

const glslVec = (x: number, y: number, z: number): string =>
  `vec3(${x.toFixed(5)}, ${y.toFixed(5)}, ${z.toFixed(5)})`;

export const COMMON_GLSL = /* glsl */ `
const vec3 SUN_DIR = ${glslVec(SUN_DIRECTION.x, SUN_DIRECTION.y, SUN_DIRECTION.z)};
uniform vec3 uHaze;
uniform float uFogDensity;
uniform float uGloom; // 0 on a clear day, 1 under thick cloud
#define SUN_COLOR (vec3(1.0, 0.86, 0.66) * (1.0 - 0.95 * uGloom))

vec3 skyColor(vec3 dir) {
  float h = max(dir.y, 0.0);
  vec3 c = mix(uHaze, vec3(0.20, 0.40, 0.70), 1.0 - exp(-h * 5.0));
  c = mix(c, vec3(0.06, 0.17, 0.42), smoothstep(0.15, 0.9, h));
  c = mix(c, uHaze * (1.0 - 0.25 * h), uGloom);
  float s = max(dot(dir, SUN_DIR), 0.0);
  return c + SUN_COLOR * (0.28 * pow(s, 8.0) + 0.35 * pow(s, 60.0));
}
float fogAmount(float d) { float f = d * uFogDensity; return 1.0 - exp(-f * f); }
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
