import { RegionId } from '../types/game';
import { clamp, lerp } from './noise';

export type BarrierType =
  | 'none'
  | 'timber_fence'
  | 'metal_guardrail'
  | 'concrete_wall'
  | 'bridge_rail';

export interface RoadPoint {
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  tz: number; // unit tangent z
  nx: number; // unit right normal x
  nz: number; // unit right normal z
  t: number; // 0..1 normalized parameter around loop
  isBridge: boolean;
  isMountainGuardrail: boolean;
  leftBarrier: BarrierType;
  rightBarrier: BarrierType;
  region: RegionId;
}

export interface LakeBody {
  id: string;
  name: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
  waterY: number;
  depth: number;
}

export interface RiverSample {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  halfWidth: number;
}

export interface WaterfallSite {
  x: number;
  topY: number;
  bottomY: number;
  z: number;
  width: number;
  yaw: number;
}

export const WORLD_RADIUS = 3200; // Massive 6.4km x 6.4km continuous natural world!
export const ROAD_HALF_WIDTH = 5.6; // Wide smooth two-way scenic highway (11.2m asphalt)
export const ROAD_SHOULDER_WIDTH = 2.8;
export const BARRIER_OFFSET = ROAD_HALF_WIDTH + 0.95; // Exact shared visual & physics lateral offset

/**
 * Six natural lakes and alpine ponds spanning the expanded 6.4km open world.
 * Emerald Mirror Lake sits in the sweeping valley directly ahead of the starting ridge!
 */
export const LAKES: LakeBody[] = [
  {
    id: 'emerald_lake',
    name: 'Emerald Mirror Lake',
    x: 55,
    z: 360,
    rx: 465,
    rz: 295,
    waterY: 2.0,
    depth: 12.5,
  },
  {
    id: 'sapphire_cove',
    name: 'Sapphire Cove Lake',
    x: -1160,
    z: 490,
    rx: 275,
    rz: 195,
    waterY: 9.0,
    depth: 8.5,
  },
  {
    id: 'alpine_tarn',
    name: 'Glacier Tarn',
    x: 1180,
    z: -740,
    rx: 225,
    rz: 165,
    waterY: 32.0,
    depth: 9.0,
  },
  {
    id: 'meadow_pond',
    name: 'Clover Pond',
    x: -1080,
    z: -620,
    rx: 150,
    rz: 112,
    waterY: 22.0,
    depth: 5.5,
  },
  {
    id: 'silver_mist_lake',
    name: 'Silver Mist Lake',
    x: 980,
    z: 1020,
    rx: 250,
    rz: 185,
    waterY: 6.5,
    depth: 8.5,
  },
  {
    id: 'echo_alpine_pond',
    name: 'Echo Alpine Pond',
    x: -290,
    z: -1580,
    rx: 135,
    rz: 96,
    waterY: 44.0,
    depth: 5.0,
  },
];

/**
 * Mountain waterfall cascading from Glacier Tarn down into Crystal Valley River.
 */
export const WATERFALL: WaterfallSite = {
  x: 970,
  topY: 32.2,
  bottomY: 11.5,
  z: -545,
  width: 18,
  yaw: -0.78,
};

/**
 * Primary Crystal Valley River flowing from the cliff waterfall down into Emerald Mirror Lake.
 */
const RIVER_CONTROL: Array<[number, number, number, number]> = [
  [970, 11.6, -545, 13],
  [880, 9.6, -395, 15],
  [795, 7.6, -225, 17],
  [715, 5.4, -45, 19],
  [610, 3.6, 120, 22],
  [480, 2.2, 235, 28],
];

/**
 * Secondary Western Pine Brook flowing from Clover Pond down into Sapphire Cove Lake.
 */
