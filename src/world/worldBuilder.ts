import * as THREE from 'three';
import { ObstacleCollider } from '../physics/vehiclePhysics';
import { DensityLevel, WaterQuality } from '../types/game';
import { WorldChunkManager } from './chunkManager';
import { clamp, lerp, mulberry32, ridgeNoise2D } from './noise';
import {
  ALL_RIVERS,
  BARRIER_OFFSET,
  LAKES,
  ROAD_HALF_WIDTH,
  ROAD_SAMPLES,
  WATERFALL,
} from './roadNetwork';
import { ProceduralTexturePack } from './textures';

export interface WorldEnvironment {
  worldGroup: THREE.Group;
  garageGroup: THREE.Group;
  garagePlinth: THREE.Mesh;
  terrainMaterial: THREE.MeshStandardMaterial;
  roadMaterial: THREE.MeshStandardMaterial;
  bridgeMaterial: THREE.MeshStandardMaterial;
  waterMaterials: THREE.MeshPhysicalMaterial[];
  cloudSprites: THREE.Sprite[];
  starField: THREE.Points;
  starMaterial: THREE.PointsMaterial;
  skyMesh: THREE.Mesh;
  skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uBottomColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSunIntensity: { value: number };
  };
  snowUniform: { value: number };
  aoUniform: { value: number };
  puddleUniforms: {
    uRoadWetness: { value: number };
    uRainAmount: { value: number };
    uPuddleStrength: { value: number };
    uPuddleRipples: { value: number };
    uTime: { value: number };
  };
  chunkManager: WorldChunkManager;
  getActiveObstacles: () => ObstacleCollider[];
  setVegetationDensity: (grass: DensityLevel, trees: DensityLevel) => void;
  setWaterQuality: (quality: WaterQuality, reflections: boolean) => void;
  setAmbientOcclusion: (enabled: boolean) => void;
  emitWaterSplash: (
    x: number,
    y: number,
    z: number,
    intensity: number,
    vx: number,
    vz: number,
  ) => void;
  updateDynamicElements: (
    dt: number,
    elapsed: number,
    carX: number,
    carZ: number,
    viewDistance: number,
  ) => void;
  dispose: () => void;
}

export const GARAGE_ORIGIN = new THREE.Vector3(0, -240, 0);

