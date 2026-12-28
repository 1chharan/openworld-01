import { clamp, fbm2D, lerp, ridgeNoise2D, smoothstep } from './noise';
import {
  findClosestRiverPoint,
  findClosestRoadPoint,
  LAKES,
  ROAD_HALF_WIDTH,
  ROAD_SHOULDER_WIDTH,
  WORLD_RADIUS,
} from './roadNetwork';

export type SurfaceType =
  | 'asphalt'
  | 'bridge'
  | 'grass'
  | 'forest_floor'
  | 'rock'
  | 'sand'
  | 'water';

export interface WaterContactInfo {
  inWater: boolean;
  waterDepth: number;
  waterY: number;
  shoreNormalX: number; // Points outward from water body onto dry shore
  shoreNormalZ: number;
  bodyId: string | null;
}

/**
 * Computes natural terrain elevation (without bridge deck) across the ~6.4km x 6.4km open world.
 * Sculpted with sweeping golden-green hills flanking a downhill scenic corridor opening straight onto
 * Emerald Mirror Lake, surrounded by dense forest valleys, two carved river canyons, six lakes/ponds,
 * dramatic natural cliffs, and grand perimeter alpine mountain ranges.
 */
export function getNaturalTerrainHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);

  // Smooth regional macro slopes across the 6.4km basin
  const northHighlands = smoothstep(-980, -2250, z);
  const eastForestHills = smoothstep(420, 1650, x);
  const westMeadowHills = smoothstep(-420, -1650, x);
  const southFarMountains = smoothstep(820, 2050, z);

  // Rolling natural hills (broad sweeping swells + medium countryside undulation + fine turf micro-relief)
  const broadRolling = fbm2D(x * 0.0011, z * 0.0011, 4, 2.0, 0.5, 101) * 42;
  const mediumUndulation = fbm2D(x * 0.0036, z * 0.0036, 3, 2.05, 0.48, 211) * 11.0;
  const fineDetail = fbm2D(x * 0.014, z * 0.014, 2, 2.1, 0.45, 307) * 1.6;

  // Broad sunlit rolling hills flanking the downhill Emerald Ridge vista without crowding the road
  const leftHillDist = Math.hypot((x - 540) / 560, (z + 440) / 560);
  const leftGreenHill = Math.max(0, 1 - leftHillDist) ** 2 * 30;
  const rightHillDist = Math.hypot((x + 560) / 560, (z + 390) / 560);
  const rightGreenHill = Math.max(0, 1 - rightHillDist) ** 2 * 34;

  // Majestic backdrop mountain ridge behind Emerald Mirror Lake & Silver Mist Lake
  const southRidgeNoise = ridgeNoise2D(x * 0.0017 + 1.4, z * 0.0017 - 0.8, 4, 577);
  const southBackdrop = southFarMountains * (56 + southRidgeNoise * 165);

  // High northern alpine range & mountain viewpoints above Echo Alpine Pond
  const northAlpine = northHighlands * (34 + ridgeNoise2D(x * 0.0022, z * 0.0022, 4, 909) * 140);

  // Grand encircling perimeter alpine mountains so the player never sees an unfinished void
  const rimFactor = smoothstep(WORLD_RADIUS * 0.58, WORLD_RADIUS * 0.96, distFromCenter);
  const rimPeaks =
    rimFactor *
    (82 + ridgeNoise2D(x * 0.002 + 3.1, z * 0.002 - 1.7, 4, 733) * 245);

  // Forested eastern valley hills & western rolling highland pastures
  const eastRolling = eastForestHills * (18 + ridgeNoise2D(x * 0.0024, z * 0.0024, 3, 419) * 38);
  const westRolling = westMeadowHills * (15 + Math.max(0, broadRolling * 0.38));

  let h =
    21.0 +
    broadRolling * 0.62 +
    mediumUndulation +
    fineDetail +
    leftGreenHill +
    rightGreenHill +
    northAlpine +
    southBackdrop +
    eastRolling +
    westRolling +
    rimPeaks;

  // Broadly open central downhill valley bowl so Emerald Mirror Lake & forested shores gleam clearly
  const valleyDist = Math.hypot((x - 45) / 860, (z - 160) / 880);
  if (valleyDist < 1.32) {
    const valleyDip = 1 - smoothstep(0.24, 1.32, valleyDist);
    h = lerp(h, 9.5 + mediumUndulation * 0.42, valleyDip * 0.8);
  }

  // Carve all 6 lakes and alpine ponds smoothly into natural sandy shorelines & deep basins
  for (let i = 0; i < LAKES.length; i++) {
    const lake = LAKES[i];
    const nd = Math.hypot((x - lake.x) / lake.rx, (z - lake.z) / lake.rz);
    if (nd < 1.62) {
      const shoreNoise = fbm2D(x * 0.01, z * 0.01, 2, 2.0, 0.5, 613 + i * 31) * 0.045;
      const ndOrg = Math.max(0, nd + shoreNoise);
      // Full carving authority across entire lake & immediate beach (nd <= 1.04) so hills never cover lake water
      const basinMask = 1 - smoothstep(1.04, 1.58, ndOrg);
      // Smooth bathymetry: deep center (<=0.62) -> sloped dropoff -> shallow wading zone (0.94..1.00) -> dry sandy bank (>1.02)
      let lakeTarget: number;
      if (ndOrg < 0.94) {
        const deepFrac = 1 - smoothstep(0.45, 0.94, ndOrg);
        lakeTarget = lerp(lake.waterY - 0.85, lake.waterY - lake.depth, deepFrac);
      } else {
        const bankFrac = smoothstep(0.94, 1.18, ndOrg);
        lakeTarget = lerp(lake.waterY - 0.85, lake.waterY + 2.1, bankFrac);
      }
      h = lerp(h, lakeTarget, basinMask);
    }
  }

  // Carve both Crystal Valley River (east) and Western Pine Brook (west)
  const inEastRiverBox = x > 380 && x < 1080 && z > -640 && z < 320;
  const inWestRiverBox = x > -1280 && x < -980 && z > -580 && z < 400;
  if (inEastRiverBox || inWestRiverBox) {
    const river = findClosestRiverPoint(x, z);
    const channelEdge = river.halfWidth + 20;
    if (river.distance < channelEdge) {
      const bankBlend = 1 - smoothstep(river.halfWidth * 0.72, channelEdge, river.distance);
      const bedY = river.waterY - 2.8;
      h = lerp(h, bedY, bankBlend);
    }
  }

  // Smoothly carve/flatten roadbed so asphalt sits cleanly above terrain without protruding triangles
  const closest = findClosestRoadPoint(x, z);
  const flatCorridor = ROAD_HALF_WIDTH + ROAD_SHOULDER_WIDTH + 6.5;
  if (!closest.point.isBridge && closest.distance < flatCorridor + 36) {
    const blend = 1 - smoothstep(flatCorridor, flatCorridor + 34, closest.distance);
    h = lerp(h, closest.point.y - 0.55, blend);
  }

  return h;
}