const WEST_RIVER_CONTROL: Array<[number, number, number, number]> = [
  [-1085, 21.8, -510, 9],
  [-1135, 18.4, -310, 11],
  [-1175, 15.2, -95, 13],
  [-1185, 12.1, 135, 15],
  [-1165, 9.2, 320, 19],
];

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function buildRiverFromControl(
  control: Array<[number, number, number, number]>,
  perSeg = 14,
): RiverSample[] {
  const samples: RiverSample[] = [];
  const segs = control.length - 1;
  for (let s = 0; s < segs; s++) {
    const p0 = control[Math.max(0, s - 1)];
    const p1 = control[s];
    const p2 = control[Math.min(segs, s + 1)];
    const p3 = control[Math.min(segs, s + 2)];
    for (let k = 0; k < perSeg; k++) {
      if (s > 0 && k === 0) continue;
      const t = k / perSeg;
      samples.push({
        x: catmullRom(p0[0], p1[0], p2[0], p3[0], t),
        y: catmullRom(p0[1], p1[1], p2[1], p3[1], t),
        z: catmullRom(p0[2], p1[2], p2[2], p3[2], t),
        nx: 1,
        nz: 0,
        halfWidth: lerp(p1[3], p2[3], t),
      });
    }
  }
  const last = control[control.length - 1];
  samples.push({ x: last[0], y: last[1], z: last[2], nx: 1, nz: 0, halfWidth: last[3] });

  for (let i = 0; i < samples.length; i++) {
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    samples[i].nx = -dz / len;
    samples[i].nz = dx / len;
  }
  return samples;
}

export const RIVER_SAMPLES: RiverSample[] = buildRiverFromControl(RIVER_CONTROL, 16);
export const WEST_RIVER_SAMPLES: RiverSample[] = buildRiverFromControl(WEST_RIVER_CONTROL, 14);
export const ALL_RIVERS: RiverSample[][] = [RIVER_SAMPLES, WEST_RIVER_SAMPLES];

export function findClosestRiverPoint(x: number, z: number): {
  distance: number;
  waterY: number;
  halfWidth: number;
  normalX: number;
  normalZ: number;
} {
  let bestDistSq = Infinity;
  let bestWaterY = 2.0;
  let bestHalfW = 14;
  let bestPx = x;
  let bestPz = z;

  for (let r = 0; r < ALL_RIVERS.length; r++) {
    const river = ALL_RIVERS[r];
    for (let i = 0; i < river.length - 1; i++) {
      const a = river[i];
      const b = river[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz || 1;
      const frac = clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1);
      const px = a.x + abx * frac;
      const pz = a.z + abz * frac;
      const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestWaterY = lerp(a.y, b.y, frac);
        bestHalfW = lerp(a.halfWidth, b.halfWidth, frac);
        bestPx = px;
        bestPz = pz;
      }
    }
  }

  const dist = Math.sqrt(bestDistSq);
  const dx = x - bestPx;
  const dz = z - bestPz;
  const inv = dist > 0.0001 ? 1 / dist : 0;
  return {
    distance: dist,
    waterY: bestWaterY,
    halfWidth: bestHalfW,
    normalX: dx * inv,
    normalZ: dz * inv,
  };
}

/**
 * Control points for the ~12.4 km continuous scenic two-way highway loop.
 * Starts at index 0 on Emerald Ridge Overlook (x=-95, y=47, z=-860) descending
 * gracefully through sweeping golden hills straight toward Emerald Mirror Lake!
 */
const CONTROL_POINTS: Array<[number, number, number]> = [
  // 1. Emerald Ridge Overlook -> Grand sweeping downhill descent toward Emerald Mirror Lake
  [-95, 47.0, -860],
  [-45, 36.0, -605],
  [-15, 25.0, -355],
  [-45, 14.5, -110],
  // 2. Emerald Mirror Lake Western Shore -> Arched Bridge across Southern Bay
  [-210, 8.2, 115],
  [-310, 7.2, 345],
  [-155, 7.0, 565],
  [125, 8.0, 555], // Arched Lake Bridge!
  [445, 9.2, 650],
  // 3. Silver Mist Lake Overlook -> Deep Whispering Pine Forest Gorge
  [680, 14.0, 960],
  [1040, 16.5, 1340],
  [1460, 21.0, 1140],
  [1580, 23.0, 680],
  [1360, 18.5, 220],
  [1090, 14.5, -120],
  [745, 11.2, -165], // Bridge over Crystal Valley River!
  [640, 20.5, -445],
  [840, 34.0, -810],
  [1360, 44.0, -1040],
  // 4. High Northern Alpine Summit Pass -> Echo Alpine Pond -> Mountain Viewpoints
  [1220, 54.0, -1490],
  [680, 61.0, -1780],
  [90, 63.0, -1840],
  [-490, 56.0, -1720],
  [-1020, 47.0, -1480],
  [-1480, 39.0, -1050],
  // 5. Sunlit Green Highlands -> Clover Pond -> Western Pine Brook Bridge -> Sapphire Cove
  [-1610, 32.0, -520],
  [-1560, 24.5, 45],
  [-1180, 18.5, 110], // Bridge over Western Pine Brook!
  [-1480, 17.0, 560],
  [-1360, 15.5, 910],
  [-860, 18.0, 820],
  [-690, 22.5, 360],
  [-615, 31.0, -140],
  [-485, 41.0, -580],
  [-365, 49.0, -945],
  [-160, 52.0, -1100],
];