export function buildOpenWorld(
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean,
): WorldEnvironment {
  const worldGroup = new THREE.Group();
  const snowUniform = { value: 0.0 };
  const windTimeUniform = { value: 0.0 };
  const aoUniform = { value: 1.0 };
  const puddleUniforms = {
    uRoadWetness: { value: 0.0 },
    uRainAmount: { value: 0.0 },
    uPuddleStrength: { value: 0.85 },
    uPuddleRipples: { value: 1.0 },
    uTime: { value: 0.0 },
  };

  // ==========================================================
  // 1. PROCEDURAL ATMOSPHERIC SKY DOME + SUN HALO + STARFIELD
  // ==========================================================
  const skyUniforms = {
    uTopColor: { value: new THREE.Color(0x1f5ca8) },
    uHorizonColor: { value: new THREE.Color(0xa8d0f2) },
    uBottomColor: { value: new THREE.Color(0x7fa4c4) },
    uSunDir: { value: new THREE.Vector3(0.45, 0.55, -0.7).normalize() },
    uSunColor: { value: new THREE.Color(0xfff4d6) },
    uSunIntensity: { value: 1.0 },
  };

  const skyGeo = new THREE.SphereGeometry(5800, 36, 22);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = dir.y;
        vec3 col = h >= 0.0
          ? mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.48))
          : mix(uHorizonColor, uBottomColor, clamp(-h * 3.5, 0.0, 1.0));
        // Soft atmospheric horizon scattering glow
        float horizonGlow = exp(-abs(h) * 8.5) * 0.14;
        col = mix(col, uHorizonColor * 1.12, horizonGlow);
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, 18.0) * 0.34 * uSunIntensity;
        float sunDisc = smoothstep(0.9986, 0.9995, sunDot) * 1.55 * uSunIntensity;
        col += uSunColor * (sunHalo + sunDisc);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  worldGroup.add(skyMesh);

  // Night Starfield
  const starCount = 950;
  const starPositions = new Float32Array(starCount * 3);
  const randStars = mulberry32(99123);
  for (let i = 0; i < starCount; i++) {
    const theta = randStars() * Math.PI * 2;
    const phi = Math.acos(0.14 + randStars() * 0.86);
    const r = 5300;
    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.cos(phi);
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMaterial = new THREE.PointsMaterial({
    color: 0xeaf2ff,
    size: 10.5,
    transparent: true,
    opacity: 0.0,
    fog: false,
    depthWrite: false,
  });
  const starField = new THREE.Points(starGeo, starMaterial);
  worldGroup.add(starField);

  // Multi-Layered Moving Soft Cumulus Clouds across expanded 6.4km sky
  const cloudSprites: THREE.Sprite[] = [];
  const randClouds = mulberry32(5050);
  const cloudMat = new THREE.SpriteMaterial({
    map: textures.cloudPuff,
    color: 0xffffff,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
    fog: true,
  });
  const cloudCount = isSoftwareGl ? 42 : 76;
  for (let i = 0; i < cloudCount; i++) {
    const sprite = new THREE.Sprite(cloudMat);
    const angle = (i / cloudCount) * Math.PI * 2 + randClouds() * 0.35;
    const radius = 320 + randClouds() * 3100;
    sprite.position.set(
      Math.cos(angle) * radius,
      360 + randClouds() * 220,
      Math.sin(angle) * radius,
    );
    const scale = 260 + randClouds() * 340;
    sprite.scale.set(scale * 1.68, scale * 0.62, 1);
    sprite.userData = { speed: 2.6 + randClouds() * 3.4 };
    worldGroup.add(sprite);
    cloudSprites.push(sprite);
  }

  // ==========================================================
  // 2. SEAMLESS CHUNK-BASED TERRAIN + VEGETATION STREAMING
  // ==========================================================
  const terrainMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: textures.terrainGrassMap,
    bumpMap: textures.terrainDetailBump,
    bumpScale: 0.45,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.12,
  });

  // Dynamic snow-cover blend + slope/crevice Ambient Occlusion shading
  terrainMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uSnowAmount = snowUniform;
    shader.uniforms.uAoStrength = aoUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vUpDot;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        vUpDot = objectNormal.y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSnowAmount;
        uniform float uAoStrength;
        varying float vUpDot;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float slopeAo = mix(1.0, smoothstep(0.45, 0.98, vUpDot) * 0.24 + 0.76, uAoStrength);
        diffuseColor.rgb *= slopeAo;
        float snowMask = smoothstep(0.55, 0.85, vUpDot) * uSnowAmount;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.92, 0.96), snowMask * 0.86);`,
      );
  };

  const chunkManager = new WorldChunkManager(
    terrainMaterial,
    snowUniform,
    windTimeUniform,
    aoUniform,
    isSoftwareGl,
  );
  worldGroup.add(chunkManager.root);

  // ==========================================================
  // 3. DISTANT 360° MOUNTAIN HORIZON SILHOUETTE RING (Zero Empty Void!)
  // ==========================================================
  const distantMountains = buildDistantMountainRing(snowUniform);
  worldGroup.add(distantMountains);

  // ==========================================================
  // 4. CONTINUOUS TWO-WAY SCENIC HIGHWAY + BRIDGES + GUARDRAILS
  // ==========================================================
  const roadMaterial = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.08,
    roughness: 0.82,
    metalness: 0.06,
    envMapIntensity: 0.35,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const bridgeMaterial = new THREE.MeshStandardMaterial({
    map: textures.bridgeDeckMap,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.05,
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 0.35,
  });

  attachWetPuddleShader(roadMaterial, puddleUniforms, skyUniforms);
  attachWetPuddleShader(bridgeMaterial, puddleUniforms, skyUniforms);

  const { roadMesh, bridgeGroup } = buildRoadAndBridgeMeshes(
    roadMaterial,
    bridgeMaterial,
    textures,
    isSoftwareGl,
  );
  roadMesh.receiveShadow = !isSoftwareGl;
  worldGroup.add(roadMesh);
  worldGroup.add(bridgeGroup);

  // ==========================================================
  // 5. REALISTIC LAKES, TWO FLOWING RIVERS & CLIFF WATERFALL
  // ==========================================================
  const waterMaterials: THREE.MeshPhysicalMaterial[] = [];
  for (const lake of LAKES) {
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x265b9c,
      emissive: 0x163d6e,
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.06,
      clearcoat: 0.26,
      clearcoatRoughness: 0.22,
      reflectivity: 0.42,
      envMapIntensity: 0.34,
      normalMap: textures.waterNormal,
      normalScale: new THREE.Vector2(0.14, 0.14),
      transparent: true,
      opacity: 0.96,
    });
    const waterGeo = new THREE.CircleGeometry(1, 64);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(lake.x, lake.waterY, lake.z);
    waterMesh.scale.set(lake.rx * 1.18, 1, lake.rz * 1.18);
    waterMesh.receiveShadow = !isSoftwareGl;
    worldGroup.add(waterMesh);
    waterMaterials.push(waterMat);
  }

  // Flowing Crystal Valley River + Western Pine Brook + Mountain Waterfall
  const { riverMesh, riverMaterial, waterfallMesh, waterfallMist } = buildRiverAndWaterfall(
    textures,
    isSoftwareGl,
  );
  worldGroup.add(riverMesh);
  worldGroup.add(waterfallMesh);
  worldGroup.add(waterfallMist);
  waterMaterials.push(riverMaterial);

  // ==========================================================
  // 5b. LIVING WORLD — SOARING SKY BIRDS & WATER SPLASH SPRAY POOL
  // ==========================================================
  const skyBirds = buildSkyBirds(isSoftwareGl ? 18 : 30);
  worldGroup.add(skyBirds.group);

  const splashPool = buildWaterSplashSystem(isSoftwareGl ? 48 : 96);
  worldGroup.add(splashPool.mesh);

  // ==========================================================
  // 6. DEDICATED 3D GARAGE SHOWROOM (Isolated Studio Stage)
  // ==========================================================
  const { garageGroup, garagePlinth } = buildGarageShowroom(textures, isSoftwareGl);

  const setVegetationDensity = (grass: DensityLevel, trees: DensityLevel) => {
    chunkManager.setVegetationDensity(grass, trees);
  };

  const setWaterQuality = (quality: WaterQuality, reflections: boolean) => {
    for (const mat of waterMaterials) {
      if (quality === 'low') {
        mat.normalScale.set(0.08, 0.08);
        mat.clearcoat = 0.08;
        mat.roughness = 0.4;
        mat.envMapIntensity = reflections ? 0.14 : 0.08;
      } else if (quality === 'medium') {
        mat.normalScale.set(0.12, 0.12);
        mat.clearcoat = 0.18;
        mat.roughness = 0.34;
        mat.envMapIntensity = reflections ? 0.22 : 0.12;
      } else {
        mat.normalScale.set(0.16, 0.16);
        mat.clearcoat = 0.24;
        mat.roughness = 0.28;
        mat.envMapIntensity = reflections ? 0.28 : 0.14;
      }
      mat.needsUpdate = true;
    }
  };

  const setAmbientOcclusion = (enabled: boolean) => {
    aoUniform.value = enabled ? 1.0 : 0.0;
  };

  const updateDynamicElements = (
    dt: number,
    elapsed: number,
    carX: number,
    carZ: number,
    viewDistance: number,
  ) => {
    // Advance GPU wind sway time for grass blades & tree canopies
    windTimeUniform.value = elapsed;

    // Stream terrain & vegetation chunks smoothly around player
    chunkManager.update(carX, carZ, viewDistance);

    // Keep sky dome & stars centered around car
    skyMesh.position.set(carX, 0, carZ);
    starField.position.set(carX, 0, carZ);

    // Drift layered cumulus clouds peacefully across the expanded horizon
    for (let i = 0; i < cloudSprites.length; i++) {
      const sp = cloudSprites[i];
      sp.position.x += (sp.userData.speed as number) * dt;
      if (sp.position.x > 3450) sp.position.x = -3450;
    }

    // Animate soaring sky birds & water splash droplets
    skyBirds.update(elapsed);
    splashPool.update(dt);

    // Gentle animated lake wave ripples & flowing waterfall foam
    textures.waterNormal.offset.set(elapsed * 0.025, elapsed * 0.016);
    waterfallMist.position.y = WATERFALL.bottomY + 2.2 + Math.sin(elapsed * 1.8) * 0.55;
    waterfallMist.scale.setScalar(1.0 + Math.sin(elapsed * 2.4) * 0.08);
  };

  return {
    worldGroup,
    garageGroup,
    garagePlinth,
    terrainMaterial,
    roadMaterial,
    bridgeMaterial,
    waterMaterials,
    cloudSprites,
    starField,
    starMaterial,
    skyMesh,
    skyUniforms,
    snowUniform,
    aoUniform,
    puddleUniforms,
    chunkManager,
    getActiveObstacles: () => chunkManager.getActiveObstacles(),
    setVegetationDensity,
    setWaterQuality,
    setAmbientOcclusion,
    emitWaterSplash: splashPool.emit,
    updateDynamicElements,
    dispose: () => {
      chunkManager.dispose();
      const disposeGroup = (grp: THREE.Group) => {
        grp.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
            else m.material?.dispose();
          }
        });
      };
      disposeGroup(worldGroup);
      disposeGroup(garageGroup);
    },
  };
}

/**
 * Injects organic wet-road puddle pooling, live Fresnel sky reflections, sun glints,
 * and animated raindrop concentric ripple rings onto asphalt PBR materials.
 */
function attachWetPuddleShader(
  mat: THREE.MeshStandardMaterial,
  puddleUniforms: {
    uRoadWetness: { value: number };
    uRainAmount: { value: number };
    uPuddleStrength: { value: number };
    uPuddleRipples: { value: number };
    uTime: { value: number };
  },
  skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSunIntensity: { value: number };
  },
) {
  mat.customProgramCacheKey = () => 'opendrive_wet_puddle_road_v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoadWetness = puddleUniforms.uRoadWetness;
    shader.uniforms.uRainAmount = puddleUniforms.uRainAmount;
    shader.uniforms.uPuddleStrength = puddleUniforms.uPuddleStrength;
    shader.uniforms.uPuddleRipples = puddleUniforms.uPuddleRipples;
    shader.uniforms.uPuddleTime = puddleUniforms.uTime;
    shader.uniforms.uSkyTopCol = skyUniforms.uTopColor;
    shader.uniforms.uSkyHorizonCol = skyUniforms.uHorizonColor;
    shader.uniforms.uPuddleSunDir = skyUniforms.uSunDir;
    shader.uniforms.uPuddleSunCol = skyUniforms.uSunColor;
    shader.uniforms.uPuddleSunInt = skyUniforms.uSunIntensity;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadUv;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRoadUv = uv;
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uRoadWetness;
        uniform float uRainAmount;
        uniform float uPuddleStrength;
        uniform float uPuddleRipples;
        uniform float uPuddleTime;
        uniform vec3 uSkyTopCol;
        uniform vec3 uSkyHorizonCol;
        uniform vec3 uPuddleSunDir;
        uniform vec3 uPuddleSunCol;
        uniform float uPuddleSunInt;
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadUv;

        float puddleHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float puddleNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(puddleHash(i + vec2(0.0, 0.0)), puddleHash(i + vec2(1.0, 0.0)), u.x),
            mix(puddleHash(i + vec2(0.0, 1.0)), puddleHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float computePuddleMask(vec2 wp, float laneU) {
          if (uPuddleStrength <= 0.001 || uRoadWetness <= 0.05) return 0.0;
          float n1 = puddleNoise(wp * 0.068);
          float n2 = puddleNoise(wp * 0.165 + vec2(4.2, -2.7));
          float n3 = puddleNoise(wp * 0.34 - vec2(1.3, 5.1));
          float organic = n1 * 0.56 + n2 * 0.30 + n3 * 0.14;

          // Subtle tire-rut pooling bias inside both driving lanes + edge gutters
          float dl = (laneU - 0.27) / 0.10;
          float dr = (laneU - 0.73) / 0.10;
          float el = (laneU - 0.07) / 0.07;
          float er = (laneU - 0.93) / 0.07;
          float rutL = exp(-(dl * dl)) * 0.16;
          float rutR = exp(-(dr * dr)) * 0.16;
          float edge = (exp(-(el * el)) + exp(-(er * er))) * 0.10;
          float field = organic + rutL + rutR + edge;

          float thresh = mix(0.86, 0.50, clamp(uRoadWetness, 0.0, 1.0));
          return smoothstep(thresh, thresh + 0.14, field) * clamp(uRoadWetness * 1.15, 0.0, 1.0);
        }

        // Animated multi-cell raindrop impact rings perturbing puddle normal (High/Ultra)
        vec2 puddleRippleNormal(vec2 wp, float t) {
          vec2 cell = floor(wp * 1.15);
          vec2 f = fract(wp * 1.15) - 0.5;
          float seed = puddleHash(cell);
          float life = fract(t * (0.75 + seed * 0.55) + seed * 6.28);
          vec2 center = (vec2(puddleHash(cell + 3.7), puddleHash(cell + 9.2)) - 0.5) * 0.55;
          vec2 d = f - center;
          float dist = length(d);
          float radius = life * 0.44;
          float ring = sin((dist - radius) * 58.0) * exp(-abs(dist - radius) * 26.0) * (1.0 - life);
          return (d / max(dist, 0.001)) * ring * 0.14;
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float _pMask = computePuddleMask(vRoadWorldPos.xz, vRoadUv.x);
        // Realistic darker wet asphalt + deeper darkened puddle beds
        float _wetDark = mix(1.0, 0.58, clamp(uRoadWetness, 0.0, 1.0));
        float _poolDark = mix(_wetDark, 0.36, _pMask * uPuddleStrength);
        diffuseColor.rgb *= _poolDark;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.04, _pMask * uPuddleStrength);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `
        if (_pMask > 0.01 && uPuddleStrength > 0.001) {
          vec3 _viewVec = normalize(cameraPosition - vRoadWorldPos);
          vec3 _pNrm = vec3(0.0, 1.0, 0.0);
          if (uPuddleRipples > 0.5 && uRainAmount > 0.06) {
            vec2 _r1 = puddleRippleNormal(vRoadWorldPos.xz, uPuddleTime);
            vec2 _r2 = puddleRippleNormal(vRoadWorldPos.xz * 1.37 + vec2(7.1, -3.4), uPuddleTime * 1.12);
            _pNrm = normalize(vec3((_r1.x + _r2.x) * uRainAmount, 1.0, (_r1.y + _r2.y) * uRainAmount));
          }
          vec3 _refl = reflect(-_viewVec, _pNrm);
          float _skyH = pow(clamp(_refl.y, 0.0, 1.0), 0.48);
          vec3 _skyRefl = mix(uSkyHorizonCol, uSkyTopCol, _skyH);
          // Subtle soft cloud breakup inside sky reflection
          float _cloudN = puddleNoise(_refl.xz * 3.2 / max(_refl.y + 0.35, 0.35) + vec2(uPuddleTime * 0.012, 0.0));
          _skyRefl = mix(_skyRefl, uSkyHorizonCol * 1.12, smoothstep(0.55, 0.85, _cloudN) * 0.24);

          vec3 _sDir = normalize(uPuddleSunDir);
          float _sunSpec = pow(max(dot(_refl, _sDir), 0.0), 48.0) * 0.85 * uPuddleSunInt;
          float _fresnel = 0.14 + 0.86 * pow(clamp(1.0 - max(dot(_viewVec, _pNrm), 0.0), 0.0, 1.0), 3.6);
          float _reflAmt = _pMask * uPuddleStrength * _fresnel * 0.88;

          outgoingLight = mix(outgoingLight, _skyRefl + uPuddleSunCol * _sunSpec, clamp(_reflAmt, 0.0, 0.86));
        }
        #include <opaque_fragment>`,
      );
  };
}

