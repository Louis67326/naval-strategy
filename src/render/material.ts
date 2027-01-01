import { MeshStandardMaterial, ShaderChunk, type Material } from 'three';
import { AIR, COMMON_GLSL } from './glsl';

interface Extra {
  key: string;
  uniforms?: Record<string, { value: unknown }>;
  vertexPars?: string;
  /** Runs once the world position `vAir` is known. */
  vertex?: string;
  fragmentPars?: string;
  /** Changes diffuseColor. */
  colour?: string;
  /** Changes `normal`, which is in view space. */
  normal?: string;
  /** Adds to totalEmissiveRadiance. */
  light?: string;
}

const SUNLIT = 'getDirectionalLightInfo( directionalLight, directLight );';

/** Gives a three.js material the game's haze, cloud shadows and lamp light, and whatever else it needs. */
export function outdoors<T extends Material>(material: T, extra: Extra = { key: 'plain' }): T {
  material.customProgramCacheKey = () => `outdoors ${extra.key}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, AIR, extra.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAir;\n${extra.vertexPars ?? ''}`)
      .replace('#include <fog_vertex>', /* glsl */ `
        vec4 airPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          airPosition = instanceMatrix * airPosition;
        #endif
        vAir = (modelMatrix * airPosition).xyz;
        ${extra.vertex ?? ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAir;\n${COMMON_GLSL}\n${extra.fragmentPars ?? ''}`)
      .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replace(SUNLIT, `${SUNLIT}\ndirectLight.color *= cloudShade(vAir);`))
      .replace('#include <color_fragment>', `#include <color_fragment>\n${extra.colour ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${extra.normal ?? ''}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
        totalEmissiveRadiance += diffuseColor.rgb * lampLight(vAir, worldNormal);
        ${extra.light ?? ''}`)
      .replace('#include <fog_fragment>', /* glsl */ `
        vec3 airWay = vAir - cameraPosition;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, skyColor(normalize(vec3(airWay.x, 0.0, airWay.z))), fogAmount(length(airWay)));`);
  };
  return material;
}

/** What `glow` on a model's vertices means. */
export const PLAIN = 0;
export const WINDOWS = 1;
export const LAMP = 2;
export const GLAZED = 3;

/** Ships and buildings: painted parts, walls with windows, and lamps that are lit at night. */
export const modelMaterial = (): MeshStandardMaterial => outdoors(
  new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.1 }), {
    key: 'model',
    vertexPars: 'attribute float glow;\nvarying float vGlow;\nvarying vec3 vSpot;\nvarying vec3 vFace;',
    vertex: 'vGlow = glow; vSpot = position; vFace = normal;',
    fragmentPars: 'varying float vGlow;\nvarying vec3 vSpot;\nvarying vec3 vFace;\nfloat litPane = 0.0;',
    colour: /* glsl */ `
      if (vGlow > 0.5 && vGlow < 1.5 && abs(vFace.y) < 0.4) {
        vec2 wall = vec2(abs(vFace.x) > abs(vFace.z) ? vSpot.z : vSpot.x, vSpot.y) / vec2(3.4, 3.1);
        vec2 size = fwidth(wall);
        vec2 f = abs(fract(wall) - 0.5);
        float pane = (1.0 - smoothstep(0.24, 0.28, f.x)) * (1.0 - smoothstep(0.2, 0.24, f.y));
        float far = smoothstep(0.25, 0.7, max(size.x, size.y)); // too small to draw: use the average
        pane = mix(pane, 0.22, far);
        litPane = pane * mix(step(0.55, hash12(floor(wall) + floor(vSpot.xz / 40.0))), 0.45, far);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.08, 0.10), pane * 0.8);
      } else if (vGlow > 2.5) {
        litPane = 0.25 + 0.75 * step(0.5, hash12(floor(vSpot.xz / 3.0) + 7.0));
      }`,
    light: /* glsl */ `
      totalEmissiveRadiance += vec3(1.0, 0.68, 0.34) * litPane * uNight * (vGlow > 2.5 ? 0.28 : 0.75);
      if (vGlow > 1.5 && vGlow < 2.5) totalEmissiveRadiance += diffuseColor.rgb * (0.1 + 11.0 * uNight);`,
  });
