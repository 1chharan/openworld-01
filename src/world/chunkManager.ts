import * as THREE from 'three';
import { ObstacleCollider } from '../physics/vehiclePhysics';
import { DensityLevel } from '../types/game';
import { clamp, fbm2D, lerp, mulberry32, smoothstep } from './noise';
import {
  findClosestRiverPoint,
  findClosestRoadPoint,
  LAKES,
  ROAD_HALF_WIDTH,
} from './roadNetwork';
import { getForestClusterDensity, getNaturalTerrainHeight, getTerrainColorAt } from './terrain';

export const CHUNK_SIZE = 240;
export const CHUNK_GRID_HALF = 13; // -13..+13 => 27x27 chunks = 6,480m x 6,480m streamed world

const DENSITY_RATIO: Record<DensityLevel, number> = {
  low: 0.38,
  medium: 0.65,
  high: 0.88,
  ultra: 1.0,
};

interface SharedVegAssets {
  pineTrunkGeo: THREE.BufferGeometry;
  pineTier1Geo: THREE.BufferGeometry;
  pineTier2Geo: THREE.BufferGeometry;
  pineTier3Geo: THREE.BufferGeometry;
  oakTrunkGeo: THREE.BufferGeometry;
  oakCrownAGeo: THREE.BufferGeometry;
  oakCrownBGeo: THREE.BufferGeometry;
  oakCrownCGeo: THREE.BufferGeometry;
  birchTrunkGeo: THREE.BufferGeometry;
  birchCrownGeo: THREE.BufferGeometry;
  bushGeo: THREE.BufferGeometry;
  rockGeo: THREE.BufferGeometry;
  grassGeo: THREE.BufferGeometry;
  flowerGeo: THREE.BufferGeometry;

  trunkMat: THREE.MeshStandardMaterial;
  birchBarkMat: THREE.MeshStandardMaterial;
  pineMat: THREE.MeshStandardMaterial;
  oakMat: THREE.MeshStandardMaterial;
  birchLeafMat: THREE.MeshStandardMaterial;
  bushMat: THREE.MeshStandardMaterial;
  rockMat: THREE.MeshStandardMaterial;
  grassMat: THREE.MeshStandardMaterial;
  flowerMat: THREE.MeshStandardMaterial;
}

interface StreamedChunk {
  key: string;
  cx: number;
  cz: number;
  lod: 0 | 1;
  group: THREE.Group;
  terrainMesh: THREE.Mesh;
  obstacles: ObstacleCollider[];
  // Dynamic instanced handles for live grass/tree density updates
  pineMeshes: THREE.InstancedMesh[];
  maxPines: number;
  oakMeshes: THREE.InstancedMesh[];
  maxOaks: number;
  birchMeshes: THREE.InstancedMesh[];
  maxBirches: number;
  bushMesh: THREE.InstancedMesh | null;
  maxBushes: number;
  grassMesh: THREE.InstancedMesh | null;
  maxGrass: number;
  flowerMesh: THREE.InstancedMesh | null;
  maxFlowers: number;
}

function hashChunkSeed(cx: number, cz: number): number {
  return ((cx * 73856093) ^ (cz * 19349663) ^ 0x5f3759df) >>> 0;
}

/**
 * Builds a lush 8-blade splayed golden meadow grass clump with root-to-tip
 * vertex shading (deep shaded olive roots blending up into sunlit wheat tips)
 * so roadside verges and hills look soft and organic instead of spiky cones.
 */
function createCrossedGrassGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vIdx = 0;

  const bladeSpecs = [
    { angle: 0.0, ox: 0.0, oz: 0.0, w: 0.28, h: 0.56, lean: 0.24 },
    { angle: Math.PI * 0.25, ox: 0.22, oz: 0.14, w: 0.26, h: 0.64, lean: -0.28 },
    { angle: Math.PI * 0.5, ox: -0.24, oz: 0.16, w: 0.27, h: 0.50, lean: 0.26 },
    { angle: Math.PI * 0.75, ox: 0.16, oz: -0.22, w: 0.25, h: 0.60, lean: -0.22 },
    { angle: Math.PI * 0.14, ox: -0.18, oz: -0.20, w: 0.26, h: 0.46, lean: 0.25 },
    { angle: Math.PI * 0.39, ox: 0.32, oz: -0.06, w: 0.24, h: 0.48, lean: 0.30 },
    { angle: Math.PI * 0.64, ox: -0.30, oz: -0.04, w: 0.24, h: 0.52, lean: -0.26 },
    { angle: Math.PI * 0.88, ox: 0.02, oz: 0.28, w: 0.25, h: 0.44, lean: 0.22 },
  ];

  for (const b of bladeSpecs) {
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    const hw = b.w * 0.5;
    const midX = b.ox + s * b.lean * 0.42;
    const midZ = b.oz - c * b.lean * 0.42;
    const tipX = b.ox + s * b.lean;
    const tipZ = b.oz - c * b.lean;

    // 2-segment gently arched grass blade (5 verts: baseL, baseR, midL, midR, tip)
    positions.push(
      b.ox - c * hw, 0, b.oz - s * hw,
      b.ox + c * hw, 0, b.oz + s * hw,
      midX - c * hw * 0.65, b.h * 0.56, midZ - s * hw * 0.65,
      midX + c * hw * 0.65, b.h * 0.56, midZ + s * hw * 0.65,
      tipX, b.h, tipZ,
    );
    for (let k = 0; k < 5; k++) {
      normals.push(0, 1, 0);
    }
    // Root-to-tip ambient occlusion & warm golden tip highlight (multiplied by instanceColor)
    colors.push(
      0.48, 0.52, 0.38,
      0.48, 0.52, 0.38,
      0.86, 0.88, 0.72,
      0.86, 0.88, 0.72,
      1.18, 1.14, 0.92,
    );
    indices.push(
      vIdx, vIdx + 1, vIdx + 2,
      vIdx + 1, vIdx + 3, vIdx + 2,
      vIdx + 2, vIdx + 3, vIdx + 4,
    );
    vIdx += 5;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Sculpts an organic leafy foliage bough with multi-frequency bumpy silhouette
 * and sunlit-top / shaded-underside vertex colors so broadleaf trees read as
 * lush dappled woodland canopies rather than smooth rounded spheres.
 */
function sculptLeafyCrown(
  radius: number,
  sx: number,
  sy: number,
  sz: number,
  ox: number,
  oy: number,
  oz: number,
  seed: number,
): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(radius, 1);
  const pos = base.attributes.position;
  const minY = -radius * sy * 1.15;
  const maxY = radius * sy * 1.15;

  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;

    // Organic leafy cluster bumps
    const wave =
      Math.sin(nx * 4.2 + seed) * Math.cos(nz * 3.8 - seed * 0.7) * 0.18 +
      Math.sin(ny * 5.4 + nx * 3.1 + seed * 1.3) * 0.11;
    const bump = 1 + wave;

    const px = x * sx * bump;
    const py = y * sy * bump;
    const pz = z * sz * bump;
    pos.setXYZ(i, px + ox, py + oy, pz + oz);

    // Sunlit warm olive crown top -> deep shaded forest green canopy underside
    const hT = clamp((py - minY) / (maxY - minY), 0, 1);
    const dapple = 0.92 + 0.12 * Math.sin(nx * 6.5 + nz * 5.2 + seed);
    colors[i * 3] = lerp(0.46, 1.16, hT) * dapple;
    colors[i * 3 + 1] = lerp(0.54, 1.12, hT) * dapple;
    colors[i * 3 + 2] = lerp(0.44, 0.92, hT) * dapple;
  }

  base.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  base.computeVertexNormals();
  return base;
}

/**
 * Builds a seamless terrain chunk geometry with edge-matched vertices + subtle downward border skirt
 * so adjacent LOD0 and LOD1 chunks NEVER show hairline gaps or cracks!
 */