/**
 * Builds a majestic 360° distant mountain silhouette ring beyond the streamed terrain chunks
 * so every vista ends in natural layered alpine mountain ranges instead of an empty void.
 */
function buildDistantMountainRing(snowUniform: { value: number }): THREE.Mesh {
  const radialSegs = 144;
  const ringSegs = 9;
  const innerR = 1480;
  const outerR = 5200;

  const stride = radialSegs + 1;
  const vertCount = (ringSegs + 1) * stride;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const toLinear = (c: number) => Math.pow(clamp(c, 0, 1), 2.2);

  for (let ir = 0; ir <= ringSegs; ir++) {
    const frac = ir / ringSegs;
    const r = lerp(innerR, outerR, frac);
    for (let ia = 0; ia <= radialSegs; ia++) {
      const angle = (ia / radialSegs) * Math.PI * 2;
      const wx = Math.cos(angle) * r;
      const wz = Math.sin(angle) * r;

      const ridge = ridgeNoise2D(wx * 0.0008 + 2.3, wz * 0.0008 - 1.1, 4, 881);
      const pasture = ridgeNoise2D(wx * 0.0024 - 0.5, wz * 0.0024 + 1.4, 2, 317);
      // Smooth rolling countryside hills & misty distant alpine ridges (zero harsh spikes!)
      let y = -28;
      if (ir === 1) {
        y = -8;
      } else if (ir > 1) {
        const mFrac = (ir - 1) / (ringSegs - 1);
        const env = Math.sin(mFrac * Math.PI);
        y = -4 + env * (105 + ridge * 215);
      }

      const idx = ir * stride + ia;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = wz;

      // Sunlit patchwork countryside hills blending into distant blue-green woodland ridges
      const hillMix = clamp((y - 24) / 72, 0, 1);
      const crestMix = clamp((y - 115) / 85, 0, 1);
      let cr = lerp(0.36, 0.44, pasture);
      let cg = lerp(0.50, 0.56, pasture);
      let cb = lerp(0.28, 0.35, pasture);

      // Deeper forested hillside belts
      cr = lerp(cr, 0.24, hillMix * 0.65);
      cg = lerp(cg, 0.39, hillMix * 0.65);
      cb = lerp(cb, 0.25, hillMix * 0.55);

      // Soft misty blue-grey distant alpine crests
      cr = lerp(cr, 0.46, crestMix * 0.72);
      cg = lerp(cg, 0.54, crestMix * 0.72);
      cb = lerp(cb, 0.64, crestMix * 0.78);

      colors[idx * 3] = toLinear(cr);
      colors[idx * 3 + 1] = toLinear(cg);
      colors[idx * 3 + 2] = toLinear(cb);
    }
  }

  for (let ir = 0; ir < ringSegs; ir++) {
    for (let ia = 0; ia < radialSegs; ia++) {
      const a = ir * stride + ia;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.1,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnowAmount = snowUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uSnowAmount;`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.95), uSnowAmount * 0.55);`,
      );
  };

  return new THREE.Mesh(geo, mat);
}

