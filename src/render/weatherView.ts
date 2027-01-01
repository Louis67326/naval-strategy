import {
  BufferAttribute, BufferGeometry, Color, LineSegments, ShaderMaterial, type DirectionalLight, type FogExp2, type HemisphereLight,
  type Scene,
} from 'three';
import type { WeatherKind } from '../sim/weather';
import { AIR, FOG_DENSITY } from './glsl';

interface Look { haze: Color; fog: number; gloom: number; rain: number }
const LOOKS: Record<WeatherKind, Look> = {
  fine: { haze: new Color(0.52, 0.66, 0.78), fog: FOG_DENSITY, gloom: 0, rain: 0 },
  cloudy: { haze: new Color(0.46, 0.54, 0.61), fog: 0.00016, gloom: 0.65, rain: 0 },
  rain: { haze: new Color(0.25, 0.29, 0.33), fog: 0.00034, gloom: 0.97, rain: 0.7 },
  fog: { haze: new Color(0.55, 0.59, 0.62), fog: 0.0011, gloom: 1, rain: 0 },
  storm: { haze: new Color(0.12, 0.145, 0.17), fog: 0.00036, gloom: 1, rain: 1 },
};
/** Seconds for one kind of weather to give way to the next. */
const FADE = 12;
const DROPS = 1400;
const BOX = 60;
const SUN = 3.1;
const SKYLIGHT = 2.5;

/** Haze, light and rain to suit the weather. */
export class WeatherView {
  private readonly rain: LineSegments<BufferGeometry, ShaderMaterial>;
  private rainfall = 0;
  private started = false;

  constructor(private readonly scene: Scene, private readonly sun: DirectionalLight, private readonly sky: HemisphereLight) {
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
      uniforms: { uFall: { value: 0 }, uAmount: { value: 0 }, uHaze: AIR.uHaze },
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
        uniform float uAmount;
        uniform vec3 uHaze;
        void main() {
          gl_FragColor = vec4(uHaze * 1.5 + 0.08, 0.3 * uAmount);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 4;
    scene.add(this.rain);
  }

  update(kind: WeatherKind, dt: number): void {
    const look = LOOKS[kind];
    const f = this.started ? 1 - Math.exp(-dt / (FADE / 3)) : 1;
    this.started = true;
    const ease = (from: number, to: number): number => from + (to - from) * f;
    AIR.uHaze.value.lerp(look.haze, f);
    AIR.uFogDensity.value = ease(AIR.uFogDensity.value, look.fog);
    const gloom = AIR.uGloom.value = ease(AIR.uGloom.value, look.gloom);
    const fog = this.scene.fog as FogExp2;
    fog.color.copy(AIR.uHaze.value);
    fog.density = AIR.uFogDensity.value;
    this.sun.intensity = SUN * (1 - 0.88 * gloom);
    this.sky.intensity = SKYLIGHT * (1 - 0.3 * gloom * (1.3 - AIR.uHaze.value.g));
    this.rainfall = ease(this.rainfall, look.rain);
    this.rain.visible = this.rainfall > 0.02;
    const u = this.rain.material.uniforms;
    u.uFall!.value = (u.uFall!.value + dt * 38) % (BOX * 50); // whole boxes, so the wrap does not show
    u.uAmount!.value = this.rainfall;
  }
}
