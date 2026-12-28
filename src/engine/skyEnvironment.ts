import * as THREE from 'three';
import { WeatherType } from '../types/game';

export const SKY_ENV_HOUR_THRESHOLD = 0.4; // ~24 in-game minutes between dynamic sky bakes
export const SKY_ENV_COLOR_THRESHOLD = 0.08;

export interface SkyUniformSource {
  uTopColor: { value: THREE.Color };
  uHorizonColor: { value: THREE.Color };
  uBottomColor: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSunIntensity: { value: number };
}

export interface SkyEnvSnapshot {
  hours: number;
  weather: WeatherType;
  topR: number;
  topG: number;
  topB: number;
  horR: number;
  horG: number;
  horB: number;
}

/**
 * Shortest circular distance in hours on a 24-hour clock ([0, 12]).
 */
export function wrappedHourDelta(a: number, b: number): number {
  const normA = ((a % 24) + 24) % 24;
  const normB = ((b % 24) + 24) % 24;
  const diff = Math.abs(normA - normB);
  return Math.min(diff, 24 - diff);
}

/**
 * Returns true only when time of day, weather, or sky colors shifted noticeably enough
 * to justify regenerating the PMREM environment map (avoids rebuilding every frame).
 */
export function shouldUpdateSkyEnvMap(
  prev: SkyEnvSnapshot | null,
  next: SkyEnvSnapshot,
): boolean {
  if (!prev) return true;
  if (wrappedHourDelta(prev.hours, next.hours) >= SKY_ENV_HOUR_THRESHOLD) {
    return true;
  }
  if (prev.weather !== next.weather) {
    return true;
  }
  const topDiff =
    Math.abs(prev.topR - next.topR) +
    Math.abs(prev.topG - next.topG) +
    Math.abs(prev.topB - next.topB);
  const horDiff =
    Math.abs(prev.horR - next.horR) +
    Math.abs(prev.horG - next.horG) +
    Math.abs(prev.horB - next.horB);
  return topDiff >= SKY_ENV_COLOR_THRESHOLD || horDiff >= SKY_ENV_COLOR_THRESHOLD;
}

/**
 * Generates and caches a PMREM environment map directly from the game's procedural sky
 * plus a subtle lower-hemisphere ground bounce so metallic car paint, rims, and glass
 * reflect the live time-of-day sky rather than an indoor studio box.
 */
export class SkyEnvironmentBaker {
  private pmrem: THREE.PMREMGenerator;
  private envScene: THREE.Scene;
  private skyGeo: THREE.SphereGeometry;
  private skyMat: THREE.ShaderMaterial;
  private skyMesh: THREE.Mesh;
  private groundTintUniform = { value: new THREE.Color(0x4a4c32) };
  private currentRT: THREE.WebGLRenderTarget | null = null;
  private lastSnapshot: SkyEnvSnapshot | null = null;

  constructor(renderer: THREE.WebGLRenderer, skyUniforms: SkyUniformSource) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    this.envScene = new THREE.Scene();
    this.skyGeo = new THREE.SphereGeometry(10, 24, 16);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTopColor: skyUniforms.uTopColor,
        uHorizonColor: skyUniforms.uHorizonColor,
        uBottomColor: skyUniforms.uBottomColor,
        uSunDir: skyUniforms.uSunDir,
        uSunColor: skyUniforms.uSunColor,
        uSunIntensity: skyUniforms.uSunIntensity,
        uGroundTint: this.groundTintUniform,
      },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uBottomColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        uniform vec3 uGroundTint;
        varying vec3 vDir;
        void main() {
          vec3 dir = normalize(vDir);
          float h = dir.y;
          vec3 lowerCol = mix(uHorizonColor * 0.85, uGroundTint * 0.72, clamp(-h * 2.2, 0.0, 1.0));
          lowerCol = mix(lowerCol, uBottomColor * 0.45, 0.25);
          vec3 col = h >= 0.0
            ? mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.48))
            : lowerCol;
          float horizonGlow = exp(-abs(h) * 7.0) * 0.18;
          col = mix(col, uHorizonColor * 1.15, horizonGlow);
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunHalo = pow(sunDot, 14.0) * 0.42 * uSunIntensity;
          float sunDisc = smoothstep(0.996, 0.9992, sunDot) * 2.4 * uSunIntensity;
          col += uSunColor * (sunHalo + sunDisc);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(this.skyGeo, this.skyMat);
    this.envScene.add(this.skyMesh);
  }

  public maybeUpdate(
    scene: THREE.Scene,
    currentHours: number,
    weather: WeatherType,
    topColor: THREE.Color,
    horizonColor: THREE.Color,
    groundColor: THREE.Color,
    force = false,
  ): boolean {
    const next: SkyEnvSnapshot = {
      hours: ((currentHours % 24) + 24) % 24,
      weather,
      topR: topColor.r,
      topG: topColor.g,
      topB: topColor.b,
      horR: horizonColor.r,
      horG: horizonColor.g,
      horB: horizonColor.b,
    };

    if (!force && !shouldUpdateSkyEnvMap(this.lastSnapshot, next)) {
      return false;
    }

    this.groundTintUniform.value.copy(groundColor);
    const nextRT = this.pmrem.fromScene(this.envScene, 0.02);
    if (this.currentRT) {
      this.currentRT.dispose();
    }
    this.currentRT = nextRT;
    scene.environment = nextRT.texture;
    this.lastSnapshot = next;
    return true;
  }

  public dispose(): void {
    if (this.currentRT) {
      this.currentRT.dispose();
      this.currentRT = null;
    }
    this.skyGeo.dispose();
    this.skyMat.dispose();
    this.pmrem.dispose();
  }
}
