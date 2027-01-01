import {
  AdditiveBlending, CylinderGeometry, DoubleSide, Group, Mesh, ShaderMaterial, Vector3, type Color, type Scene,
} from 'three';
import { AIR, MAX_LAMPS } from './glsl';

export interface Lamp { at: Vector3; colour: Color; /** Reach: 100 lights the ground about 100 m round. */ power: number }

/** Beam of light in the dark, one metre long and pointing up until it is fitted. */
export function lightCone(): Mesh<CylinderGeometry, ShaderMaterial> {
  const cone = new Mesh(new CylinderGeometry(1, 0.06, 1, 24, 12, true).translate(0, 0.5, 0), new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uNight: AIR.uNight },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vSide, vEye;
      void main() {
        vAlong = position.y;
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vSide = normalize(normalMatrix * vec3(normal.x, 0.0, normal.z));
        vEye = normalize(-p.xyz);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying float vAlong;
      varying vec3 vSide, vEye;
      void main() {
        float core = pow(abs(dot(normalize(vSide), normalize(vEye))), 3.0);
        gl_FragColor = vec4(vec3(0.75, 0.85, 1.0) * core * uNight * 0.10 * pow(1.0 - vAlong, 1.5), 1.0);
      }`,
  }));
  cone.frustumCulled = false;
  return cone;
}

/** Passes the lamps nearest the viewer to every material, and draws the beam of a searchlight. */
export class Lamps {
  readonly beam: Group = new Group();
  private readonly cone: Mesh<CylinderGeometry, ShaderMaterial>;

  constructor(scene: Scene) {
    this.cone = lightCone();
    this.cone.renderOrder = 3;
    this.beam.add(this.cone);
    this.beam.visible = false;
    scene.add(this.beam);
  }

  update(lamps: readonly Lamp[], viewer: Vector3, beam: { from: Vector3; to: Vector3 } | null): void {
    const away = (l: Lamp): number => l.at.distanceTo(viewer) - l.power; // strong lamps matter from further off
    const near = AIR.uNight.value > 0.01 ? [...lamps].sort((a, b) => away(a) - away(b)).slice(0, MAX_LAMPS) : [];
    near.forEach((l, i) => {
      AIR.uLamps.value[i]!.set(l.at.x, l.at.y, l.at.z, l.power);
      AIR.uLampColors.value[i]!.set(l.colour.r, l.colour.g, l.colour.b);
    });
    AIR.uLampCount.value = near.length;
    this.beam.visible = beam !== null && AIR.uNight.value > 0.05;
    if (!beam || !this.beam.visible) return;
    const way = beam.to.clone().sub(beam.from);
    const length = way.length();
    this.beam.position.copy(beam.from);
    this.beam.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), way.normalize());
    this.cone.scale.set(length * 0.035, length, length * 0.035);
  }
}