const SAMPLE_COUNT = 1280;

export function getRegionAt(x: number, z: number): RegionId {
  const mainLakeDist = Math.hypot(
    (x - LAKES[0].x) / (LAKES[0].rx * 1.48),
    (z - LAKES[0].z) / (LAKES[0].rz * 1.48),
  );
  if (mainLakeDist < 1.15) return 'lake';
  const mistLakeDist = Math.hypot(
    (x - LAKES[4].x) / (LAKES[4].rx * 1.55),
    (z - LAKES[4].z) / (LAKES[4].rz * 1.55),
  );
  if (mistLakeDist < 1.15) return 'lake';
  if (z < -780) return 'mountain';
  if (x > 420) return 'forest';
  return 'meadow';
}

export function isPointOverMainLake(x: number, z: number): boolean {
  const lake = LAKES[0];
  const dx = (x - lake.x) / (lake.rx * 0.96);
  const dz = (z - lake.z) / (lake.rz * 0.96);
  return dx * dx + dz * dz < 1.0;
}

function buildRoadSamples(): RoadPoint[] {
  const pts: RoadPoint[] = [];
  const n = CONTROL_POINTS.length;

  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const u = (i / SAMPLE_COUNT) * n;
    const idx = Math.floor(u) % n;
    const frac = u - Math.floor(u);

    const p0 = CONTROL_POINTS[(idx - 1 + n) % n];
    const p1 = CONTROL_POINTS[idx];
    const p2 = CONTROL_POINTS[(idx + 1) % n];
    const p3 = CONTROL_POINTS[(idx + 2) % n];

    const x = catmullRom(p0[0], p1[0], p2[0], p3[0], frac);
    const y = catmullRom(p0[1], p1[1], p2[1], p3[1], frac);
    const z = catmullRom(p0[2], p1[2], p2[2], p3[2], frac);

    pts.push({
      x,
      y,
      z,
      tx: 1,
      tz: 0,
      nx: 0,
      nz: 1,
      t: i / SAMPLE_COUNT,
      isBridge: false,
      isMountainGuardrail: false,
      leftBarrier: 'none',
      rightBarrier: 'none',
      region: getRegionAt(x, z),
    });
  }

  // Smooth elevation across neighboring samples for buttery suspension & clean vistas
  const smoothedY = pts.map((_, i) => {
    let acc = 0;
    for (let k = -6; k <= 6; k++) {
      acc += pts[(i + k + SAMPLE_COUNT) % SAMPLE_COUNT].y;
    }
    return acc / 13;
  });

  for (let i = 0; i < SAMPLE_COUNT; i++) {
    pts[i].y = smoothedY[i];
  }

  // Compute tangents, right-normals, bridges, and realistic solid roadside barriers
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = pts[(i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const next = pts[(i + 1) % SAMPLE_COUNT];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    pts[i].tx = tx;
    pts[i].tz = tz;
    pts[i].nx = -tz;
    pts[i].nz = tx;

    const overLake = isPointOverMainLake(pts[i].x, pts[i].z);
    const river = findClosestRiverPoint(pts[i].x, pts[i].z);
    const overRiver = river.distance < river.halfWidth + 9.0 && pts[i].y < river.waterY + 10.0;

    pts[i].isBridge = overLake || overRiver;
    if (overLake) {
      const lake = LAKES[0];
      const distRatio = clamp(
        Math.hypot((pts[i].x - lake.x) / (lake.rx * 0.96), (pts[i].z - lake.z) / (lake.rz * 0.96)),
        0,
        1,
      );
      const arch = (1 - distRatio * distRatio) * 4.4;
      pts[i].y = Math.max(pts[i].y, lake.waterY + 3.6 + arch);
    } else if (overRiver) {
      const arch = (1 - clamp(river.distance / (river.halfWidth + 9.0), 0, 1)) * 2.5;
      pts[i].y = Math.max(pts[i].y, river.waterY + 3.8 + arch);
    }

    const t = pts[i].t;
    const isHighMountainPass = pts[i].y > 44.0 && pts[i].z < -1050;
    const isOverlookDescent = (t >= 0.0 && t <= 0.14) || (t >= 0.91 && t <= 1.0);
    const isForestGorgeCliff = t >= 0.34 && t <= 0.56;
    const isSapphireCurve = t >= 0.78 && t <= 0.86;

    pts[i].isMountainGuardrail = isHighMountainPass;

    // Assign strong physical barriers strategically (cliff drops, bridges, high-speed mountain bends)
    // while leaving open rolling meadows & lake beaches accessible for scenic off-road exploration!
    if (pts[i].isBridge) {
      pts[i].leftBarrier = 'bridge_rail';
      pts[i].rightBarrier = 'bridge_rail';
    } else if (isHighMountainPass) {
      // High alpine pass: concrete safety barrier on cliff side + steel guardrail on mountain shoulder
      pts[i].leftBarrier = 'concrete_wall';
      pts[i].rightBarrier = 'metal_guardrail';
    } else if (isOverlookDescent) {
      // Iconic Emerald Ridge descent: rustic wooden post-and-rail fence along valley drop-off
      // (open golden hillside on the right for off-road hill climbs!)
      pts[i].leftBarrier = 'timber_fence';
      pts[i].rightBarrier = 'none';
    } else if (isForestGorgeCliff) {
      // Winding forested gorge & Silver Mist overlook: galvanized steel highway W-beam guardrail
      pts[i].leftBarrier = 'metal_guardrail';
      pts[i].rightBarrier = t >= 0.44 && t <= 0.52 ? 'metal_guardrail' : 'none';
    } else if (isSapphireCurve) {
      // Sweeping highway curve above Sapphire Cove: steel guardrail on outer edge
      pts[i].rightBarrier = 'metal_guardrail';
      pts[i].leftBarrier = 'none';
    } else {
      pts[i].leftBarrier = 'none';
      pts[i].rightBarrier = 'none';
    }
  }

  return pts;
}