function buildChunkTerrainGeometry(cx: number, cz: number, segments: number): THREE.BufferGeometry {
  const minX = cx * CHUNK_SIZE - CHUNK_SIZE * 0.5;
  const minZ = cz * CHUNK_SIZE - CHUNK_SIZE * 0.5;
  const stride = segments + 1;
  const gridVerts = stride * stride;

  // Main surface vertices + 4-edge skirt vertices (prevents LOD seam cracks)
  const skirtVerts = stride * 4;
  const totalVerts = gridVerts + skirtVerts;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);

  const step = CHUNK_SIZE / segments;

  // 1. Sample exact continuous world elevation on grid
  for (let iz = 0; iz <= segments; iz++) {
    for (let ix = 0; ix <= segments; ix++) {
      const idx = iz * stride + ix;
      const wx = minX + ix * step;
      const wz = minZ + iz * step;
      const wy = getNaturalTerrainHeight(wx, wz);

      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;

      uvs[idx * 2] = wx / 180;
      uvs[idx * 2 + 1] = wz / 180;
    }
  }

  // 2. Compute smooth world-consistent analytical normals (so chunk boundaries shade seamlessly!)
  const eps = 2.0;
  for (let i = 0; i < gridVerts; i++) {
    const wx = positions[i * 3];
    const wy = positions[i * 3 + 1];
    const wz = positions[i * 3 + 2];

    const hL = getNaturalTerrainHeight(wx - eps, wz);
    const hR = getNaturalTerrainHeight(wx + eps, wz);
    const hD = getNaturalTerrainHeight(wx, wz - eps);
    const hU = getNaturalTerrainHeight(wx, wz + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    const unx = nx / len;
    const uny = ny / len;
    const unz = nz / len;

    normals[i * 3] = unx;
    normals[i * 3 + 1] = uny;
    normals[i * 3 + 2] = unz;

    const slope = 1 - clamp(uny, 0, 1);
    const [r, g, b] = getTerrainColorAt(wx, wz, wy, slope);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }

  const indices: number[] = [];
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // 3. Add downward seam-hiding skirt along all 4 chunk borders
  let sOffset = gridVerts;
  const skirtDepth = 4.2;
  const addSkirtEdge = (edgeIndices: number[], reverse: boolean) => {
    for (let k = 0; k < edgeIndices.length; k++) {
      const src = edgeIndices[k];
      const dst = sOffset + k;
      positions[dst * 3] = positions[src * 3];
      positions[dst * 3 + 1] = positions[src * 3 + 1] - skirtDepth;
      positions[dst * 3 + 2] = positions[src * 3 + 2];
      uvs[dst * 2] = uvs[src * 2];
      uvs[dst * 2 + 1] = uvs[src * 2 + 1];
      normals[dst * 3] = normals[src * 3];
      normals[dst * 3 + 1] = normals[src * 3 + 1];
      normals[dst * 3 + 2] = normals[src * 3 + 2];
      colors[dst * 3] = colors[src * 3];
      colors[dst * 3 + 1] = colors[src * 3 + 1];
      colors[dst * 3 + 2] = colors[src * 3 + 2];
    }
    for (let k = 0; k < edgeIndices.length - 1; k++) {
      const a = edgeIndices[k];
      const b = edgeIndices[k + 1];
      const c = sOffset + k;
      const d = sOffset + k + 1;
      if (reverse) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
    sOffset += edgeIndices.length;
  };

  const topEdge: number[] = [];
  const bottomEdge: number[] = [];
  const leftEdge: number[] = [];
  const rightEdge: number[] = [];
  for (let i = 0; i <= segments; i++) {
    topEdge.push(i);
    bottomEdge.push(segments * stride + i);
    leftEdge.push(i * stride);
    rightEdge.push(i * stride + segments);
  }
  addSkirtEdge(topEdge, true);
  addSkirtEdge(bottomEdge, false);
  addSkirtEdge(leftEdge, false);
  addSkirtEdge(rightEdge, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export class WorldChunkManager {
  public readonly root = new THREE.Group();
  private chunks = new Map<string, StreamedChunk>();
  private terrainMaterial: THREE.MeshStandardMaterial;
  private veg: SharedVegAssets;
  private isSoftwareGl: boolean;

  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private lastStreamRadius = -1;
  private grassDensity: DensityLevel = 'high';
  private treeDetail: DensityLevel = 'high';
  private cachedObstacles: ObstacleCollider[] = [];
  private obstaclesDirty = true;

  private _mat4 = new THREE.Matrix4();
  private _pos = new THREE.Vector3();
  private _quat = new THREE.Quaternion();
  private _scl = new THREE.Vector3();
  private _col = new THREE.Color();
  private _up = new THREE.Vector3(0, 1, 0);

  constructor(
    terrainMaterial: THREE.MeshStandardMaterial,
    snowUniform: { value: number },
    windTimeUniform: { value: number },
    aoUniform: { value: number },
    isSoftwareGl: boolean,
  ) {
    this.terrainMaterial = terrainMaterial;
    this.isSoftwareGl = isSoftwareGl;
    this.veg = this.createSharedVegAssets(snowUniform, windTimeUniform, aoUniform);
  }

  private createSharedVegAssets(
    snowUniform: { value: number },
    windTimeUniform: { value: number },
    aoUniform: { value: number },
  ): SharedVegAssets {
    const addNatureShaders = (
      mat: THREE.MeshStandardMaterial,
      snowStrength = 0.6,
      windAmp = 0.0,
      windFreq = 1.6,
      windMinY = 0.0,
      aoStrength = 0.0,
    ) => {
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uSnowAmount = snowUniform;
        shader.uniforms.uWindTime = windTimeUniform;
        shader.uniforms.uAoStrength = aoUniform;

        if (windAmp > 0) {
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
              uniform float uWindTime;
              varying float vLocalHeight;`,
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
              vLocalHeight = position.y;
              #ifdef USE_INSTANCING
                float wPhase = instanceMatrix[3][0] * 0.09 + instanceMatrix[3][2] * 0.07;
              #else
                float wPhase = position.x * 0.09 + position.z * 0.07;
              #endif
              float swayMask = max(0.0, position.y - ${windMinY.toFixed(2)});
              float gust = sin(uWindTime * ${windFreq.toFixed(2)} + wPhase) + 0.42 * sin(uWindTime * ${(windFreq * 1.9).toFixed(2)} + wPhase * 1.7);
              transformed.x += gust * ${windAmp.toFixed(4)} * swayMask;
              transformed.z += cos(uWindTime * ${(windFreq * 0.85).toFixed(2)} + wPhase * 1.3) * ${(windAmp * 0.65).toFixed(4)} * swayMask;`,
            );
        } else {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying float vLocalHeight;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLocalHeight = position.y;`);
        }

        const aoSnippet =
          aoStrength > 0
            ? `float aoFactor = mix(1.0, clamp(0.68 + vLocalHeight * 0.45, 0.64, 1.06), uAoStrength * ${aoStrength.toFixed(2)});
               diffuseColor.rgb *= aoFactor;`
            : '';

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform float uSnowAmount;
            uniform float uAoStrength;
            varying float vLocalHeight;`,
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            ${aoSnippet}
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.92, 0.96), uSnowAmount * ${snowStrength.toFixed(2)});`,
          );
      };
    };

    // 1. Tall Alpine Spruce / Pine (rich 3-tier conifer silhouette)
    const pineTrunkGeo = new THREE.CylinderGeometry(0.18, 0.42, 4.4, 6);
    pineTrunkGeo.translate(0, 2.2, 0);
    const pineTier1Geo = new THREE.ConeGeometry(2.85, 6.2, 8);
    pineTier1Geo.translate(0, 5.6, 0);
    const pineTier2Geo = new THREE.ConeGeometry(2.2, 5.4, 8);
    pineTier2Geo.translate(0, 8.9, 0);
    const pineTier3Geo = new THREE.ConeGeometry(1.4, 4.4, 7);
    pineTier3Geo.translate(0, 11.8, 0);

    // 2. Sculpted Organic Broadleaf Oak / Beech (3 irregular leafy dappled foliage boughs!)
    const oakTrunkGeo = new THREE.CylinderGeometry(0.24, 0.52, 5.2, 7);
    oakTrunkGeo.translate(0, 2.6, 0);
    const oakCrownAGeo = sculptLeafyCrown(3.65, 1.24, 0.84, 1.18, 0, 6.5, 0, 1.1);
    const oakCrownBGeo = sculptLeafyCrown(2.75, 1.16, 0.88, 1.1, 1.9, 6.1, 1.1, 2.7);
    const oakCrownCGeo = sculptLeafyCrown(2.55, 1.14, 0.92, 1.16, -1.65, 7.2, -0.95, 4.3);

    // 3. Slender Silver Birch (pale white bark tucked inside dense woods)
    const birchTrunkGeo = new THREE.CylinderGeometry(0.14, 0.28, 6.4, 6);
    birchTrunkGeo.translate(0, 3.2, 0);
    const birchCrownGeo = sculptLeafyCrown(2.35, 0.98, 1.46, 0.98, 0, 7.5, 0, 5.9);

    // 4. Natural Forest Edge Bush / Shrub
    const bushGeo = sculptLeafyCrown(1.22, 1.28, 0.74, 1.22, 0, 0.54, 0, 7.4);

    // 5. Faceted Alpine Rock / Boulder
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);

    // 6. Lush 8-Blade Sunlit Golden Meadow Grass Clump
    const grassGeo = createCrossedGrassGeometry();

    // 7. Delicate Roadside Wildflower Cluster
    const flowerGeo = new THREE.OctahedronGeometry(0.26, 0);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x352619,
      roughness: 0.95,
      envMapIntensity: 0.1,
    });
    const birchBarkMat = new THREE.MeshStandardMaterial({
      color: 0xd9d7ce,
      roughness: 0.9,
      envMapIntensity: 0.14,
    });
    const pineMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.91,
      envMapIntensity: 0.12,
      flatShading: true,
    });
    const oakMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.9,
      envMapIntensity: 0.12,
      flatShading: true,
    });
    const birchLeafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.88,
      envMapIntensity: 0.12,
      flatShading: true,
    });
    const bushMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.92,
      envMapIntensity: 0.1,
      flatShading: true,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x555b62,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.15,
    });
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.92,
      envMapIntensity: 0.1,
      side: THREE.DoubleSide,
    });
    const flowerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      envMapIntensity: 0.18,
    });

    // Living foliage wind sway & root/canopy AO contrast
    addNatureShaders(pineMat, 0.65, 0.022, 1.35, 3.2, 0.35);
    addNatureShaders(oakMat, 0.58, 0.028, 1.25, 3.8, 0.45);
    addNatureShaders(birchLeafMat, 0.55, 0.032, 1.5, 4.0, 0.42);
    addNatureShaders(bushMat, 0.62, 0.04, 1.85, 0.15, 0.48);
    addNatureShaders(rockMat, 0.68, 0.0, 1.0, 0.0, 0.25);
    addNatureShaders(grassMat, 0.72, 0.145, 2.35, 0.05, 0.62);

    return {
      pineTrunkGeo,
      pineTier1Geo,
      pineTier2Geo,
      pineTier3Geo,
      oakTrunkGeo,
      oakCrownAGeo,
      oakCrownBGeo,
      oakCrownCGeo,
      birchTrunkGeo,
      birchCrownGeo,
      bushGeo,
      rockGeo,
      grassGeo,
      flowerGeo,
      trunkMat,
      birchBarkMat,
      pineMat,
      oakMat,
      birchLeafMat,
      bushMat,
      rockMat,
      grassMat,
      flowerMat,
    };
  }

  public setVegetationDensity(grass: DensityLevel, trees: DensityLevel) {
    this.grassDensity = grass;
    this.treeDetail = trees;
    for (const chunk of this.chunks.values()) {
      this.applyDensityToChunk(chunk);
    }
  }

  private applyDensityToChunk(chunk: StreamedChunk) {
    const tRatio = DENSITY_RATIO[this.treeDetail];
    const gRatio = DENSITY_RATIO[this.grassDensity];

    const pineCount = Math.floor(chunk.maxPines * tRatio);
    for (const m of chunk.pineMeshes) m.count = pineCount;

    const oakCount = Math.floor(chunk.maxOaks * tRatio);
    for (const m of chunk.oakMeshes) m.count = oakCount;

    const birchCount = Math.floor(chunk.maxBirches * tRatio);
    for (const m of chunk.birchMeshes) m.count = birchCount;

    if (chunk.bushMesh) chunk.bushMesh.count = Math.floor(chunk.maxBushes * tRatio);
    if (chunk.grassMesh) chunk.grassMesh.count = Math.floor(chunk.maxGrass * gRatio);
    if (chunk.flowerMesh) chunk.flowerMesh.count = Math.floor(chunk.maxFlowers * gRatio);
  }

  /**
   * Streams terrain & vegetation chunks around the vehicle's current world position,
   * upgrading nearby chunks to high-detail LOD0 and cleanly unloading far chunks.
   */
  public update(carX: number, carZ: number, viewDistance: number) {
    const centerCx = Math.round(carX / CHUNK_SIZE);
    const centerCz = Math.round(carZ / CHUNK_SIZE);
    const maxRadiusChunks = this.isSoftwareGl
      ? 4
      : clamp(Math.ceil(viewDistance / CHUNK_SIZE), 4, 8);

    if (
      centerCx === this.lastCenterCx &&
      centerCz === this.lastCenterCz &&
      maxRadiusChunks === this.lastStreamRadius
    ) {
      return;
    }

    this.lastCenterCx = centerCx;
    this.lastCenterCz = centerCz;
    this.lastStreamRadius = maxRadiusChunks;

    const needed = new Map<string, { cx: number; cz: number; lod: 0 | 1 }>();

    for (let dz = -maxRadiusChunks; dz <= maxRadiusChunks; dz++) {
      for (let dx = -maxRadiusChunks; dx <= maxRadiusChunks; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        if (Math.abs(cx) > CHUNK_GRID_HALF || Math.abs(cz) > CHUNK_GRID_HALF) continue;
        const distChunks = Math.hypot(dx, dz);
        if (distChunks > maxRadiusChunks + 0.45) continue;
        const lod: 0 | 1 = distChunks <= 1.65 ? 0 : 1;
        needed.set(`${cx},${cz}`, { cx, cz, lod });
      }
    }

    // Unload chunks that moved out of viewDistance
    for (const [key, chunk] of this.chunks.entries()) {
      const req = needed.get(key);
      if (!req || req.lod !== chunk.lod) {
        this.disposeChunk(chunk);
        this.chunks.delete(key);
        this.obstaclesDirty = true;
      }
    }

    // Load missing or upgraded-LOD chunks
    for (const [key, req] of needed.entries()) {
      if (!this.chunks.has(key)) {
        const chunk = this.createChunk(req.cx, req.cz, req.lod);
        this.applyDensityToChunk(chunk);
        this.root.add(chunk.group);
        this.chunks.set(key, chunk);
        this.obstaclesDirty = true;
      }
    }
  }

  public getActiveObstacles(): ObstacleCollider[] {
    if (this.obstaclesDirty) {
      const all: ObstacleCollider[] = [];
      for (const chunk of this.chunks.values()) {
        if (chunk.lod === 0) {
          for (let i = 0; i < chunk.obstacles.length; i++) {
            all.push(chunk.obstacles[i]);
          }
        }
      }
      this.cachedObstacles = all;
      this.obstaclesDirty = false;
    }
    return this.cachedObstacles;
  }

  public getLoadedChunkCount(): number {
    return this.chunks.size;
  }

  private createChunk(cx: number, cz: number, lod: 0 | 1): StreamedChunk {
    const group = new THREE.Group();
    const segments = lod === 0 ? (this.isSoftwareGl ? 24 : 40) : this.isSoftwareGl ? 10 : 16;
    const terrainGeo = buildChunkTerrainGeometry(cx, cz, segments);
    const terrainMesh = new THREE.Mesh(terrainGeo, this.terrainMaterial);
    terrainMesh.receiveShadow = !this.isSoftwareGl;
    group.add(terrainMesh);

    const rand = mulberry32(hashChunkSeed(cx, cz));
    const minX = cx * CHUNK_SIZE - CHUNK_SIZE * 0.5;
    const minZ = cz * CHUNK_SIZE - CHUNK_SIZE * 0.5;

    const obstacles: ObstacleCollider[] = [];

    const isInWaterOrRiver = (x: number, z: number, y: number): boolean => {
      for (let i = 0; i < LAKES.length; i++) {
        const lake = LAKES[i];
        const nd = Math.hypot((x - lake.x) / (lake.rx * 1.1), (z - lake.z) / (lake.rz * 1.1));
        if (nd < 1.01 || (nd < 1.35 && y < lake.waterY + 0.55)) return true;
      }
      const inEastRiver = x > 340 && x < 1260 && z > -860 && z < 360;
      const inWestRiver = x > -1760 && x < -420 && z > -260 && z < 1160;
      if (inEastRiver || inWestRiver) {
        const riv = findClosestRiverPoint(x, z);
        if (riv.distance < riv.halfWidth + 2.8 || y < riv.waterY + 0.45) return true;
      }
      return false;
    };

    const getSlopeAt = (x: number, z: number, centerY: number): number => {
      const eps = 2.6;
      const hx = getNaturalTerrainHeight(x + eps, z) - centerY;
      const hz = getNaturalTerrainHeight(x, z + eps) - centerY;
      return Math.hypot(hx, hz) / eps;
    };

    // Determine natural vegetation counts for this chunk
    const treeBudget = lod === 0 ? (this.isSoftwareGl ? 84 : 132) : this.isSoftwareGl ? 42 : 66;
    const bushBudget = lod === 0 ? (this.isSoftwareGl ? 24 : 52) : 0;
    const rockBudget = lod === 0 ? (this.isSoftwareGl ? 7 : 14) : 4;
    const grassBudget = lod === 0 ? (this.isSoftwareGl ? 185 : 420) : 0;
    const flowerBudget = lod === 0 ? (this.isSoftwareGl ? 42 : 95) : 0;

    const pines: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
    const oaks: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
    const birches: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
    const bushes: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
    const rocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number }> = [];
    const grasses: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
    const flowers: Array<{ x: number; y: number; z: number; s: number; color: number }> = [];

    // 1. Place Dense Contiguous Woodland Copses aligned with the dark forest floor (open golden hills stay sweeping!)
    const attempts = treeBudget * 4;
    for (let i = 0; i < attempts && pines.length + oaks.length + birches.length < treeBudget; i++) {
      const x = minX + rand() * CHUNK_SIZE;
      const z = minZ + rand() * CHUNK_SIZE;

      const closest = findClosestRoadPoint(x, z);
      if (closest.distance < ROAD_HALF_WIDTH + 9.0) continue;

      const y = getNaturalTerrainHeight(x, z);
      if (y > 92 || isInWaterOrRiver(x, z, y)) continue;
      if (getSlopeAt(x, z, y) > 0.44) continue;

      const forestDensity = getForestClusterDensity(x, z);
      // Trees pack densely inside woodland clusters, with only rare solitary accent trees on open golden hills
      if (forestDensity < 0.18 && rand() > 0.025) continue;
      if (forestDensity >= 0.18 && rand() > clamp(forestDensity * 1.15, 0.25, 0.98)) continue;

      const rot = rand() * Math.PI * 2;
      const tint = rand();
      const s = 0.88 + rand() * 0.92;

      // Species mix: lush broadleaf oak/beech forests with conifers & silver birches tucked inside
      const speciesRoll = rand();
      if (speciesRoll < 0.16) {
        birches.push({ x, y: y - 0.5, z, s: s * 0.95, rot, tint });
      } else if (y > 38 || speciesRoll < 0.54) {
        pines.push({ x, y: y - 0.55, z, s, rot, tint });
      } else {
        oaks.push({ x, y: y - 0.5, z, s: s * 1.02, rot, tint });
      }

      if (lod === 0 && closest.distance < 68) {
        obstacles.push({ x, z, radius: 0.72 * s });
      }
    }

    // 2. Natural Bushes / Shrubs along woodland edges & fence lines
    for (let i = 0; i < bushBudget * 3 && bushes.length < bushBudget; i++) {
      const x = minX + rand() * CHUNK_SIZE;
      const z = minZ + rand() * CHUNK_SIZE;
      const closest = findClosestRoadPoint(x, z);
      if (closest.distance < ROAD_HALF_WIDTH + 4.5) continue;
      const y = getNaturalTerrainHeight(x, z);
      if (y > 68 || isInWaterOrRiver(x, z, y)) continue;
      if (getSlopeAt(x, z, y) > 0.28) continue;
      const forestDensity = getForestClusterDensity(x, z);
      if (forestDensity < 0.15 && closest.distance > 18 && rand() > 0.15) continue;
      bushes.push({ x, y: y - 0.35, z, s: 0.75 + rand() * 0.85, rot: rand() * Math.PI * 2, tint: rand() });
    }

    // 3. Natural Rocks & Mossy Boulders
    for (let i = 0; i < rockBudget * 2 && rocks.length < rockBudget; i++) {
      const x = minX + rand() * CHUNK_SIZE;
      const z = minZ + rand() * CHUNK_SIZE;
      const closest = findClosestRoadPoint(x, z);
      if (closest.distance < ROAD_HALF_WIDTH + 7.5) continue;
      const y = getNaturalTerrainHeight(x, z);
      if (isInWaterOrRiver(x, z, y)) continue;
      const sx = 1.1 + rand() * 2.8;
      const sy = 0.8 + rand() * 1.8;
      const sz = 1.1 + rand() * 2.6;
      rocks.push({ x, y: y - sy * 0.42, z, sx, sy, sz, rot: rand() * Math.PI * 2 });
      if (lod === 0 && closest.distance < 42) {
        obstacles.push({ x, z, radius: Math.max(sx, sz) * 0.42 });
      }
    }

    // 4. Dense Tall Golden Roadside Grass Tufts + Sunlit Hillside Grass + White Wildflower Sprays (LOD0)
    const flowerPalette = [0xffffff, 0xf8fafc, 0xfef9c3, 0xf4e48e];
    for (let i = 0; i < grassBudget * 3 && grasses.length < grassBudget; i++) {
      const x = minX + rand() * CHUNK_SIZE;
      const z = minZ + rand() * CHUNK_SIZE;
      const closest = findClosestRoadPoint(x, z);
      if (closest.distance < ROAD_HALF_WIDTH + 1.1) continue;
      // Concentrate tall golden grass heavily along road verges & wooden fences, sparser further afield
      const nearRoad = closest.distance < ROAD_HALF_WIDTH + 18;
      if (!nearRoad && rand() > 0.24) continue;
      const y = getNaturalTerrainHeight(x, z);
      if (y > 72 || isInWaterOrRiver(x, z, y)) continue;
      if (getSlopeAt(x, z, y) > 0.42) continue;
      if (getForestClusterDensity(x, z) > 0.65) continue;
      grasses.push({
        x,
        y: y - 0.08,
        z,
        s: (nearRoad ? 0.95 : 0.72) + rand() * 0.85,
        rot: rand() * Math.PI * 2,
        tint: rand(),
      });
    }
    for (let i = 0; i < flowerBudget * 3 && flowers.length < flowerBudget; i++) {
      const x = minX + rand() * CHUNK_SIZE;
      const z = minZ + rand() * CHUNK_SIZE;
      const closest = findClosestRoadPoint(x, z);
      if (closest.distance < ROAD_HALF_WIDTH + 1.6) continue;
      if (closest.distance > ROAD_HALF_WIDTH + 16 && rand() > 0.15) continue;
      const y = getNaturalTerrainHeight(x, z);
      if (y > 64 || isInWaterOrRiver(x, z, y)) continue;
      if (getSlopeAt(x, z, y) > 0.34) continue;
      flowers.push({
        x,
        y: y + 0.58 + rand() * 0.42,
        z,
        s: 0.65 + rand() * 0.65,
        color: flowerPalette[Math.floor(rand() * flowerPalette.length)],
      });
    }

    // Build InstancedMeshes sharing chunk-independent geometries & materials
    const pineMeshes: THREE.InstancedMesh[] = [];
    if (pines.length > 0) {
      const mTrunk = new THREE.InstancedMesh(this.veg.pineTrunkGeo, this.veg.trunkMat, pines.length);
      const mT1 = new THREE.InstancedMesh(this.veg.pineTier1Geo, this.veg.pineMat, pines.length);
      const mT2 = new THREE.InstancedMesh(this.veg.pineTier2Geo, this.veg.pineMat, pines.length);
      const mT3 = new THREE.InstancedMesh(this.veg.pineTier3Geo, this.veg.pineMat, pines.length);
      for (let i = 0; i < pines.length; i++) {
        const p = pines[i];
        this._quat.setFromAxisAngle(this._up, p.rot);
        this._mat4.compose(this._pos.set(p.x, p.y, p.z), this._quat, this._scl.set(p.s, p.s, p.s));
        mTrunk.setMatrixAt(i, this._mat4);
        mT1.setMatrixAt(i, this._mat4);
        mT2.setMatrixAt(i, this._mat4);
        mT3.setMatrixAt(i, this._mat4);

        // Deep realistic natural conifer emerald greens (linear-calibrated)
        this._col.setRGB(lerp(0.025, 0.055, p.tint), lerp(0.085, 0.145, p.tint), lerp(0.032, 0.055, p.tint));
        mT1.setColorAt(i, this._col);
        this._col.offsetHSL(0, 0, 0.014);
        mT2.setColorAt(i, this._col);
        this._col.offsetHSL(0, 0, 0.016);
        mT3.setColorAt(i, this._col);
      }
      for (const m of [mTrunk, mT1, mT2, mT3]) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
        m.castShadow = !this.isSoftwareGl && lod === 0 && m !== mT3;
        m.receiveShadow = !this.isSoftwareGl && lod === 0;
        group.add(m);
        pineMeshes.push(m);
      }
    }

    const oakMeshes: THREE.InstancedMesh[] = [];
    if (oaks.length > 0) {
      const mTrunk = new THREE.InstancedMesh(this.veg.oakTrunkGeo, this.veg.trunkMat, oaks.length);
      const mA = new THREE.InstancedMesh(this.veg.oakCrownAGeo, this.veg.oakMat, oaks.length);
      const mB = new THREE.InstancedMesh(this.veg.oakCrownBGeo, this.veg.oakMat, oaks.length);
      const mC = new THREE.InstancedMesh(this.veg.oakCrownCGeo, this.veg.oakMat, oaks.length);
      for (let i = 0; i < oaks.length; i++) {
        const o = oaks[i];
        this._quat.setFromAxisAngle(this._up, o.rot);
        this._mat4.compose(this._pos.set(o.x, o.y, o.z), this._quat, this._scl.set(o.s, o.s, o.s));
        mTrunk.setMatrixAt(i, this._mat4);
        mA.setMatrixAt(i, this._mat4);
        mB.setMatrixAt(i, this._mat4);
        mC.setMatrixAt(i, this._mat4);

        // Rich deep sunlit woodland forest greens
        this._col.setRGB(lerp(0.032, 0.075, o.tint), lerp(0.095, 0.175, o.tint), lerp(0.018, 0.038, o.tint));
        mA.setColorAt(i, this._col);
        this._col.offsetHSL(0.01, 0, 0.018);
        mB.setColorAt(i, this._col);
        this._col.offsetHSL(-0.008, 0, -0.012);
        mC.setColorAt(i, this._col);
      }
      for (const m of [mTrunk, mA, mB, mC]) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
        m.castShadow = !this.isSoftwareGl && lod === 0 && (m === mTrunk || m === mA);
        m.receiveShadow = !this.isSoftwareGl && lod === 0;
        group.add(m);
        oakMeshes.push(m);
      }
    }

    const birchMeshes: THREE.InstancedMesh[] = [];
    if (birches.length > 0) {
      const mTrunk = new THREE.InstancedMesh(this.veg.birchTrunkGeo, this.veg.birchBarkMat, birches.length);
      const mCrown = new THREE.InstancedMesh(this.veg.birchCrownGeo, this.veg.birchLeafMat, birches.length);
      for (let i = 0; i < birches.length; i++) {
        const b = birches[i];
        this._quat.setFromAxisAngle(this._up, b.rot);
        this._mat4.compose(this._pos.set(b.x, b.y, b.z), this._quat, this._scl.set(b.s, b.s, b.s));
        mTrunk.setMatrixAt(i, this._mat4);
        mCrown.setMatrixAt(i, this._mat4);

        this._col.setRGB(lerp(0.08, 0.16, b.tint), lerp(0.18, 0.27, b.tint), lerp(0.03, 0.06, b.tint));
        mCrown.setColorAt(i, this._col);
      }
      for (const m of [mTrunk, mCrown]) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
        m.castShadow = !this.isSoftwareGl && lod === 0;
        group.add(m);
        birchMeshes.push(m);
      }
    }

    let bushMesh: THREE.InstancedMesh | null = null;
    if (bushes.length > 0) {
      bushMesh = new THREE.InstancedMesh(this.veg.bushGeo, this.veg.bushMat, bushes.length);
      for (let i = 0; i < bushes.length; i++) {
        const b = bushes[i];
        this._quat.setFromAxisAngle(this._up, b.rot);
        this._mat4.compose(this._pos.set(b.x, b.y, b.z), this._quat, this._scl.set(b.s, b.s, b.s));
        bushMesh.setMatrixAt(i, this._mat4);
        this._col.setRGB(lerp(0.035, 0.085, b.tint), lerp(0.11, 0.19, b.tint), lerp(0.022, 0.048, b.tint));
        bushMesh.setColorAt(i, this._col);
      }
      bushMesh.instanceMatrix.needsUpdate = true;
      if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;
      bushMesh.computeBoundingSphere();
      group.add(bushMesh);
    }

    if (rocks.length > 0) {
      const rockMesh = new THREE.InstancedMesh(this.veg.rockGeo, this.veg.rockMat, rocks.length);
      for (let i = 0; i < rocks.length; i++) {
        const r = rocks[i];
        this._quat.setFromAxisAngle(this._up, r.rot);
        this._mat4.compose(this._pos.set(r.x, r.y, r.z), this._quat, this._scl.set(r.sx, r.sy, r.sz));
        rockMesh.setMatrixAt(i, this._mat4);
        const shade = 0.65 + (i % 7) * 0.05;
        this._col.setRGB(shade, shade * 0.99, shade * 1.03);
        rockMesh.setColorAt(i, this._col);
      }
      rockMesh.instanceMatrix.needsUpdate = true;
      if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
      rockMesh.computeBoundingSphere();
      group.add(rockMesh);
    }

    let grassMesh: THREE.InstancedMesh | null = null;
    if (grasses.length > 0) {
      grassMesh = new THREE.InstancedMesh(this.veg.grassGeo, this.veg.grassMat, grasses.length);
      for (let i = 0; i < grasses.length; i++) {
        const g = grasses[i];
        this._quat.setFromAxisAngle(this._up, g.rot);
        this._mat4.compose(this._pos.set(g.x, g.y, g.z), this._quat, this._scl.set(g.s, g.s, g.s));
        grassMesh.setMatrixAt(i, this._mat4);
        // Sunlit warm golden-wheat & olive countryside grass tones (matching reference verges!)
        this._col.setRGB(lerp(0.32, 0.56, g.tint), lerp(0.34, 0.50, g.tint), lerp(0.09, 0.16, g.tint));
        grassMesh.setColorAt(i, this._col);
      }
      grassMesh.instanceMatrix.needsUpdate = true;
      if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
      grassMesh.computeBoundingSphere();
      group.add(grassMesh);
    }

    let flowerMesh: THREE.InstancedMesh | null = null;
    if (flowers.length > 0) {
      flowerMesh = new THREE.InstancedMesh(this.veg.flowerGeo, this.veg.flowerMat, flowers.length);
      for (let i = 0; i < flowers.length; i++) {
        const f = flowers[i];
        this._quat.identity();
        this._mat4.compose(this._pos.set(f.x, f.y, f.z), this._quat, this._scl.set(f.s, f.s * 0.7, f.s));
        flowerMesh.setMatrixAt(i, this._mat4);
        this._col.setHex(f.color);
        flowerMesh.setColorAt(i, this._col);
      }
      flowerMesh.instanceMatrix.needsUpdate = true;
      if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
      flowerMesh.computeBoundingSphere();
      group.add(flowerMesh);
    }

    return {
      key: `${cx},${cz}`,
      cx,
      cz,
      lod,
      group,
      terrainMesh,
      obstacles,
      pineMeshes,
      maxPines: pines.length,
      oakMeshes,
      maxOaks: oaks.length,
      birchMeshes,
      maxBirches: birches.length,
      bushMesh,
      maxBushes: bushes.length,
      grassMesh,
      maxGrass: grasses.length,
      flowerMesh,
      maxFlowers: flowers.length,
    };
  }

  private disposeChunk(chunk: StreamedChunk) {
    this.root.remove(chunk.group);
    chunk.terrainMesh.geometry.dispose();
    // InstancedMesh GPU instance buffers dispose automatically when detached & dereferenced,
    // while shared geometries & materials stay alive across all chunks!
    chunk.group.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        (obj as THREE.InstancedMesh).dispose();
      }
    });
  }

  public dispose() {
    for (const chunk of this.chunks.values()) {
      this.disposeChunk(chunk);
    }
    this.chunks.clear();
    const v = this.veg;
    v.pineTrunkGeo.dispose();
    v.pineTier1Geo.dispose();
    v.pineTier2Geo.dispose();
    v.pineTier3Geo.dispose();
    v.oakTrunkGeo.dispose();
    v.oakCrownAGeo.dispose();
    v.oakCrownBGeo.dispose();
    v.oakCrownCGeo.dispose();
    v.birchTrunkGeo.dispose();
    v.birchCrownGeo.dispose();
    v.bushGeo.dispose();
    v.rockGeo.dispose();
    v.grassGeo.dispose();
    v.flowerGeo.dispose();
    v.trunkMat.dispose();
    v.birchBarkMat.dispose();
    v.pineMat.dispose();
    v.oakMat.dispose();
    v.birchLeafMat.dispose();
    v.bushMat.dispose();
    v.rockMat.dispose();
    v.grassMat.dispose();
    v.flowerMat.dispose();
  }
}