/**
 * Evaluates exact water contact depth and outward shoreline normal for all lakes and rivers.
 * Bridges always return dry (waterDepth = 0).
 */
export function getWaterContactAt(x: number, z: number, terrainH?: number): WaterContactInfo {
  const h = terrainH ?? getNaturalTerrainHeight(x, z);
  let bestDepth = 0;
  let bestWaterY = 0;
  let bestNx = 0;
  let bestNz = 1;
  let bestId: string | null = null;

  for (let i = 0; i < LAKES.length; i++) {
    const lake = LAKES[i];
    const rx = lake.rx * 1.15;
    const rz = lake.rz * 1.15;
    const dx = x - lake.x;
    const dz = z - lake.z;
    const nd = Math.hypot(dx / rx, dz / rz);
    if (nd < 1.0 && h < lake.waterY) {
      const depth = lake.waterY - h;
      if (depth > bestDepth) {
        bestDepth = depth;
        bestWaterY = lake.waterY;
        // Outward normal of ellipse (dx/rx^2, dz/rz^2) pointing strictly onto dry shoreline!
        const gx = dx / (rx * rx);
        const gz = dz / (rz * rz);
        const gLen = Math.hypot(gx, gz);
        if (gLen > 1e-6) {
          bestNx = gx / gLen;
          bestNz = gz / gLen;
        } else {
          bestNx = 0;
          bestNz = -1;
        }
        bestId = lake.id;
      }
    }
  }

  const inEastRiverBox = x > 380 && x < 1080 && z > -640 && z < 320;
  const inWestRiverBox = x > -1280 && x < -980 && z > -580 && z < 400;
  if (inEastRiverBox || inWestRiverBox) {
    const river = findClosestRiverPoint(x, z);
    if (river.distance < river.halfWidth * 1.08 && h < river.waterY) {
      const depth = river.waterY - h;
      if (depth > bestDepth) {
        bestDepth = depth;
        bestWaterY = river.waterY;
        bestNx = river.normalX || 1;
        bestNz = river.normalZ || 0;
        bestId = 'river';
      }
    }
  }

  return {
    inWater: bestDepth > 0.04,
    waterDepth: bestDepth,
    waterY: bestWaterY,
    shoreNormalX: bestNx,
    shoreNormalZ: bestNz,
    bodyId: bestId,
  };
}