export const ROAD_SAMPLES: RoadPoint[] = buildRoadSamples();

export function sampleRoadAt(t: number): RoadPoint {
  const wrapped = ((t % 1) + 1) % 1;
  const f = wrapped * SAMPLE_COUNT;
  const i0 = Math.floor(f) % SAMPLE_COUNT;
  const i1 = (i0 + 1) % SAMPLE_COUNT;
  const frac = f - Math.floor(f);

  const a = ROAD_SAMPLES[i0];
  const b = ROAD_SAMPLES[i1];
  const tx = lerp(a.tx, b.tx, frac);
  const tz = lerp(a.tz, b.tz, frac);
  const len = Math.hypot(tx, tz) || 1;

  return {
    x: lerp(a.x, b.x, frac),
    y: lerp(a.y, b.y, frac),
    z: lerp(a.z, b.z, frac),
    tx: tx / len,
    tz: tz / len,
    nx: -tz / len,
    nz: tx / len,
    t: wrapped,
    isBridge: a.isBridge || b.isBridge,
    isMountainGuardrail: a.isMountainGuardrail || b.isMountainGuardrail,
    leftBarrier: a.leftBarrier !== 'none' ? a.leftBarrier : b.leftBarrier,
    rightBarrier: a.rightBarrier !== 'none' ? a.rightBarrier : b.rightBarrier,
    region: a.region,
  };
}