/**
 * Builds Crystal Valley River flowing from the cliff waterfall down into Emerald Mirror Lake.
 */
function buildRiverAndWaterfall(
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean,
): {
  riverMesh: THREE.Mesh;
  riverMaterial: THREE.MeshPhysicalMaterial;
  waterfallMesh: THREE.Mesh;
  waterfallMist: THREE.Sprite;
} {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vIdx = 0;

  for (const river of ALL_RIVERS) {
    let distAcc = 0;
    for (let i = 0; i < river.length - 1; i++) {
      const a = river[i];
      const b = river[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const v0 = distAcc / 26;
      const v1 = (distAcc + segLen) / 26;
      distAcc += segLen;

      const aw = a.halfWidth * 1.16;
      const bw = b.halfWidth * 1.16;

      positions.push(
        a.x - a.nx * aw, a.y, a.z - a.nz * aw,
        a.x + a.nx * aw, a.y, a.z + a.nz * aw,
        b.x - b.nx * bw, b.y, b.z - b.nz * bw,
        b.x + b.nx * bw, b.y, b.z + b.nz * bw,
      );
      uvs.push(0, v0, 1, v0, 0, v1, 1, v1);
      indices.push(vIdx, vIdx + 1, vIdx + 2, vIdx + 1, vIdx + 3, vIdx + 2);
      vIdx += 4;
    }
  }

  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  riverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  riverGeo.setIndex(indices);
  riverGeo.computeVertexNormals();

  const riverMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x1b6ca0,
    roughness: 0.1,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.85,
    normalMap: textures.waterNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    transparent: true,
    opacity: 0.88,
  });

  const riverMesh = new THREE.Mesh(riverGeo, riverMaterial);
  riverMesh.receiveShadow = !isSoftwareGl;

  // Cascading foaming waterfall sheet down cliff face
  const wfHeight = WATERFALL.topY - WATERFALL.bottomY;
  const wfGeo = new THREE.PlaneGeometry(WATERFALL.width, wfHeight + 1.5, 4, 8);
  const wfMat = new THREE.MeshStandardMaterial({
    color: 0xdff4ff,
    emissive: 0x7cb9e0,
    emissiveIntensity: 0.25,
    normalMap: textures.waterNormal,
    roughness: 0.2,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });
  const waterfallMesh = new THREE.Mesh(wfGeo, wfMat);
  waterfallMesh.position.set(
    WATERFALL.x,
    WATERFALL.bottomY + wfHeight * 0.5,
    WATERFALL.z,
  );
  waterfallMesh.rotation.y = WATERFALL.yaw;
  waterfallMesh.rotation.x = -0.18;

  // Soft misty spray plume at waterfall base
  const mistMat = new THREE.SpriteMaterial({
    map: textures.cloudPuff,
    color: 0xeef8ff,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const waterfallMist = new THREE.Sprite(mistMat);
  waterfallMist.position.set(WATERFALL.x, WATERFALL.bottomY + 2.0, WATERFALL.z);
  waterfallMist.scale.set(28, 16, 1);

  return { riverMesh, riverMaterial, waterfallMesh, waterfallMist };
}

function buildRoadAndBridgeMeshes(
  roadMaterial: THREE.MeshStandardMaterial,
  bridgeMaterial: THREE.MeshStandardMaterial,
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean,
): { roadMesh: THREE.Mesh; bridgeGroup: THREE.Group } {
  const n = ROAD_SAMPLES.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const bridgePositions: number[] = [];
  const bridgeUvs: number[] = [];
  const bridgeIndices: number[] = [];

  const bridgeGroup = new THREE.Group();
  const timberMat = new THREE.MeshStandardMaterial({
    map: textures.woodFenceMap,
    color: 0x9e8c72,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.14,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x7a7d7f,
    roughness: 0.92,
    metalness: 0.04,
    envMapIntensity: 0.15,
  });
  const fenceRailMat = new THREE.MeshStandardMaterial({
    map: textures.woodFenceMap,
    color: 0xa49276,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.14,
  });
  const metalGuardrailMat = new THREE.MeshStandardMaterial({
    map: textures.metalGuardrailMap,
    color: 0xd5dde6,
    roughness: 0.36,
    metalness: 0.78,
    envMapIntensity: 0.65,
  });
  const metalPostMat = new THREE.MeshStandardMaterial({
    color: 0x626c76,
    roughness: 0.52,
    metalness: 0.68,
    envMapIntensity: 0.4,
  });
  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.95,
    roughness: 0.25,
  });
  const concreteBarrierMat = new THREE.MeshStandardMaterial({
    map: textures.concreteBarrierMap,
    color: 0xc2c5c0,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.18,
  });
  const shoulderMat = new THREE.MeshStandardMaterial({
    map: textures.terrainGrassMap,
    bumpMap: textures.terrainDetailBump,
    bumpScale: 0.35,
    color: 0x92a462,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.1,
  });

  const shoulderPositions: number[] = [];
  const shoulderUvs: number[] = [];
  const shoulderIndices: number[] = [];
  let shoulderVertIdx = 0;

  let distAcc = 0;
  let roadVertIdx = 0;
  let bridgeVertIdx = 0;

  const postMatrices: THREE.Matrix4[] = [];
  const railMatrices: THREE.Matrix4[] = [];
  const metalBeamMatrices: THREE.Matrix4[] = [];
  const metalPostMatrices: THREE.Matrix4[] = [];
  const reflectorMatrices: THREE.Matrix4[] = [];
  const concreteBaseMatrices: THREE.Matrix4[] = [];
  const concreteCapMatrices: THREE.Matrix4[] = [];
  const bridgePillarMatrices: THREE.Matrix4[] = [];
  const bridgeRailMatrices: THREE.Matrix4[] = [];
  const bridgeTopRailMatrices: THREE.Matrix4[] = [];
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < n; i++) {
    const a = ROAD_SAMPLES[i];
    const b = ROAD_SAMPLES[(i + 1) % n];
    const segLenXZ = Math.hypot(b.x - a.x, b.z - a.z);
    const segLen3D = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const segPitch = -Math.atan2(b.y - a.y, segLenXZ || 1);
    const v0 = distAcc / 14;
    const v1 = (distAcc + segLenXZ) / 14;
    distAcc += segLenXZ;

    const hw = ROAD_HALF_WIDTH + 0.55;
    const outerHw = hw + 3.4;
    const yLift = 0.05;

    const alx = a.x - a.nx * hw;
    const alz = a.z - a.nz * hw;
    const arx = a.x + a.nx * hw;
    const arz = a.z + a.nz * hw;

    const blx = b.x - b.nx * hw;
    const blz = b.z - b.nz * hw;
    const brx = b.x + b.nx * hw;
    const brz = b.z + b.nz * hw;

    const segYaw = Math.atan2(b.x - a.x, b.z - a.z);
    const avgNx = (a.nx + b.nx) * 0.5;
    const avgNz = (a.nz + b.nz) * 0.5;
    const baseY = (a.y + b.y) * 0.5;

    if (a.isBridge || b.isBridge) {
      bridgePositions.push(
        alx, a.y + yLift, alz,
        arx, a.y + yLift, arz,
        blx, b.y + yLift, blz,
        brx, b.y + yLift, brz,
      );
      bridgeUvs.push(0, v0, 1, v0, 0, v1, 1, v1);
      bridgeIndices.push(
        bridgeVertIdx, bridgeVertIdx + 1, bridgeVertIdx + 2,
        bridgeVertIdx + 1, bridgeVertIdx + 3, bridgeVertIdx + 2,
      );
      bridgeVertIdx += 4;

      // Reinforced concrete-and-steel bridge parapet walls + piers
      _e.set(segPitch, segYaw, 0, 'YXZ');
      _q.setFromEuler(_e);
      for (const side of [-1, 1]) {
        const mx = (a.x + b.x) * 0.5 + avgNx * side * (ROAD_HALF_WIDTH + 0.34);
        const mz = (a.z + b.z) * 0.5 + avgNz * side * (ROAD_HALF_WIDTH + 0.34);
        // Solid concrete parapet lower wall
        _m.compose(_v.set(mx, baseY + 0.52, mz), _q, _s.set(0.32, 0.88, segLen3D + 0.35));
        bridgeRailMatrices.push(_m.clone());
        // Steel top handrail bar
        _m.compose(_v.set(mx, baseY + 1.08, mz), _q, _s.set(0.14, 0.14, segLen3D + 0.35));
        bridgeTopRailMatrices.push(_m.clone());
      }
      if (i % 3 === 0) {
        _e.set(0, segYaw, 0, 'YXZ');
        _q.setFromEuler(_e);
        for (const side of [-1, 1]) {
          const px = a.x + a.nx * side * (ROAD_HALF_WIDTH - 0.55);
          const pz = a.z + a.nz * side * (ROAD_HALF_WIDTH - 0.55);
          _m.compose(_v.set(px, a.y - 6.5, pz), _q, _s.set(1.2, 13, 1.2));
          bridgePillarMatrices.push(_m.clone());
        }
      }
    } else {
      positions.push(
        alx, a.y + yLift, alz,
        arx, a.y + yLift, arz,
        blx, b.y + yLift, blz,
        brx, b.y + yLift, brz,
      );
      uvs.push(0, v0, 1, v0, 0, v1, 1, v1);
      indices.push(
        roadVertIdx, roadVertIdx + 1, roadVertIdx + 2,
        roadVertIdx + 1, roadVertIdx + 3, roadVertIdx + 2,
      );
      roadVertIdx += 4;

      // Sloped grassy shoulders anchoring the highway seamlessly down into carved terrain
      const alOutX = a.x - a.nx * outerHw;
      const alOutZ = a.z - a.nz * outerHw;
      const blOutX = b.x - b.nx * outerHw;
      const blOutZ = b.z - b.nz * outerHw;
      shoulderPositions.push(
        alOutX, a.y - 0.72, alOutZ,
        alx, a.y + yLift - 0.02, alz,
        blOutX, b.y - 0.72, blOutZ,
        blx, b.y + yLift - 0.02, blz,
      );
      shoulderUvs.push(0, v0 * 0.45, 0.35, v0 * 0.45, 0, v1 * 0.45, 0.35, v1 * 0.45);
      shoulderIndices.push(
        shoulderVertIdx, shoulderVertIdx + 1, shoulderVertIdx + 2,
        shoulderVertIdx + 1, shoulderVertIdx + 3, shoulderVertIdx + 2,
      );
      shoulderVertIdx += 4;

      const arOutX = a.x + a.nx * outerHw;
      const arOutZ = a.z + a.nz * outerHw;
      const brOutX = b.x + b.nx * outerHw;
      const brOutZ = b.z + b.nz * outerHw;
      shoulderPositions.push(
        arx, a.y + yLift - 0.02, arz,
        arOutX, a.y - 0.72, arOutZ,
        brx, b.y + yLift - 0.02, brz,
        brOutX, b.y - 0.72, brOutZ,
      );
      shoulderUvs.push(0, v0 * 0.45, 0.35, v0 * 0.45, 0, v1 * 0.45, 0.35, v1 * 0.45);
      shoulderIndices.push(
        shoulderVertIdx, shoulderVertIdx + 1, shoulderVertIdx + 2,
        shoulderVertIdx + 1, shoulderVertIdx + 3, shoulderVertIdx + 2,
      );
      shoulderVertIdx += 4;

      // Build continuous roadside barriers matching the exact physics BarrierType on each side!
      const sideSpecs: Array<{ side: -1 | 1; type: typeof a.leftBarrier }> = [
        { side: -1, type: a.leftBarrier },
        { side: 1, type: a.rightBarrier },
      ];

      for (const { side, type } of sideSpecs) {
        if (type === 'none' || type === 'bridge_rail') continue;

        const mx = (a.x + b.x) * 0.5 + avgNx * side * BARRIER_OFFSET;
        const mz = (a.z + b.z) * 0.5 + avgNz * side * BARRIER_OFFSET;

        if (type === 'timber_fence') {
          _e.set(segPitch, segYaw, 0, 'YXZ');
          _q.setFromEuler(_e);
          // Upper & lower rustic weathered timber rails
          _m.compose(_v.set(mx, baseY + 0.94, mz), _q, _s.set(0.09, 0.19, segLen3D + 0.42));
          railMatrices.push(_m.clone());
          _m.compose(_v.set(mx, baseY + 0.48, mz), _q, _s.set(0.09, 0.19, segLen3D + 0.42));
          railMatrices.push(_m.clone());

          // Sturdy timber post
          _e.set(0, segYaw, 0, 'YXZ');
          _q.setFromEuler(_e);
          _m.compose(
            _v.set(
              a.x + a.nx * side * (BARRIER_OFFSET + 0.06),
              a.y + 0.52,
              a.z + a.nz * side * (BARRIER_OFFSET + 0.06),
            ),
            _q,
            _s.set(0.18, 1.28, 0.18),
          );
          postMatrices.push(_m.clone());
        } else if (type === 'metal_guardrail') {
          _e.set(segPitch, segYaw, 0, 'YXZ');
          _q.setFromEuler(_e);
          // Corrugated galvanized W-beam highway rail
          _m.compose(_v.set(mx, baseY + 0.72, mz), _q, _s.set(0.14, 0.34, segLen3D + 0.44));
          metalBeamMatrices.push(_m.clone());

          // Steel I-beam support post + roadside chevron reflector every 2 segments
          _e.set(0, segYaw, 0, 'YXZ');
          _q.setFromEuler(_e);
          _m.compose(
            _v.set(
              a.x + a.nx * side * (BARRIER_OFFSET + 0.11),
              a.y + 0.42,
              a.z + a.nz * side * (BARRIER_OFFSET + 0.11),
            ),
            _q,
            _s.set(0.11, 1.05, 0.13),
          );
          metalPostMatrices.push(_m.clone());

          if (i % 2 === 0) {
            _m.compose(
              _v.set(
                a.x + a.nx * side * (BARRIER_OFFSET - 0.09),
                a.y + 0.94,
                a.z + a.nz * side * (BARRIER_OFFSET - 0.09),
              ),
              _q,
              _s.set(0.05, 0.14, 0.09),
            );
            reflectorMatrices.push(_m.clone());
          }
        } else if (type === 'concrete_wall') {
          _e.set(segPitch, segYaw, 0, 'YXZ');
          _q.setFromEuler(_e);
          // Solid sloped Jersey concrete mountain safety barrier (wide base + tapered top cap)
          _m.compose(_v.set(mx, baseY + 0.34, mz), _q, _s.set(0.56, 0.68, segLen3D + 0.46));
          concreteBaseMatrices.push(_m.clone());
          _m.compose(_v.set(mx, baseY + 0.84, mz), _q, _s.set(0.32, 0.42, segLen3D + 0.46));
          concreteCapMatrices.push(_m.clone());

          if (i % 3 === 0) {
            _e.set(0, segYaw, 0, 'YXZ');
            _q.setFromEuler(_e);
            _m.compose(
              _v.set(
                a.x + a.nx * side * (BARRIER_OFFSET - 0.18),
                a.y + 1.08,
                a.z + a.nz * side * (BARRIER_OFFSET - 0.18),
              ),
              _q,
              _s.set(0.06, 0.13, 0.11),
            );
            reflectorMatrices.push(_m.clone());
          }
        }
      }
    }
  }

  if (shoulderPositions.length > 0) {
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.Float32BufferAttribute(shoulderPositions, 3));
    sGeo.setAttribute('uv', new THREE.Float32BufferAttribute(shoulderUvs, 2));
    sGeo.setIndex(shoulderIndices);
    sGeo.computeVertexNormals();
    const sMesh = new THREE.Mesh(sGeo, shoulderMat);
    sMesh.receiveShadow = !isSoftwareGl;
    bridgeGroup.add(sMesh);
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  roadGeo.setIndex(indices);
  roadGeo.computeVertexNormals();
  const roadMesh = new THREE.Mesh(roadGeo, roadMaterial);

  if (bridgePositions.length > 0) {
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bridgePositions, 3));
    bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bridgeUvs, 2));
    bGeo.setIndex(bridgeIndices);
    bGeo.computeVertexNormals();
    const bDeck = new THREE.Mesh(bGeo, bridgeMaterial);
    bDeck.receiveShadow = !isSoftwareGl;
    bridgeGroup.add(bDeck);
  }

  const addInstancedBoxes = (matrices: THREE.Matrix4[], mat: THREE.Material, castShadow = true) => {
    if (matrices.length === 0) return;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = !isSoftwareGl && castShadow;
    mesh.receiveShadow = !isSoftwareGl;
    bridgeGroup.add(mesh);
  };

  addInstancedBoxes(bridgeRailMatrices, concreteBarrierMat);
  addInstancedBoxes(bridgeTopRailMatrices, metalGuardrailMat);
  addInstancedBoxes(bridgePillarMatrices, stoneMat);
  addInstancedBoxes(railMatrices, fenceRailMat);
  addInstancedBoxes(postMatrices, timberMat);
  addInstancedBoxes(metalBeamMatrices, metalGuardrailMat);
  addInstancedBoxes(metalPostMatrices, metalPostMat);
  addInstancedBoxes(reflectorMatrices, reflectorMat, false);
  addInstancedBoxes(concreteBaseMatrices, concreteBarrierMat);
  addInstancedBoxes(concreteCapMatrices, concreteBarrierMat);

  return { roadMesh, bridgeGroup };
}