/**
 * Computes drivable surface elevation at (x, z), including bridges, road asphalt, and terrain.
 */
export function getDrivableHeight(x: number, z: number): {
  height: number;
  surface: SurfaceType;
  isOnRoad: boolean;
  roadDistance: number;
  waterDepth: number;
  waterY: number;
} {
  const closest = findClosestRoadPoint(x, z);
  const onAsphalt = closest.distance <= ROAD_HALF_WIDTH + 0.45;

  if (closest.point.isBridge && closest.distance <= ROAD_HALF_WIDTH + 1.15) {
    return {
      height: closest.point.y,
      surface: 'bridge',
      isOnRoad: true,
      roadDistance: closest.distance,
      waterDepth: 0,
      waterY: 0,
    };
  }

  const terrainH = getNaturalTerrainHeight(x, z);

  if (onAsphalt && !closest.point.isBridge) {
    return {
      height: closest.point.y,
      surface: 'asphalt',
      isOnRoad: true,
      roadDistance: closest.distance,
      waterDepth: 0,
      waterY: 0,
    };
  }

  if (!closest.point.isBridge && closest.distance <= ROAD_HALF_WIDTH + ROAD_SHOULDER_WIDTH + 1.8) {
    const t = smoothstep(
      ROAD_HALF_WIDTH + 0.45,
      ROAD_HALF_WIDTH + ROAD_SHOULDER_WIDTH + 1.8,
      closest.distance,
    );
    const shoulderH = lerp(closest.point.y, terrainH, t);
    const wc = getWaterContactAt(x, z, shoulderH);
    return {
      height: shoulderH,
      surface: wc.waterDepth > 0.12 ? 'water' : 'grass',
      isOnRoad: false,
      roadDistance: closest.distance,
      waterDepth: wc.waterDepth,
      waterY: wc.waterY,
    };
  }

  const wc = getWaterContactAt(x, z, terrainH);

  let surface: SurfaceType = 'grass';
  if (wc.waterDepth > 0.12) {
    surface = 'water';
  } else if (wc.waterDepth > 0 || isNearShore(x, z, terrainH)) {
    surface = 'sand';
  } else if (terrainH > 78) {
    surface = 'rock';
  } else if (closest.point.region === 'forest') {
    surface = 'forest_floor';
  }

  return {
    height: terrainH,
    surface,
    isOnRoad: false,
    roadDistance: closest.distance,
    waterDepth: wc.waterDepth,
    waterY: wc.waterY,
  };
}