export interface ClosestRoadResult {
  distance: number;
  signedOffset: number; // + right, - left
  point: RoadPoint;
  segmentIndex: number;
}

// Fast spatial grid acceleration covering the entire expanded 6.4km x 6.4km open world
const GRID_CELL = 60;
const GRID_MIN = -3300;
const GRID_SIZE = 112; // covers -3300 .. +3420
const ROAD_GRID: number[][] = Array.from({ length: GRID_SIZE * GRID_SIZE }, () => []);

function initRoadGrid() {
  for (let i = 0; i < ROAD_SAMPLES.length; i++) {
    const p = ROAD_SAMPLES[i];
    const gx = Math.floor((p.x - GRID_MIN) / GRID_CELL);
    const gz = Math.floor((p.z - GRID_MIN) / GRID_CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const cx = gx + dx;
        const cz = gz + dz;
        if (cx >= 0 && cx < GRID_SIZE && cz >= 0 && cz < GRID_SIZE) {
          ROAD_GRID[cz * GRID_SIZE + cx].push(i);
        }
      }
    }
  }
}
initRoadGrid();

export function findClosestRoadPoint(x: number, z: number): ClosestRoadResult {
  const gx = Math.floor((x - GRID_MIN) / GRID_CELL);
  const gz = Math.floor((z - GRID_MIN) / GRID_CELL);

  let candidates: number[] | null = null;
  if (gx >= 0 && gx < GRID_SIZE && gz >= 0 && gz < GRID_SIZE) {
    const cell = ROAD_GRID[gz * GRID_SIZE + gx];
    if (cell.length > 0) candidates = cell;
  }

  let bestDistSq = Infinity;
  let bestIdx = 0;
  let bestFrac = 0;

  const checkSegment = (i: number) => {
    const a = ROAD_SAMPLES[i];
    const b = ROAD_SAMPLES[(i + 1) % SAMPLE_COUNT];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const abLenSq = abx * abx + abz * abz || 1;
    const frac = clamp(((x - a.x) * abx + (z - a.z) * abz) / abLenSq, 0, 1);
    const px = a.x + abx * frac;
    const pz = a.z + abz * frac;
    const dx = x - px;
    const dz = z - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
      bestFrac = frac;
    }
  };

  if (candidates) {
    for (let k = 0; k < candidates.length; k++) {
      checkSegment(candidates[k]);
    }
  } else {
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      checkSegment(i);
    }
  }

  const a = ROAD_SAMPLES[bestIdx];
  const b = ROAD_SAMPLES[(bestIdx + 1) % SAMPLE_COUNT];
  const px = lerp(a.x, b.x, bestFrac);
  const py = lerp(a.y, b.y, bestFrac);
  const pz = lerp(a.z, b.z, bestFrac);
  const tx = lerp(a.tx, b.tx, bestFrac);
  const tz = lerp(a.tz, b.tz, bestFrac);
  const tLen = Math.hypot(tx, tz) || 1;
  const utx = tx / tLen;
  const utz = tz / tLen;
  const unx = -utz;
  const unz = utx;

  const signedOffset = (x - px) * unx + (z - pz) * unz;

  return {
    distance: Math.sqrt(bestDistSq),
    signedOffset,
    segmentIndex: bestIdx,
    point: {
      x: px,
      y: py,
      z: pz,
      tx: utx,
      tz: utz,
      nx: unx,
      nz: unz,
      t: (bestIdx + bestFrac) / SAMPLE_COUNT,
      isBridge: a.isBridge || b.isBridge,
      isMountainGuardrail: a.isMountainGuardrail || b.isMountainGuardrail,
      leftBarrier: a.leftBarrier !== 'none' ? a.leftBarrier : b.leftBarrier,
      rightBarrier: a.rightBarrier !== 'none' ? a.rightBarrier : b.rightBarrier,
      region: a.region,
    },
  };
}

export function getRoadTotalLength(): number {
  let total = 0;
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const a = ROAD_SAMPLES[i];
    const b = ROAD_SAMPLES[(i + 1) % SAMPLE_COUNT];
    total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return total;
}