/**
 * Peaceful flock of soaring valley birds circling lazily over lakes and hills.
 */
function buildSkyBirds(count: number): { group: THREE.Group; update: (elapsed: number) => void } {
  const group = new THREE.Group();
  const wingGeo = new THREE.PlaneGeometry(1.15, 0.34);
  wingGeo.translate(0.575, 0, 0);
  const birdMat = new THREE.MeshBasicMaterial({
    color: 0x1e2530,
    side: THREE.DoubleSide,
  });

  const leftWings = new THREE.InstancedMesh(wingGeo, birdMat, count);
  const rightWings = new THREE.InstancedMesh(wingGeo, birdMat, count);
  group.add(leftWings, rightWings);

  const rand = mulberry32(81921);
  const birds = Array.from({ length: count }, (_, i) => {
    const lake = LAKES[i % LAKES.length];
    return {
      cx: lake.x + (rand() - 0.5) * 320,
      cz: lake.z + (rand() - 0.5) * 320,
      radius: 90 + rand() * 240,
      altitude: 62 + rand() * 95,
      speed: (0.08 + rand() * 0.09) * (rand() > 0.5 ? 1 : -1),
      phase: rand() * Math.PI * 2,
      flapFreq: 4.5 + rand() * 2.5,
      scale: 0.75 + rand() * 0.6,
    };
  });

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  const update = (elapsed: number) => {
    for (let i = 0; i < count; i++) {
      const b = birds[i];
      const ang = b.phase + elapsed * b.speed;
      const x = b.cx + Math.cos(ang) * b.radius;
      const z = b.cz + Math.sin(ang) * b.radius;
      const y = b.altitude + Math.sin(elapsed * 0.55 + b.phase) * 5.5;
      const heading = Math.atan2(-Math.sin(ang) * b.speed, Math.cos(ang) * b.speed);
      const flap = Math.sin(elapsed * b.flapFreq + b.phase) * 0.52;

      pos.set(x, y, z);
      scl.setScalar(b.scale);

      e.set(0, heading, flap, 'YXZ');
      q.setFromEuler(e);
      m.compose(pos, q, scl);
      leftWings.setMatrixAt(i, m);

      e.set(0, heading + Math.PI, flap, 'YXZ');
      q.setFromEuler(e);
      m.compose(pos, q, scl);
      rightWings.setMatrixAt(i, m);
    }
    leftWings.instanceMatrix.needsUpdate = true;
    rightWings.instanceMatrix.needsUpdate = true;
  };

  update(0);
  return { group, update };
}