function isNearShore(x: number, z: number, terrainH: number): boolean {
  for (let i = 0; i < LAKES.length; i++) {
    const lake = LAKES[i];
    const nd = Math.hypot((x - lake.x) / (lake.rx * 1.24), (z - lake.z) / (lake.rz * 1.24));
    if (nd < 1.14 && terrainH < lake.waterY + 1.8) {
      return true;
    }
  }
  return false;
}

export function getDrivableNormal(x: number, z: number): { nx: number; ny: number; nz: number } {
  const eps = 0.85;
  const hL = getDrivableHeight(x - eps, z).height;
  const hR = getDrivableHeight(x + eps, z).height;
  const hD = getDrivableHeight(x, z - eps).height;
  const hU = getDrivableHeight(x, z + eps).height;

  const dx = hL - hR;
  const dy = 2 * eps;
  const dz = hD - hU;
  const len = Math.hypot(dx, dy, dz) || 1;
  return { nx: dx / len, ny: dy / len, nz: dz / len };
}

/**
 * Shared organic forest cluster mask (0..1) used by both terrain coloring (dark leaf-litter woodland floor)
 * and chunk vegetation placement so dense woods sit naturally on rich brown woodland earth while open
 * hills remain sunlit golden-green grass meadows.
 */
export function getForestClusterDensity(x: number, z: number): number {
  let shoreBoost = 0;
  for (let i = 0; i < LAKES.length; i++) {
    const lake = LAKES[i];
    const nd = Math.hypot((x - lake.x) / lake.rx, (z - lake.z) / lake.rz);
    if (nd > 1.04 && nd < 1.78) {
      shoreBoost = Math.max(shoreBoost, i === 0 ? 0.34 : 0.28);
    }
  }

  // Coherent organic woodland copses across the 6.4km world
  const cluster = fbm2D(x * 0.0024 + 1.3, z * 0.0024 - 0.7, 3, 2.0, 0.52, 421) * 0.5 + 0.5;
  const detail = fbm2D(x * 0.0075, z * 0.0075, 2, 2.0, 0.5, 617) * 0.5 + 0.5;
  const raw = cluster * 0.78 + detail * 0.22;

  const eastWoodland = smoothstep(260, 880, x) * 0.28;

  // Keep the high golden grass hills flanking the starting overlook open and sweeping
  const openOverlookRidge = x > -440 && x < 240 && z > -980 && z < -240 ? 0.24 : 0;

  return clamp(smoothstep(0.47, 0.64, raw + eastWoodland + shoreBoost - openOverlookRidge), 0, 1);
}

/**
 * Returns LINEAR RGB [0..1] sunlit countryside landscape color for terrain vertex shading:
 * - Warm sunlit golden-olive grass hills & ridges
 * - Fresh sage-emerald lower valleys & gentle patchwork hillside variation
 * - Deep dark brown leaf-litter woodland floor directly beneath dense forests
 * - Warm sandy shorelines around lakes & natural alpine cliff strata
 */
