import {
  BufferAttribute, BufferGeometry, Color, LineSegments, ShaderMaterial, type DirectionalLight, type HemisphereLight, type Scene, type WebGLRenderer,
} from 'three';
import { clamp } from '../sim/math';
import type { WeatherKind } from '../sim/weather';
import { daylight } from './daylight';
import { AIR, CLOUD_LOOP, FOG_DENSITY } from './glsl';

interface Look { haze: Color; fog: number; gloom: number; cover: number; rain: number }
const LOOKS: Record<WeatherKind, Look> = {
  fine: { haze: new Color(0.52, 0.66, 0.78), fog: FOG_DENSITY, gloom: 0, cover: 0.36, rain: 0 },
  cloudy: { haze: new Color(0.46, 0.54, 0.61), fog: 0.00016, gloom: 0.5, cover: 0.68, rain: 0 },
  rain: { haze: new Color(0.25, 0.29, 0.33), fog: 0.00034, gloom: 0.95, cover: 0.85, rain: 0.7 },
  fog: { haze: new Color(0.55, 0.59, 0.62), fog: 0.0011, gloom: 0.9, cover: 0.6, rain: 0 },
  storm: { haze: new Color(0.12, 0.145, 0.17), fog: 0.00036, gloom: 1, cover: 0.9, rain: 1 },
};
/** Seconds for one kind of weather to give way to the next. */
const FADE = 12;
const DROPS = 1400;
const BOX = 60;
const SUN = 3.1;
const SKYLIGHT = 2.5;
/** Cloud drift in metres per second of game time. */
export const WIND = { x: 5, z: 2 };

/** Sun, moon, sky, haze, clouds and rain, to suit the hour and the weather. */
export class WeatherView {
  readonly rain: LineSegments<BufferGeometry, ShaderMaterial>;
  private readonly now = { haze: LOOKS.fine.haze.clone(), fog: FOG_DENSITY, gloom: 0, cover: 0.36, rain: 0 };
  /** Set to false to show the next weather at once. */
  started = false;

  constructor(scene: Scene, private readonly renderer: WebGLRenderer, private readonly sun: DirectionalLight, private readonly sky: HemisphereLight) {
    const start = new Float32Array(DROPS * 6);
    const end = new Float32Array(DROPS * 2);
    for (let i = 0; i < DROPS; i++) {
      const p = [Math.random() * BOX, Math.random() * BOX, Math.random() * BOX];
      start.set([...p, ...p], i * 6);
      end[i * 2 + 1] = 1;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(start, 3));
    geometry.setAttribute('end', new BufferAttribute(end, 1));
    this.rain = new LineSegments(geometry, new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uFall: { value: 0 }, uAmount: { value: 0 }, uHaze: AIR.uHaze, uLevel: AIR.uLevel },
      // A box of drops that goes wherever the camera goes, each wrapping round inside it.
      vertexShader: /* glsl */ `
        uniform float uFall;
        attribute float end;
        void main() {
          vec3 p = position + vec3(0.18, -1.0, 0.1) * uFall - cameraPosition;
          p = mod(p, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
          p += vec3(-0.18, 1.0, -0.1) * end * 1.1;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + cameraPosition, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAmount, uLevel;
        uniform vec3 uHaze;
        void main() { gl_FragColor = vec4(uHaze * 1.5 + 0.08 * uLevel, 0.3 * uAmount); }`,
    }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 4;
    scene.add(this.rain);
  }

  /** `phase` is the time of day and `time` the game's clock. */
  update(kind: WeatherKind, dt: number, phase: number, time: number): void {
    const look = LOOKS[kind];
    const { now } = this;
    const first = !this.started;
    const f = this.started ? 1 - Math.exp(-dt / (FADE / 3)) : 1;
    this.started = true;
    now.haze.lerp(look.haze, f);
    for (const k of ['fog', 'gloom', 'cover', 'rain'] as const) now[k] += (look[k] - now[k]) * f;

    const day = daylight(phase);
    const { gloom } = now;
    AIR.uHaze.value.copy(day.horizon).lerp(now.haze.clone().multiplyScalar(day.level), gloom);
    AIR.uSkyMid.value.copy(day.middle);
    AIR.uSkyTop.value.copy(day.top);
    AIR.uSunDir.value.copy(day.sun);
    AIR.uMoonDir.value.copy(day.moon);
    AIR.uLightDir.value.copy(day.light);
    AIR.uLightColor.value.copy(day.colour).multiplyScalar(day.strength);
    AIR.uGlow.value.setRGB(0.95, 0.36, 0.10).multiplyScalar(day.glow * 0.8);
    AIR.uLevel.value = day.level;
    AIR.uNight.value = Math.max(day.night, 0.45 * Math.max(0, gloom - 0.94) / 0.06);
    AIR.uFogDensity.value = now.fog;
    AIR.uGloom.value = gloom;
    AIR.uCover.value = now.cover;
    // Soaked within half a minute, dry after some three.
    const wet = Math.min(1, now.rain * 1.4);
    AIR.uWet.value = first ? wet : AIR.uWet.value + clamp(wet - AIR.uWet.value, -dt / 180, dt / 30);
    AIR.uCloudShift.value.set(-WIND.x * (time % CLOUD_LOOP), -WIND.z * (time % CLOUD_LOOP));

    this.sun.color.copy(day.colour);
    this.sun.intensity = SUN * day.strength * (1 - 0.88 * gloom);
    this.sky.color.copy(AIR.uSkyMid.value).lerp(AIR.uHaze.value, 0.62).lerp(new Color(0.49, 0.66, 0.86).multiplyScalar(day.level), 0.6);
    this.sky.groundColor.setRGB(0.024, 0.058, 0.084).multiplyScalar(0.2 + 0.8 * day.level);
    this.sky.intensity = SKYLIGHT * (1 - 0.3 * gloom * (1.3 - now.haze.g));
    this.renderer.toneMappingExposure = day.exposure;
    this.rain.visible = now.rain > 0.02;
    const u = this.rain.material.uniforms;
    u.uFall!.value = (u.uFall!.value + dt * 38) % (BOX * 50); // whole boxes, so the wrap does not show
    u.uAmount!.value = now.rain;
  }
}