/**
 * Pooled 3D water spray & droplet particle emitter triggered when tires splash shoreline water.
 */
function buildWaterSplashSystem(maxParticles: number): {
  mesh: THREE.InstancedMesh;
  emit: (x: number, y: number, z: number, intensity: number, vx: number, vz: number) => void;
  update: (dt: number) => void;
} {
  const geo = new THREE.IcosahedronGeometry(0.24, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xe6f4ff,
    emissive: 0x93c5fd,
    emissiveIntensity: 0.25,
    roughness: 0.35,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, maxParticles);
  mesh.frustumCulled = false;

  const particles = Array.from({ length: maxParticles }, () => ({
    active: false,
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 0.6,
    baseScale: 0.5,
  }));

  let cursor = 0;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  // Hide all instances initially
  m.compose(pos.set(0, -999, 0), q, scl.set(0.0001, 0.0001, 0.0001));
  for (let i = 0; i < maxParticles; i++) {
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;

  const emit = (x: number, y: number, z: number, intensity: number, vx: number, vz: number) => {
    const spawnCount = Math.max(1, Math.round(intensity * 6));
    for (let k = 0; k < spawnCount; k++) {
      const p = particles[cursor];
      cursor = (cursor + 1) % maxParticles;
      const spread = 1.6 + Math.random() * 2.4;
      const ang = Math.random() * Math.PI * 2;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 1.9;
      p.y = y + 0.15 + Math.random() * 0.25;
      p.z = z + (Math.random() - 0.5) * 1.9;
      p.vx = vx * 0.35 + Math.cos(ang) * spread * (0.6 + intensity);
      p.vy = 2.4 + Math.random() * 3.8 * (0.5 + intensity);
      p.vz = vz * 0.35 + Math.sin(ang) * spread * (0.6 + intensity);
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.38;
      p.baseScale = 0.55 + Math.random() * 0.95 * (0.6 + intensity * 0.6);
    }
  };

  const update = (dt: number) => {
    let anyActive = false;
    for (let i = 0; i < maxParticles; i++) {
      const p = particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        m.compose(pos.set(0, -999, 0), q, scl.set(0.0001, 0.0001, 0.0001));
        mesh.setMatrixAt(i, m);
        anyActive = true;
        continue;
      }
      p.vy -= 9.4 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.life / p.maxLife;
      const s = p.baseScale * (0.55 + t * 1.25) * (1 - t * 0.75);
      m.compose(pos.set(p.x, p.y, p.z), q, scl.set(s, s * 0.85, s));
      mesh.setMatrixAt(i, m);
      anyActive = true;
    }
    if (anyActive) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  return { mesh, emit, update };
}

function buildGarageShowroom(
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean,
): { garageGroup: THREE.Group; garagePlinth: THREE.Mesh } {
  const garageGroup = new THREE.Group();
  garageGroup.position.copy(GARAGE_ORIGIN);
  garageGroup.visible = false;

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(24, 48),
    new THREE.MeshStandardMaterial({
      map: textures.garageFloorMap,
      roughness: 0.26,
      metalness: 0.22,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = !isSoftwareGl;
  garageGroup.add(floor);

  const garagePlinth = new THREE.Mesh(
    new THREE.CylinderGeometry(3.85, 4.15, 0.16, 48),
    new THREE.MeshStandardMaterial({
      color: 0x202630,
      roughness: 0.24,
      metalness: 0.45,
    }),
  );
  garagePlinth.position.y = -0.08;
  garagePlinth.receiveShadow = !isSoftwareGl;
  garageGroup.add(garagePlinth);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(3.92, 0.025, 10, 64),
    new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.02;
  garageGroup.add(ring);

  const backdrop = new THREE.Mesh(
    new THREE.CylinderGeometry(18, 18, 11, 36, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0x10141b,
      roughness: 0.85,
      metalness: 0.1,
      side: THREE.BackSide,
    }),
  );
  backdrop.position.y = 5.5;
  garageGroup.add(backdrop);

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xf0f6ff,
    emissiveIntensity: 2.2,
  });
  for (let i = -2; i <= 2; i++) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 7.6), ledMat);
    strip.position.set(i * 1.45, 5.2, 0);
    garageGroup.add(strip);
  }

  const keyLight = new THREE.DirectionalLight(0xfff7eb, 2.2);
  keyLight.position.set(6, 9, 7);
  keyLight.target.position.copy(GARAGE_ORIGIN);
  keyLight.castShadow = !isSoftwareGl;
  garageGroup.add(keyLight, keyLight.target);

  const rimLight = new THREE.DirectionalLight(0x9cc8ff, 1.4);
  rimLight.position.set(-7, 5, -6);
  rimLight.target.position.copy(GARAGE_ORIGIN);
  garageGroup.add(rimLight, rimLight.target);

  const fillPoint = new THREE.PointLight(0xffffff, 18, 22, 1.6);
  fillPoint.position.set(0, 4.6, 0);
  garageGroup.add(fillPoint);

  return { garageGroup, garagePlinth };
}
