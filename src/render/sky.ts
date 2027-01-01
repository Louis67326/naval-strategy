import { BackSide, Mesh, ShaderMaterial, SphereGeometry, type Texture } from 'three';
import { AIR, COMMON_GLSL } from './glsl';

/** Sky dome with sun and a thin layer of cloud. Drawn last, behind everything. */
export class Sky {
  readonly mesh: Mesh;
  private readonly uniforms: { uNoise: { value: Texture }; uTime: { value: number } };

  constructor(noise: Texture) {
    this.uniforms = { uNoise: { value: noise }, uTime: { value: 0 } };
    this.mesh = new Mesh(new SphereGeometry(1, 32, 16), new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { ...this.uniforms, ...AIR },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
          gl_Position.z = gl_Position.w * 0.999999;
        }`,
      fragmentShader: /* glsl */ `
        ${COMMON_GLSL}
        uniform sampler2D uNoise;
        uniform float uTime;
        varying vec3 vDir;
        void main() {
          vec3 dir = normalize(vDir);
          vec3 color = skyColor(dir);
          vec2 p = dir.xz / (max(dir.y, 0.0) + 0.12);
          float n = texture2D(uNoise, p * 0.045 + uTime * 0.0001).b * 0.65
                  + texture2D(uNoise, p * 0.13 - uTime * 0.0002).b * 0.35;
          float cloud = smoothstep(0.58, 0.85, n) * smoothstep(0.02, 0.25, dir.y) * 0.55;
          // Under cloud the same pattern becomes darker and lighter patches of a closed sky.
          color *= 1.0 - uGloom * 0.35 * (smoothstep(0.35, 0.8, n) - 0.4) * smoothstep(0.0, 0.3, dir.y);
          float s = max(dot(dir, SUN_DIR), 0.0);
          color = mix(color, vec3(0.82, 0.86, 0.90) + SUN_COLOR * pow(s, 6.0) * 0.3, cloud * (1.0 - uGloom));
          color += SUN_COLOR * smoothstep(0.99985, 0.99995, s) * 12.0;
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  update(time: number): void { this.uniforms.uTime.value = time; }
}