export function getTerrainColorAt(
  x: number,
  z: number,
  height: number,
  slope: number,
): [number, number, number] {
  const toLinear = (c: number) => Math.pow(clamp(c, 0, 1), 2.2);

  // Warm sandy-olive shoreline transition around all 6 lakes
  for (let i = 0; i < LAKES.length; i++) {
    const lake = LAKES[i];
    const nd = Math.hypot((x - lake.x) / (lake.rx * 1.22), (z - lake.z) / (lake.rz * 1.22));
    if (nd < 1.12 && height < lake.waterY + 2.2) {
      const sandBlend = smoothstep(lake.waterY + 2.2, lake.waterY - 0.5, height);
      return [
        toLinear(lerp(0.45, 0.72, sandBlend)),
        toLinear(lerp(0.55, 0.62, sandBlend)),
        toLinear(lerp(0.28, 0.42, sandBlend)),
      ];
    }
  }

  // Organic multi-scale meadow variation (golden dry-grass ridges vs lush sage-green valleys)
  const macro = fbm2D(x * 0.0024, z * 0.0024, 3, 2.0, 0.5, 811) * 0.5 + 0.5;
  const patch = fbm2D(x * 0.01, z * 0.01, 2, 2.0, 0.5, 929) * 0.5 + 0.5;
  const elevationDryness = smoothstep(15, 56, height);
  const goldenMix = clamp(elevationDryness * 0.65 + macro * 0.48 - 0.14, 0, 1);

  // Fresh countryside valley green (#587d3e .. #6f954b)
  const greenR = lerp(0.34, 0.46, patch);
  const greenG = lerp(0.50, 0.61, patch);
  const greenB = lerp(0.22, 0.29, patch);

  // Sunlit golden-wheat rolling hillside meadow (#b4a156 .. #c7b164)
  const goldR = lerp(0.64, 0.77, patch * 0.6 + macro * 0.4);
  const goldG = lerp(0.58, 0.68, patch * 0.6 + macro * 0.4);
  const goldB = lerp(0.27, 0.35, patch * 0.6 + macro * 0.4);

  let r = lerp(greenR, goldR, goldenMix);
  let g = lerp(greenG, goldG, goldenMix);
  let b = lerp(greenB, goldB, goldenMix);

  // Rich dark brown twig/leaf-litter forest floor underneath dense clustered woods
  const forestMask = getForestClusterDensity(x, z);
  const roadDist = findClosestRoadPoint(x, z).distance;
  const offRoadForest = forestMask * smoothstep(ROAD_HALF_WIDTH + 6, ROAD_HALF_WIDTH + 18, roadDist);
  if (offRoadForest > 0.01) {
    const litterNoise = fbm2D(x * 0.03, z * 0.03, 2, 2.0, 0.5, 311) * 0.5 + 0.5;
    r = lerp(r, lerp(0.24, 0.34, litterNoise), offRoadForest * 0.85);
    g = lerp(g, lerp(0.18, 0.25, litterNoise), offRoadForest * 0.85);
    b = lerp(b, lerp(0.11, 0.16, litterNoise), offRoadForest * 0.85);
  }

  // Subtle earthy peat / heather patches on broad hilltops
  const peatNoise = fbm2D(x * 0.0055 + 4.2, z * 0.0055 - 2.1, 3, 2.0, 0.5, 523) * 0.5 + 0.5;
  const peatMask =
    smoothstep(0.66, 0.82, peatNoise) * smoothstep(34, 68, height) * (1 - offRoadForest);
  r = lerp(r, 0.41, peatMask * 0.65);
  g = lerp(g, 0.35, peatMask * 0.65);
  b = lerp(b, 0.25, peatMask * 0.65);

  // Weathered rocky cliff strata on steep slopes & high alpine crests
  const rockMask = clamp(smoothstep(0.35, 0.6, slope) + smoothstep(105, 165, height) * 0.72, 0, 1);
  const strata = fbm2D(x * 0.018, height * 0.08, 2, 2.0, 0.5, 443) * 0.5 + 0.5;
  const rockShade = lerp(0.36, 0.54, strata);
  r = lerp(r, rockShade * 1.0, rockMask);
  g = lerp(g, rockShade * 0.99, rockMask);
  b = lerp(b, rockShade * 0.96, rockMask);

  // Natural summit snow on highest perimeter peaks (> 185m)
  const peakSnow = smoothstep(185, 240, height) * smoothstep(0.55, 0.18, slope);
  r = lerp(r, 0.88, peakSnow);
  g = lerp(g, 0.91, peakSnow);
  b = lerp(b, 0.95, peakSnow);

  return [toLinear(r), toLinear(g), toLinear(b)];
}

export function getDistanceToNearestLake(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < LAKES.length; i++) {
    const lake = LAKES[i];
    const dist = Math.hypot(x - lake.x, z - lake.z) - Math.max(lake.rx, lake.rz);
    if (dist < best) best = dist;
  }
  return Math.max(0, best);
}
