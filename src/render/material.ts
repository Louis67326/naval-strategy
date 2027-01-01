import { Color, DoubleSide, MeshStandardMaterial, ShaderChunk, Vector2, Vector4, type Material } from 'three';
import { AIR, COMMON_GLSL } from './glsl';
import { groundTexture } from './noise';

interface Extra {
  key: string;
  uniforms?: Record<string, { value: unknown }>;
  vertexPars?: string;
  /** Changes `objectNormal`. */
  bend?: string;
  /** Bends the shape: changes `transformed`, in the space of the model. */
  shape?: string;
  /** Runs once the world position `vAir` is known. */
  vertex?: string;
  fragmentPars?: string;
  /** Changes diffuseColor. */
  colour?: string;
  /** Changes roughnessFactor and metalnessFactor. */
  surface?: string;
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
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${extra.bend ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${extra.shape ?? ''}`)
      .replace('#include <common>', `#include <common>\nuniform float uClock;\nvarying vec3 vAir;\n${extra.vertexPars ?? ''}`)
      .replace('#include <fog_vertex>', /* glsl */ `
        vec4 airPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          airPosition = instanceMatrix * airPosition;
        #endif
        vAir = (modelMatrix * airPosition).xyz;
        ${extra.vertex ?? ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uClock;\nvarying vec3 vAir;\n${COMMON_GLSL}\n${extra.fragmentPars ?? ''}`)
      .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replace(SUNLIT, `${SUNLIT}\ndirectLight.color *= cloudShade(vAir);`))
      .replace('#include <color_fragment>', `#include <color_fragment>\n${extra.colour ?? ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${extra.surface ?? ''}`)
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

/** What the parts of a model are made of: the `kind` of their vertices. */
export const PAINT = 0;
export const WINDOWS = 1;
export const LAMP = 2;
export const GLAZED = 3;
/** Painted plates with weld seams, rust and a wet band at the waterline. */
export const HULL = 4;
export const DECK = 5;
export const METAL = 6;
/** Corrugated steel. */
export const CONTAINER = 7;
/** Rubber, rope and plastic. */
export const SOFT = 8;
/** Plates and paint in the colour the owner has chosen. */
export const SIDE = 9;
export const LIVERY = 10;
/** Roof tiles in rows. */
export const TILES = 11;
/** Roads, yards and piers. */
export const PAVED = 12;
/** Loose rock, coal and sand. */
export const RUBBLE = 13;
/** Courses of brick or stone. */
export const MASONRY = 14;

/** Marks that one ship can show. */
export const MAX_SCARS = 14;
export const MAX_SECTIONS = 14;
export interface Wear {
  /** x, y, z and size in the space of the model. Negative size: patched, with only the soot left. */
  uScars: { value: Vector4[] };
  uScarCount: { value: number };
  /** Soot over each compartment from the stern forward, and where they are. */
  uSoot: { value: Float32Array };
  uSections: { value: Vector2 };
  /** 0 is fresh from the yard, 1 is years at sea. */
  uAge: { value: number };
  /** The owner's colour, in the parts made of SIDE and LIVERY. */
  uPaint: { value: Color };
}
export const newWear = (age = 0.35): Wear => ({
  uScars: { value: Array.from({ length: MAX_SCARS }, () => new Vector4()) }, uScarCount: { value: 0 },
  uSoot: { value: new Float32Array(MAX_SECTIONS) }, uSections: { value: new Vector2(0, 1) }, uAge: { value: age }, uPaint: { value: new Color(0x7d8890) },
});

/** Ships and buildings. Each part reflects sun and sky according to what it is made of. */
export const modelMaterial = (wear: Wear = newWear()): MeshStandardMaterial => outdoors(
  // Both sides cast shadows; with only the far side, light leaks in where a wall meets the deck.
  new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, shadowSide: DoubleSide }), {
    key: 'model',
    uniforms: { ...wear, uGround: { value: groundTexture() } },
    vertexPars: 'attribute float kind;\nvarying float vKind;\nvarying vec3 vSpot, vFace, vAxisX, vAxisY;',
    vertex: 'vKind = kind; vSpot = position; vFace = normal; vAxisX = normalMatrix[0]; vAxisY = normalMatrix[1];',
    fragmentPars: /* glsl */ `
      varying float vKind;
      varying vec3 vSpot, vFace, vAxisX, vAxisY;
      uniform sampler2D uGround;
      uniform vec4 uScars[${MAX_SCARS}];
      uniform int uScarCount;
      uniform float uSoot[${MAX_SECTIONS}];
      uniform vec2 uSections;
      uniform float uAge;
      uniform vec3 uPaint;
      float litPane = 0.0, partRough = 0.55, partMetal = 0.0;
      vec2 partSlope = vec2(0.0);
      bool isKind(float k) { return abs(vKind - k) < 0.5; }
      /** Thin line every whole number, fading out before it would flicker. */
      float seam(float v, float width) {
        float w = fwidth(v);
        return (1.0 - smoothstep(width, width + w * 1.5, abs(fract(v + 0.5) - 0.5))) * (1.0 - smoothstep(0.08, 0.3, w));
      }`,
    colour: /* glsl */ `
      vec3 faceOut = abs(normalize(vFace));
      bool lying = faceOut.y > 0.72;
      bool across = !lying && faceOut.x > faceOut.z;
      vec2 flatAt = lying ? vSpot.xz : across ? vSpot.zy : vSpot.xy;
      float close = 1.0 - smoothstep(0.02, 0.25, max(fwidth(flatAt.x), fwidth(flatAt.y)));
      vec4 fine = texture2D(uGround, flatAt / 3.1);
      vec4 broad = texture2D(uGround, flatAt / 19.0 + 0.37);
      float rust = 0.0;
      if (isKind(9.0) || isKind(10.0)) diffuseColor.rgb = uPaint;
      if (isKind(1.0)) {
        if (!lying) {
          vec2 wall = flatAt / vec2(3.4, 3.1);
          vec2 size = fwidth(wall);
          vec2 f = abs(fract(wall) - 0.5);
          float pane = (1.0 - smoothstep(0.24, 0.28, f.x)) * (1.0 - smoothstep(0.2, 0.24, f.y));
          float far = smoothstep(0.25, 0.7, max(size.x, size.y)); // too small to draw: use the average
          pane = mix(pane, 0.22, far);
          litPane = pane * mix(step(0.55, hash12(floor(wall) + floor(vSpot.xz / 40.0))), 0.45, far);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.05, 0.065), pane * 0.9);
          partRough = mix(0.6, 0.12, pane);
        }
      } else if (isKind(3.0)) {
        float bar = across || lying ? seam(vSpot.z / 1.5, 0.035) : seam(vSpot.x / 1.5, 0.035);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.35), bar);
        partRough = mix(0.08, 0.5, bar);
        litPane = (0.25 + 0.75 * step(0.5, hash12(floor(vSpot.xz / 3.0) + 7.0))) * (1.0 - bar);
      } else if (isKind(4.0) || isKind(9.0)) {
        float lines = max(seam(flatAt.x / 9.0, 0.0035), seam((flatAt.y + 0.15) / 2.4, 0.012));
        diffuseColor.rgb *= 1.0 - 0.22 * lines;
        partSlope = (broad.rg - 0.5) * 0.05 * close;
        // Rust runs down from the deck edge and sits along the waterline.
        float runs = texture2D(uGround, vec2(flatAt.x / 5.5, flatAt.y / 60.0)).a * texture2D(uGround, vec2(flatAt.x / 31.0, 0.3)).b;
        rust = smoothstep(0.30, 0.52, runs * (0.75 + 0.5 * uAge)) * uAge + 0.5 * lines * uAge * step(0.55, broad.b);
        float sea = vAir.y - 0.9 * broad.b;
        rust += uAge * 0.5 * smoothstep(1.7, 0.2, sea) * smoothstep(0.42, 0.6, fine.b);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.74, 0.66), smoothstep(1.2, 0.0, sea) * 0.6);
        partRough = mix(0.5, 0.3, smoothstep(1.5, 0.5, sea));
      } else if (isKind(5.0)) {
        float lines = max(seam(vSpot.x / 9.0, 0.003), seam(vSpot.z / 2.6, 0.009));
        diffuseColor.rgb *= (0.82 + 0.36 * broad.b) * (1.0 - 0.25 * lines);
        partSlope = (fine.rg - 0.5) * 0.22 * close;
        rust = uAge * smoothstep(0.56, 0.72, broad.b * 0.7 + fine.b * 0.4) * 0.7;
        partRough = 0.82;
      } else if (isKind(6.0)) {
        partRough = 0.34;
        partMetal = 0.55;
      } else if (isKind(7.0)) {
        float ribs = across ? vSpot.z / 0.61 : vSpot.x / 0.28;
        float w = fwidth(ribs);
        partSlope.x = lying ? 0.0 : sin(ribs * 6.2832) * 0.55 * (1.0 - smoothstep(0.1, 0.5, w));
        diffuseColor.rgb *= 0.86 + 0.24 * broad.b;
        rust = smoothstep(0.66, 0.8, fine.b * 0.5 + broad.b * 0.6) * uAge;
        partRough = 0.5;
      } else if (isKind(8.0)) {
        partRough = 0.7;
      } else if (isKind(11.0)) {
        bool down = abs(vFace.x) > abs(vFace.z);
        vec2 t = down ? vec2(vSpot.z, vSpot.x) : vSpot.xz;
        float course = seam(t.y / 0.42, 0.10);
        diffuseColor.rgb *= (0.80 + 0.4 * broad.b) * (1.0 - 0.35 * course) * (0.9 + 0.2 * hash12(floor(t / vec2(0.7, 0.42))) * close);
        partRough = 0.85;
      } else if (isKind(12.0)) {
        diffuseColor.rgb *= (0.78 + 0.34 * broad.b) * (0.9 + 0.2 * mix(0.5, fine.a, close));
        diffuseColor.rgb *= 1.0 - 0.25 * max(seam(vSpot.x / 12.0, 0.006), seam(vSpot.z / 12.0, 0.006));
        partSlope = (fine.rg - 0.5) * 0.25 * close;
        partRough = 0.92;
      } else if (isKind(13.0)) {
        diffuseColor.rgb *= 0.55 + 0.9 * fine.a;
        partSlope = (fine.rg - 0.5) * 1.6 * close + (broad.rg - 0.5) * 0.6;
        partRough = 0.97;
      } else if (isKind(14.0)) {
        float courses = max(seam(flatAt.y / 0.3, 0.05), seam(flatAt.x / 0.62 + 0.5 * mod(floor(flatAt.y / 0.3), 2.0), 0.03));
        diffuseColor.rgb *= (0.8 + 0.4 * broad.b) * (1.0 - 0.2 * courses);
        partRough = 0.9;
      } else if (vKind < 0.5 || isKind(10.0)) {
        partSlope = (broad.rg - 0.5) * 0.03 * close;
        rust = uAge * 0.6 * smoothstep(0.68, 0.84, fine.b * 0.45 + broad.b * 0.65);
        diffuseColor.rgb *= 0.95 + 0.1 * broad.b;
      }
      rust = clamp(rust, 0.0, 1.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.17, 0.065, 0.025), vec3(0.30, 0.13, 0.05), fine.b), rust * 0.85);
      partRough = mix(partRough, 0.95, rust);

      // Soot where fire has raged, then the holes themselves.
      float soot = 0.0;
      float place = (vSpot.x - uSections.x) / uSections.y;
      if (place > -0.5 && place < ${MAX_SECTIONS.toFixed(1)}) {
        int near = int(clamp(floor(place), 0.0, ${(MAX_SECTIONS - 1).toFixed(1)}));
        int next = min(near + 1, ${MAX_SECTIONS - 1});
        float heat = mix(uSoot[near], uSoot[next], smoothstep(0.5, 1.0, fract(place)));
        soot = clamp(heat * 1.6 - 1.1 * broad.b + 0.25 * heat, 0.0, 1.0) * smoothstep(0.5, 3.5, vSpot.y);
      }
      float hole = 0.0;
      for (int i = 0; i < ${MAX_SCARS}; i++) {
        if (i >= uScarCount) break;
        vec3 off = vSpot - uScars[i].xyz;
        float r = abs(uScars[i].w);
        float d = length(off) / r + (fine.b - 0.5) * 0.7;
        soot = max(soot, smoothstep(4.2, 1.0, d + (broad.b - 0.5) * 2.0));
        if (uScars[i].w > 0.0) {
          hole = max(hole, smoothstep(1.06, 0.98, d));
          float rim = smoothstep(1.35, 1.2, d) * smoothstep(1.0, 1.08, d);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.40, 0.38), rim);
          partMetal = max(partMetal, rim * 0.8);
          partSlope += rim * vec2(fine.r - 0.5, fine.g - 0.5) * 2.0;
        }
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.014, 0.013, 0.012), max(soot * 0.9, hole));
      partRough = mix(partRough, 0.97, max(soot, hole));
      partMetal *= 1.0 - max(soot * 0.8, hole);
      litPane *= 1.0 - soot;

      // Rain darkens and polishes whatever it falls on.
      float wet = uWet * (lying ? 1.0 : 0.55) * (1.0 - hole);
      diffuseColor.rgb *= 1.0 - 0.35 * wet * step(partMetal, 0.5);
      partRough = mix(partRough, lying ? 0.10 + 0.35 * smoothstep(0.35, 0.65, broad.b) : 0.25, wet * 0.85);
      partSlope *= 1.0 - 0.6 * wet;`,
    surface: 'roughnessFactor = partRough; metalnessFactor = partMetal;',
    normal: /* glsl */ `
      vec3 axisX = normalize(vAxisX), axisY = normalize(vAxisY), axisZ = cross(axisX, axisY);
      normal = normalize(normal - (across ? axisZ : axisX) * partSlope.x - (lying ? axisZ : axisY) * partSlope.y);`,
    light: /* glsl */ `
      // The sky and the sea, mirrored in paint, glass and steel.
      vec3 toEye = normalize(cameraPosition - vAir);
      vec3 mirrored = reflect(-toEye, worldNormal);
      vec3 around = mirrored.y > 0.0 ? skyColor(mirrored) : mix(uHaze * 0.6, vec3(0.02, 0.045, 0.06) * uLevel, smoothstep(0.0, 0.2, -mirrored.y));
      vec3 base = mix(vec3(0.04), diffuseColor.rgb, partMetal);
      float smoothness = 1.0 - partRough;
      vec3 share = base + (max(vec3(smoothness), base) - base) * pow(1.0 - clamp(dot(toEye, worldNormal), 0.0, 1.0), 5.0);
      totalEmissiveRadiance += around * share * mix(0.25, 1.0, smoothness) * (1.0 - 0.95 * max(soot, hole));
      totalEmissiveRadiance += vec3(1.0, 0.68, 0.34) * litPane * uNight * (isKind(3.0) ? 0.28 : 0.75);
      if (isKind(2.0)) totalEmissiveRadiance += diffuseColor.rgb * (0.1 + 11.0 * uNight);`,
  });
