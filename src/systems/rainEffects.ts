import * as THREE from 'three';
import { VehicleState } from '../physics/vehiclePhysics';
import { CameraMode, GraphicsPreset } from '../types/game';
import {
  computeActiveRainDrops,
  computeRainStreakTilt,
  computeTyreSprayIntensity,
  getRainQualityProfile,
  RainQualityProfile,
} from './rainConfig';

const MAX_RAIN_CAPACITY = 3800;
const MAX_SPRAY_CAPACITY = 144;

/**
 * Single-draw-call GPU-animated streak-shaped rain system.
 * Uses static per-instance seeds uploaded ONCE at creation; all motion, wrapping,
 * wind slant, vehicle-speed tilt, and camera-facing billboarding run in GLSL.
 */
export class GpuRainStreaks {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly isSoftwareGl: boolean;
  private readonly _carVel = new THREE.Vector3();

  constructor(isSoftwareGl: boolean) {
    this.isSoftwareGl = isSoftwareGl;

    const baseQuad = new THREE.PlaneGeometry(1, 1);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = baseQuad.index;
    this.geometry.setAttribute('position', baseQuad.getAttribute('position'));
    this.geometry.setAttribute('uv', baseQuad.getAttribute('uv'));
    baseQuad.dispose();

    const seeds = new Float32Array(MAX_RAIN_CAPACITY * 3);
    const scales = new Float32Array(MAX_RAIN_CAPACITY * 2);
    for (let i = 0; i < MAX_RAIN_CAPACITY; i++) {
      seeds[i * 3] = Math.random(); // x wrap fraction [0..1]
      seeds[i * 3 + 1] = Math.random(); // y phase [0..1]
      seeds[i * 3 + 2] = Math.random(); // z wrap fraction [0..1]
      scales[i * 2] = 0.72 + Math.random() * 0.65; // width multiplier
      scales[i * 2 + 1] = 0.75 + Math.random() * 0.95; // length multiplier
    }

    this.geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
    this.geometry.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 2));
    this.geometry.instanceCount = 0;

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uRainAmount: { value: 0 },
        uCarPos: { value: new THREE.Vector3() },
        uCarVel: { value: new THREE.Vector3() },
        uBoxSize: { value: new THREE.Vector3(58, 30, 58) },
        uWind: { value: new THREE.Vector3(1.8, -28.0, 0.9) },
        uStreakLen: { value: 1.45 },
        uStreakWidth: { value: 0.026 },
        uColor: { value: new THREE.Color(0xcce2f7) },
        uLightning: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        attribute vec2 aScale;

        uniform float uTime;
        uniform float uRainAmount;
        uniform vec3 uCarPos;
        uniform vec3 uCarVel;
        uniform vec3 uBoxSize;
        uniform vec3 uWind;
        uniform float uStreakLen;
        uniform float uStreakWidth;

        varying vec2 vUv;
        varying float vAlpha;

        void main() {
          vUv = uv;

          // Individual speed variation so drops never fall as a rigid sheet
          float speedMult = 0.78 + aSeed.y * 0.48;
          vec3 fallVel = uWind * speedMult - uCarVel * 0.45;
          float fallSpeed = max(length(fallVel), 6.0);
          vec3 dir = fallVel / fallSpeed;

          // Wrap drop endlessly inside a box centered on the vehicle (pure GPU, zero CPU loop)
          vec3 baseOffset = (aSeed - 0.5) * uBoxSize;
          vec3 animated = baseOffset + uWind * (uTime * speedMult);
          vec3 localPos;
          localPos.x = mod(animated.x + uBoxSize.x * 0.5, uBoxSize.x) - uBoxSize.x * 0.5;
          localPos.y = mod(animated.y + uBoxSize.y * 0.5, uBoxSize.y) - uBoxSize.y * 0.5 + uBoxSize.y * 0.36;
          localPos.z = mod(animated.z + uBoxSize.z * 0.5, uBoxSize.z) - uBoxSize.z * 0.5;

          vec3 worldCenter = uCarPos + localPos;

          // Camera-facing billboard axis perpendicular to streak direction
          vec3 toCam = cameraPosition - worldCenter;
          float dist = max(length(toCam), 0.1);
          vec3 viewDir = toCam / dist;
          vec3 side = cross(dir, viewDir);
          float sideLen = length(side);
          side = sideLen > 0.001 ? side / sideLen : vec3(1.0, 0.0, 0.0);

          float lenScale = uStreakLen * aScale.y * (0.75 + uRainAmount * 0.55) * (1.0 + clamp(length(uCarVel) * 0.015, 0.0, 0.55));
          float widScale = uStreakWidth * aScale.x * (0.85 + uRainAmount * 0.35);

          // Offset quad along streak direction (length) and camera side vector (width)
          vec3 worldPos = worldCenter
            + side * (position.x * widScale)
            + dir * (position.y * lenScale);

          // Smooth fade near camera & near outer box boundaries to eliminate popping or thick rods
          float nearFade = smoothstep(2.6, 6.2, dist);
          float farFade = 1.0 - smoothstep(uBoxSize.x * 0.34, uBoxSize.x * 0.52, length(localPos.xz));
          float topFade = 1.0 - smoothstep(uBoxSize.y * 0.62, uBoxSize.y * 0.85, localPos.y);
          vAlpha = nearFade * farFade * topFade * (0.38 + aSeed.y * 0.42);

          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uRainAmount;
        uniform float uLightning;

        varying vec2 vUv;
        varying float vAlpha;

        void main() {
          // Soft cross-section glow & teardrop head-to-tail vertical taper
          float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
          edge = smoothstep(0.0, 0.9, edge);
          float tail = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
          float headBoost = 0.55 + 0.85 * smoothstep(0.65, 0.05, vUv.y);

          float alpha = edge * tail * headBoost * vAlpha * clamp(uRainAmount * 0.72, 0.0, 0.68);
          if (alpha < 0.01) discard;

          vec3 col = mix(uColor, vec3(0.92, 0.97, 1.0), uLightning * 0.65 + headBoost * 0.18);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  public update(
    elapsed: number,
    rainAmount: number,
    carPos: THREE.Vector3,
    carVx: number,
    carVz: number,
    profile: RainQualityProfile,
    skyColor: THREE.Color,
    isNight: boolean,
    lightningFlash: number,
  ) {
    const activeCount = computeActiveRainDrops(profile.maxRainDrops, rainAmount, this.isSoftwareGl);
    this.mesh.visible = activeCount > 0;
    if (!this.mesh.visible) {
      this.geometry.instanceCount = 0;
      return;
    }

    this.geometry.instanceCount = activeCount;
    const speedMs = Math.hypot(carVx, carVz);
    const tiltFactor = computeRainStreakTilt(speedMs);
    const invSpd = speedMs > 0.1 ? tiltFactor / speedMs : 0;

    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uRainAmount.value = rainAmount;
    this.material.uniforms.uCarPos.value.copy(carPos);
    this._carVel.set(carVx * invSpd * 3.0, 0, carVz * invSpd * 3.0);
    this.material.uniforms.uCarVel.value.copy(this._carVel);
    this.material.uniforms.uWind.value.set(
      1.6 + Math.sin(elapsed * 0.25) * 1.4,
      -(26 + rainAmount * 14),
      0.8 + Math.cos(elapsed * 0.19) * 0.9,
    );
    this.material.uniforms.uStreakLen.value = 1.28 * profile.streakLengthScale;
    this.material.uniforms.uStreakWidth.value =
      (this.isSoftwareGl ? 0.017 : 0.013) * profile.streakWidthScale;
    this.material.uniforms.uLightning.value = lightningFlash;

    const uCol = this.material.uniforms.uColor.value as THREE.Color;
    if (isNight) {
      uCol.setHex(0x6e85a3);
    } else {
      uCol.setHex(0xcbe1f6).lerp(skyColor, 0.35);
    }
  }

  public dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

interface SprayParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
  rot: number;
}

/**
 * Pooled soft-mist tyre spray plumes kicked up behind wet BMW tires.
 * Scaled strictly by graphics preset with zero per-frame allocations.
 */
export class TyreSpraySystem {
  public readonly mesh: THREE.InstancedMesh;
  private readonly particles: SprayParticle[];
  private cursor = 0;
  private emitAccum = 0;
  private readonly _m = new THREE.Matrix4();
  private readonly _q = new THREE.Quaternion();
  private readonly _pos = new THREE.Vector3();
  private readonly _scl = new THREE.Vector3();
  private readonly _rotAxis = new THREE.Vector3(0, 0, 1);
  private readonly _rollQ = new THREE.Quaternion();
  private readonly _sprayColor = new THREE.Color();

  // Tire contact offsets in local car space (X, Y, Z) — rear wheels carry heavier roostertail
  private static readonly WHEEL_OFFSETS: ReadonlyArray<{ x: number; z: number; weight: number }> = [
    { x: -0.84, z: -1.42, weight: 1.0 }, // Rear right
    { x: 0.84, z: -1.42, weight: 1.0 }, // Rear left
    { x: -0.84, z: 1.44, weight: 0.55 }, // Front right
    { x: 0.84, z: 1.44, weight: 0.55 }, // Front left
  ];

  constructor(mistTexture: THREE.CanvasTexture) {
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({
      map: mistTexture,
      color: 0xdce8f2,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_SPRAY_CAPACITY);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.count = 0;

    this.particles = Array.from({ length: MAX_SPRAY_CAPACITY }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.6,
      baseScale: 1,
      rot: 0,
    }));

    this._m.makeTranslation(0, -999, 0);
    for (let i = 0; i < MAX_SPRAY_CAPACITY; i++) {
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public update(
    dt: number,
    car: VehicleState,
    cameraQuat: THREE.Quaternion,
    roadWetness: number,
    profile: RainQualityProfile,
    mistTint: THREE.Color,
    isNight: boolean,
  ) {
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    if (!profile.tyreSprayEnabled || profile.maxTyreSprayParticles <= 0) {
      this.mesh.visible = false;
      this.mesh.count = 0;
      return;
    }

    const cap = Math.min(profile.maxTyreSprayParticles, MAX_SPRAY_CAPACITY);
    const intensity = computeTyreSprayIntensity(
      car.speedKmh,
      roadWetness,
      car.offRoad,
      car.inDeepWater,
      car.airborne,
    );

    if (intensity > 0.01) {
      const sinH = Math.sin(car.heading);
      const cosH = Math.cos(car.heading);
      const rightX = cosH;
      const rightZ = -sinH;

      // Spawn rate scales smoothly with speed, road wetness, and preset budget
      const spawnPerSec = (24 + intensity * 72) * (cap / 96);
      this.emitAccum += spawnPerSec * dt;
      const toSpawn = Math.min(12, Math.floor(this.emitAccum));
      this.emitAccum -= toSpawn;

      for (let s = 0; s < toSpawn; s++) {
        const wheel = TyreSpraySystem.WHEEL_OFFSETS[s % 4];
        if (Math.random() > wheel.weight) continue;

        const p = this.particles[this.cursor % cap];
        this.cursor = (this.cursor + 1) % cap;

        const wx = car.x + rightX * (wheel.x * 1.08) + sinH * wheel.z;
        const wz = car.z + rightZ * (wheel.x * 1.08) + cosH * wheel.z;
        const kickBack = (3.2 + intensity * 6.8) * (0.75 + Math.random() * 0.5);
        const sideDrift = (Math.random() - 0.5) * 1.85 + wheel.x * 0.85;

        p.active = true;
        p.x = wx + (Math.random() - 0.5) * 0.28;
        p.y = car.y + 0.22 + Math.random() * 0.24;
        p.z = wz + (Math.random() - 0.5) * 0.28;
        p.vx = car.vx * 0.32 - sinH * kickBack + rightX * sideDrift;
        p.vy = 0.95 + Math.random() * 1.45 * (0.55 + intensity * 0.95);
        p.vz = car.vz * 0.32 - cosH * kickBack + rightZ * sideDrift;
        p.life = 0;
        p.maxLife = 0.42 + Math.random() * 0.44 * (0.75 + intensity * 0.45);
        p.baseScale = (0.74 + Math.random() * 0.58) * (0.78 + intensity * 0.95);
        p.rot = Math.random() * Math.PI * 2;
      }
    }

    if (isNight) {
      this._sprayColor.copy(mistTint).multiplyScalar(0.55);
    } else {
      this._sprayColor.setHex(0xdce8f4).lerp(mistTint, 0.38);
    }
    mat.color.copy(this._sprayColor);
    mat.opacity = 0.28 + intensity * 0.28;

    let anyActive = false;
    let activeCount = 0;
    for (let i = 0; i < cap; i++) {
      const p = this.particles[i];
      if (!p.active) {
        this._m.compose(this._pos.set(0, -999, 0), cameraQuat, this._scl.set(0.0001, 0.0001, 0.0001));
        this.mesh.setMatrixAt(i, this._m);
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this._m.compose(this._pos.set(0, -999, 0), cameraQuat, this._scl.set(0.0001, 0.0001, 0.0001));
        this.mesh.setMatrixAt(i, this._m);
        anyActive = true;
        continue;
      }
      p.vy -= 1.25 * dt;
      p.vx *= Math.exp(-1.6 * dt);
      p.vz *= Math.exp(-1.6 * dt);
      p.x += p.vx * dt;
      p.y = Math.max(car.y + 0.08, p.y + p.vy * dt);
      p.z += p.vz * dt;

      const t = p.life / p.maxLife;
      const scale = p.baseScale * (0.6 + t * 2.15) * (1.0 - t * 0.65);

      this._rollQ.setFromAxisAngle(this._rotAxis, p.rot + t * 0.8);
      this._q.copy(cameraQuat).multiply(this._rollQ);
      this._m.compose(this._pos.set(p.x, p.y, p.z), this._q, this._scl.set(scale, scale, 1));
      this.mesh.setMatrixAt(i, this._m);
      anyActive = true;
      activeCount++;
    }

    this.mesh.visible = anyActive || intensity > 0.01;
    this.mesh.count = cap;
    if (anyActive) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public clear() {
    for (const p of this.particles) p.active = false;
    this.mesh.visible = false;
    this.mesh.count = 0;
  }

  public dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/**
 * Camera-aligned GLSL windshield raindrop & sliding rivulet overlay shown ONLY
 * in cockpit camera view during rain (scaled by graphics preset).
 */
export class WindshieldDropletsOverlay {
  public readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly _fwd = new THREE.Vector3();

  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uRainAmount: { value: 0 },
        uSpeedFactor: { value: 0 },
        uDetail: { value: 0.82 },
        uAspect: { value: 1.6 },
        uSkyTop: { value: new THREE.Color(0x5296ec) },
        uSkyHorizon: { value: new THREE.Color(0xc2e0fb) },
        uSunColor: { value: new THREE.Color(0xfff4df) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uRainAmount;
        uniform float uSpeedFactor;
        uniform float uDetail;
        uniform float uAspect;
        uniform vec3 uSkyTop;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSunColor;

        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        // Returns vec3(dropMask, normalOffset.x, normalOffset.y) for small crystal-clear raindrops
        vec3 dropLayer(vec2 uv, float t, float scale, float speedPush, float trailStrength) {
          vec2 st = uv * scale;
          float slideRate = mix(0.24, 0.07, speedPush);
          st.y += t * slideRate;

          vec2 gv = fract(st) - 0.5;
          vec2 id = floor(st);
          float n = hash21(id);
          t += n * 6.2831;

          // Gentle horizontal wiggle simulating surface-tension beading
          float w = uv.y * 11.0;
          float sw = sin(w);
          float sw2 = sw * sw;
          float x = (n - 0.5) * 0.72;
          x += (0.34 - abs(x)) * sin(3.0 * w) * (sw2 * sw2) * 0.3;

          float y = -sin(t + sin(t + sin(t) * 0.45)) * 0.36;
          vec2 d = gv - vec2(x, y);

          // Small, organic elongated water bead
          vec2 tear = d * vec2(1.0, 1.32);
          float r = length(tear);
          float sz = 0.072 + fract(n * 41.3) * 0.042;
          float drop = smoothstep(sz, sz * 0.42, r);

          // Thin vertical wet rivulet trail behind sliding drops (High/Ultra only)
          float trail = 0.0;
          if (trailStrength > 0.01) {
            float trailX = smoothstep(sz * 0.34, sz * 0.08, abs(d.x));
            float trailY = smoothstep(0.46, 0.04, d.y) * smoothstep(-0.02, 0.04, d.y);
            float beadBreak = smoothstep(0.32, 0.88, sin(uv.y * 54.0 + n * 31.0) * 0.5 + 0.5);
            trail = trailX * trailY * (0.20 + beadBreak * 0.38) * trailStrength;
          }

          float presence = step(mix(0.56, 0.24, uRainAmount), hash21(id + 17.7));
          vec2 nrm = drop > 0.01 ? (tear / max(r, 0.001)) * drop : vec2(0.0, trail * 0.2);
          return vec3(max(drop, trail * 0.52) * presence, nrm * presence);
        }

        // Tiny micro-beads clinging across glass
        vec3 staticDrops(vec2 uv, float t, float scale) {
          vec2 st = uv * scale;
          vec2 id = floor(st);
          vec2 gv = fract(st) - 0.5;
          float n = hash21(id + 3.1);
          vec2 offset = vec2(fract(n * 19.3) - 0.5, fract(n * 37.7) - 0.5) * 0.72;
          vec2 d = gv - offset;
          float dist = length(d);
          float pulse = smoothstep(0.0, 0.14, fract(t * 0.08 + n)) * smoothstep(1.0, 0.72, fract(t * 0.08 + n));
          float sz = (0.042 + fract(n * 73.1) * 0.052) * (0.7 + 0.3 * pulse);
          float mask = smoothstep(sz, sz * 0.38, dist) * step(mix(0.72, 0.34, uRainAmount), n);
          vec2 nrm = d / max(dist, 0.001);
          return vec3(mask, nrm * mask);
        }

        void main() {
          vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);

          // Restrict droplets cleanly to cockpit glass zone (keep steering wheel & dashboard dry!)
          float dashLine = 0.34 + 0.05 * smoothstep(0.25, 0.85, vUv.x);
          float glassMask = smoothstep(dashLine - 0.03, dashLine + 0.09, vUv.y);
          if (glassMask <= 0.005) discard;

          float centerLen = length(p * vec2(0.95, 1.15));
          float edgeBias = smoothstep(0.16, 0.76, centerLen);

          float trailStrength = smoothstep(0.52, 0.92, uDetail);

          vec3 l1 = staticDrops(p, uTime, 30.0);
          vec3 l2 = dropLayer(p, uTime, 12.8, uSpeedFactor, trailStrength);
          vec3 l3 = uDetail > 0.62 ? dropLayer(p + vec2(1.73, 0.41), uTime * 0.86, 18.5, uSpeedFactor, trailStrength * 0.7) : vec3(0.0);

          float mask = clamp(l1.x * 0.5 + l2.x * 0.9 + l3.x * 0.75, 0.0, 1.0);
          vec2 nrm = normalize(l1.yz * 0.5 + l2.yz * 0.9 + l3.yz * 0.75 + vec2(0.0001));

          // Translucent crystal-clear water optics: delicate meniscus rim + crisp top catchlight
          float nLen = length(l1.yz * 0.5 + l2.yz * 0.9 + l3.yz * 0.75);
          float rim = smoothstep(0.28, 0.92, nLen);
          float topSpec = pow(clamp(dot(nrm, normalize(vec2(-0.32, 0.92))), 0.0, 1.0), 10.0);
          float botGlow = pow(clamp(dot(nrm, normalize(vec2(0.18, -0.95))), 0.0, 1.0), 4.0);

          vec3 refractCol = mix(uSkyHorizon, uSkyTop, clamp(0.42 - nrm.y * 0.35, 0.0, 1.0));
          vec3 col = refractCol * (0.65 + botGlow * 0.65) + uSunColor * (topSpec * 1.15 + rim * 0.22);

          // Body stays mostly see-through; bright edge/specular catches read as wet glass
          float mist = edgeBias * edgeBias * uRainAmount * (0.045 + uDetail * 0.035);
          float dropAlpha = mask * (0.12 + rim * 0.26 + topSpec * 0.48 + botGlow * 0.16) * (0.68 + edgeBias * 0.42);
          float totalAlpha = clamp(max(dropAlpha, mist) * glassMask, 0.0, 0.62);
          vec3 finalCol = mix(uSkyHorizon * 0.9, col, smoothstep(0.0, 0.10, dropAlpha));

          if (totalAlpha < 0.008) discard;
          gl_FragColor = vec4(finalCol, totalAlpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  public update(
    elapsed: number,
    rainAmount: number,
    speedKmh: number,
    camera: THREE.PerspectiveCamera,
    cameraMode: CameraMode,
    isPlaying: boolean,
    profile: RainQualityProfile,
    skyTop: THREE.Color,
    skyHorizon: THREE.Color,
    sunColor: THREE.Color,
  ) {
    const show =
      isPlaying &&
      cameraMode === 'cockpit' &&
      profile.windshieldDropletsEnabled &&
      rainAmount > 0.04;

    this.mesh.visible = show;
    if (!show) return;

    const dist = 0.42;
    const h = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const w = h * camera.aspect;

    this._fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this.mesh.position.copy(camera.position).addScaledVector(this._fwd, dist);
    this.mesh.quaternion.copy(camera.quaternion);
    this.mesh.scale.set(w * 1.02, h * 1.02, 1);

    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uRainAmount.value = rainAmount;
    this.material.uniforms.uSpeedFactor.value = Math.max(0, Math.min(1, speedKmh / 150));
    this.material.uniforms.uDetail.value = profile.windshieldDetail;
    this.material.uniforms.uAspect.value = camera.aspect;
    this.material.uniforms.uSkyTop.value.copy(skyTop);
    this.material.uniforms.uSkyHorizon.value.copy(skyHorizon);
    this.material.uniforms.uSunColor.value.copy(sunColor);
  }

  public dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

export function getPresetRainProfile(preset: GraphicsPreset): RainQualityProfile {
  return getRainQualityProfile(preset);
}
