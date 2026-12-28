import { GearDisplay, RegionId, WeatherType } from '../types/game';
import { clamp, lerp } from '../world/noise';
import {
  BARRIER_OFFSET,
  findClosestRoadPoint,
  ROAD_HALF_WIDTH,
  sampleRoadAt,
  WORLD_RADIUS,
} from '../world/roadNetwork';
import {
  getDrivableHeight,
  getDrivableNormal,
  getWaterContactAt,
  SurfaceType,
} from '../world/terrain';

export interface VehicleInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
}

export interface ObstacleCollider {
  x: number;
  z: number;
  radius: number;
}

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  heading: number; // yaw radians; 0 = +Z, PI/2 = +X
  vx: number;
  vz: number;
  yawRate: number;
  speedMs: number; // signed forward speed m/s
  speedKmh: number; // absolute speed km/h
  steerAngle: number; // current front wheel steer radians
  wheelSpin: number; // accumulated wheel rotation radians
  rpm: number;
  gearIndex: number; // -1 = R, 0 = P/N, 1..8 = D1..D8
  gearDisplay: GearDisplay;
  gearMode: 'P' | 'R' | 'N' | 'D';
  parked: boolean;
  pitch: number; // terrain + acceleration squat/dive radians
  roll: number; // terrain + cornering roll radians
  bodyPitchOffset: number;
  bodyRollOffset: number;
  suspensionBounce: number;
  lateralSlip: number; // m/s lateral velocity
  driftIntensity: number; // 0..1
  brakingLights: boolean;
  reverseLights: boolean;
  surface: SurfaceType;
  offRoad: boolean;
  region: RegionId;
  collisionImpulse: number; // 0..1 recent collision strength for camera shake/audio
  distanceMeters: number; // total trip odometer in meters
  vy: number; // vertical velocity m/s for hill crest jumps & gravity falls
  airborne: boolean; // true while tires are off the ground
  suspVelocity: number; // spring-damper vertical chassis velocity m/s
  wheelCompression: [number, number, number, number]; // [FL, FR, RL, RR] vertical wheel travel in meters
  waterDepth: number; // current tire submersion depth in meters (0 on dry land/bridge)
  inDeepWater: boolean; // true when stopped at deep-water shoreline boundary
  waterSplashIntensity: number; // 0..1 spray particle & splash audio trigger
  barrierHit: boolean; // true on frames with active roadside barrier contact
}

// BMW M4 Competition G82 authentic specs
export const BMW_SPECS = {
  massKg: 1725,
  maxForwardSpeedMs: 75, // ~270 km/h (M Driver's Package limiter)
  maxReverseSpeedMs: 18, // ~65 km/h
  idleRpm: 850,
  redlineRpm: 6800,
  maxRpm: 7200,
  wheelRadius: 0.365,
  maxSteerRad: 0.52,
  // 8-speed M Steptronic speed thresholds (m/s)
  gearSpeeds: [0, 14.5, 24.0, 34.0, 44.5, 54.0, 62.5, 69.5, 78.0],
};

export function createInitialVehicleState(roadT = 0): VehicleState {
  const pt = sampleRoadAt(roadT);
  // Park in the right-hand lane facing forward along the scenic highway
  const laneOffset = 2.4;
  const x = pt.x + pt.nx * laneOffset;
  const z = pt.z + pt.nz * laneOffset;
  const y = pt.y;
  const heading = Math.atan2(pt.tx, pt.tz);

  return {
    x,
    y,
    z,
    heading,
    vx: 0,
    vz: 0,
    yawRate: 0,
    speedMs: 0,
    speedKmh: 0,
    steerAngle: 0,
    wheelSpin: 0,
    rpm: BMW_SPECS.idleRpm,
    gearIndex: 0,
    gearDisplay: 'P',
    gearMode: 'P',
    parked: true,
    pitch: 0,
    roll: 0,
    bodyPitchOffset: 0,
    bodyRollOffset: 0,
    suspensionBounce: 0,
    lateralSlip: 0,
    driftIntensity: 0,
    brakingLights: false,
    reverseLights: false,
    surface: pt.isBridge ? 'bridge' : 'asphalt',
    offRoad: false,
    region: pt.region,
    collisionImpulse: 0,
    distanceMeters: 0,
    vy: 0,
    airborne: false,
    suspVelocity: 0,
    wheelCompression: [0, 0, 0, 0],
    waterDepth: 0,
    inDeepWater: false,
    waterSplashIntensity: 0,
    barrierHit: false,
  };
}

/**
 * Samples the upcoming scenic road centerline ahead of the vehicle in local car-relative coordinates
 * to render the minimal curved glowing road-ahead ribbon at the bottom center of the HUD.
 * When off-road, smoothly bends into the vehicle's live steering trajectory arc.
 */
export function computeRoadPreviewCurve(
  state: VehicleState,
  steerNormalized: number,
): Array<{ x: number; y: number }> {
  const fwdX = Math.sin(state.heading);
  const fwdZ = Math.cos(state.heading);
  const rightX = Math.cos(state.heading);
  const rightZ = -Math.sin(state.heading);

  const closest = findClosestRoadPoint(state.x, state.z);
  const pts: Array<{ x: number; y: number }> = [];
  const sampleCount = 7;

  if (closest.distance < ROAD_HALF_WIDTH * 3.2) {
    // Determine whether the car is heading forward or backward along the closed road spline
    const dirDot = closest.point.tx * fwdX + closest.point.tz * fwdZ;
    const dirSign = dirDot >= 0 ? 1 : -1;
    const baseT = closest.point.t;

    for (let i = 0; i < sampleCount; i++) {
      const frac = i / (sampleCount - 1);
      // Sample 0m .. ~135m ahead along the road spline
      const stepT = (baseT + dirSign * frac * 0.02 + 1) % 1;
      const sp = sampleRoadAt(stepT);
      const dx = sp.x - closest.point.x;
      const dz = sp.z - closest.point.z;
      // Project relative to vehicle heading (left = -X, right = +X in screen coordinates)
      const localRight = dx * rightX + dz * rightZ;
      const normX = clamp((localRight / 48) + steerNormalized * 0.14 * frac, -1, 1);
      pts.push({ x: normX, y: frac });
    }
  } else {
    // Off-road on rolling hills: show live predicted steering arc
    for (let i = 0; i < sampleCount; i++) {
      const frac = i / (sampleCount - 1);
      const curveX = clamp(steerNormalized * Math.pow(frac, 1.45) * 0.78, -1, 1);
      pts.push({ x: curveX, y: frac });
    }
  }

  return pts;
}

/**
 * Computes gentle scenic cruise inputs that follow the two-way highway's right lane.
 */
export function computeAutodriveInput(state: VehicleState, targetSpeedKmh = 68): VehicleInput {
  const closest = findClosestRoadPoint(state.x, state.z);
  // Look ~28m ahead along the spline in the right-hand driving lane
  const lookAheadT = (closest.point.t + 0.0045) % 1;
  const ahead = sampleRoadAt(lookAheadT);
  const laneOffset = 2.5;
  const targetX = ahead.x + ahead.nx * laneOffset;
  const targetZ = ahead.z + ahead.nz * laneOffset;

  const desiredHeading = Math.atan2(targetX - state.x, targetZ - state.z);
  let headingErr = desiredHeading - state.heading;
  while (headingErr > Math.PI) headingErr -= Math.PI * 2;
  while (headingErr < -Math.PI) headingErr += Math.PI * 2;

  // Remember: steer = -1 turns left (+heading), steer = +1 turns right (-heading)
  const steer = clamp(-headingErr * 1.9, -0.85, 0.85);

  // Slow down smoothly on sharper curves
  const curveSlowdown = clamp(1 - Math.abs(headingErr) * 0.7, 0.55, 1);
  const cruiseMs = (targetSpeedKmh / 3.6) * curveSlowdown;
  const speedErr = cruiseMs - state.speedMs;

  const throttle = speedErr > 0.3 ? clamp(speedErr * 0.16, 0, 0.62) : 0;
  const brake = speedErr < -2.5 ? clamp(-speedErr * 0.12, 0, 0.45) : 0;

  return { throttle, brake, steer, handbrake: false };
}

export function getWeatherGripMultiplier(weather: WeatherType): number {
  switch (weather) {
    case 'clear':
      return 1.0;
    case 'cloudy':
      return 0.98;
    case 'fog':
      return 0.94;
    case 'rain':
      return 0.84;
    case 'heavy_rain':
      return 0.74;
    case 'snow':
      return 0.65;
  }
}

export function getSurfaceGrip(surface: SurfaceType): { grip: number; drag: number } {
  switch (surface) {
    case 'asphalt':
    case 'bridge':
      return { grip: 1.0, drag: 0.015 };
    case 'sand':
      return { grip: 0.72, drag: 0.085 };
    case 'grass':
    case 'forest_floor':
      return { grip: 0.78, drag: 0.055 };
    case 'rock':
      return { grip: 0.82, drag: 0.06 };
    case 'water':
      return { grip: 0.45, drag: 0.35 };
  }
}

export function stepVehiclePhysics(
  state: VehicleState,
  input: VehicleInput,
  dtRaw: number,
  options: {
    weather: WeatherType;
    steeringSensitivity: number;
    obstacles?: ObstacleCollider[];
  },
): VehicleState {
  const dt = Math.min(Math.max(dtRaw, 0.0001), 0.05);
  const { weather, steeringSensitivity, obstacles } = options;

  // Forward and right unit vectors from current heading (heading 0 = +Z, +PI/2 = +X)
  const fwdX = Math.sin(state.heading);
  const fwdZ = Math.cos(state.heading);
  const rightX = Math.cos(state.heading);
  const rightZ = -Math.sin(state.heading);

  // Decompose current velocity into local car frame
  let vFwd = state.vx * fwdX + state.vz * fwdZ;
  let vLat = state.vx * rightX + state.vz * rightZ;

  // Release Park automatically when driver applies throttle or brake/reverse
  if (state.parked && (input.throttle > 0.05 || input.brake > 0.05)) {
    state.parked = false;
  }

  const ground = getDrivableHeight(state.x, state.z);
  const normal = getDrivableNormal(state.x, state.z);
  const surf = getSurfaceGrip(ground.surface);
  const weatherGrip = getWeatherGripMultiplier(weather);
  const airGripScale = state.airborne ? 0.06 : 1.0;
  const totalGrip = surf.grip * weatherGrip * airGripScale;

  // Speed-dependent steering limit: nimble at low speeds, rock-solid at 200+ km/h
  const absSpeed = Math.abs(vFwd);
  const speedRatio = clamp(absSpeed / 60, 0, 1);
  const maxSteerNow = lerp(BMW_SPECS.maxSteerRad, 0.13, Math.pow(speedRatio, 0.65));
  const targetSteer = clamp(-input.steer, -1, 1) * maxSteerNow * clamp(steeringSensitivity, 0.5, 1.5);
  const steerRate = lerp(8.5, 4.5, speedRatio);
  state.steerAngle += (targetSteer - state.steerAngle) * (1 - Math.exp(-steerRate * dt));

  // Determine longitudinal acceleration / braking / reverse
  let accelFwd = 0;
  let brakingLights = false;
  let reverseLights = false;

  if (state.parked) {
    vFwd = 0;
    vLat = 0;
  } else {
    if (!state.airborne) {
      // Deep-water hydro-lock: disable forward throttle until recovered or backed onto dry shore
      const effectiveThrottle = state.inDeepWater ? 0 : input.throttle;

      // Driving forward or stopped and pressing throttle
      if (effectiveThrottle > 0.01) {
        if (vFwd < -0.6) {
          // Braking from reverse
          accelFwd = 22 * totalGrip;
          brakingLights = true;
        } else {
          // Twin-turbo inline-6 acceleration curve (0-100 km/h in ~3.8s!)
          const speedNorm = clamp(vFwd / BMW_SPECS.maxForwardSpeedMs, 0, 1);
          const powerFactor = 1.0 - 0.62 * Math.pow(speedNorm, 1.35);
          const tractionCap = lerp(0.76, 1.0, surf.grip * weatherGrip);
          accelFwd = effectiveThrottle * 12.2 * powerFactor * tractionCap;
        }
      }

      if (input.brake > 0.01) {
        if (vFwd > 0.6) {
          // Strong M Carbon-Ceramic brakes
          accelFwd -= input.brake * 24.5 * totalGrip;
          brakingLights = true;
        } else {
          // Reverse gear engaged smoothly when stopped or moving backward (gentle crawl out of shore if needed)
          const revScale = state.inDeepWater ? 0.42 : 1.0;
          const revNorm = clamp(-vFwd / BMW_SPECS.maxReverseSpeedMs, 0, 1);
          accelFwd -= input.brake * 6.8 * revScale * (1 - revNorm * 0.85) * totalGrip;
          reverseLights = true;
        }
      }

      // Handbrake slows longitudinal speed & loosens rear lateral traction for controlled drift
      if (input.handbrake) {
        brakingLights = true;
        const hbDecel = 12.5 * totalGrip;
        if (Math.abs(vFwd) > 0.2) {
          accelFwd -= Math.sign(vFwd) * hbDecel;
        } else {
          vFwd = 0;
        }
      }

      // Realistic gravity slope pull along car forward axis (natural downhill roll & uphill load!)
      const slopeFwd = -(normal.nx * fwdX + normal.nz * fwdZ) * 9.81 * 0.88;
      accelFwd += slopeFwd;

      // Rolling resistance & engine braking on tarmac/grass/forest floor
      const rollingDrag = surf.drag * 9.81 * Math.sign(vFwd) * Math.min(1, Math.abs(vFwd));
      const engineBrake =
        input.throttle < 0.02 && input.brake < 0.02 && Math.abs(vFwd) > 0.2
          ? Math.sign(vFwd) * 1.25
          : 0;
      accelFwd -= rollingDrag + engineBrake;
    }

    // Aerodynamic drag acts both on ground and in air
    const aeroDrag = 0.00052 * vFwd * Math.abs(vFwd);
    accelFwd -= aeroDrag;

    vFwd += accelFwd * dt;

    // Prevent tiny creep oscillation near standstill on mild grades
    const mildGrade = Math.abs(normal.nx * fwdX + normal.nz * fwdZ) < 0.14;
    if (
      !state.airborne &&
      Math.abs(vFwd) < 0.08 &&
      input.throttle < 0.02 &&
      input.brake < 0.02 &&
      mildGrade
    ) {
      vFwd = 0;
    }

    vFwd = clamp(vFwd, -BMW_SPECS.maxReverseSpeedMs, BMW_SPECS.maxForwardSpeedMs);
  }

  // Lateral grip & bicycle-model yaw dynamics with controlled drift
  const wheelbase = 2.86; // BMW M4 G82 wheelbase in meters
  const steerSign = vFwd >= -0.05 ? 1 : -1;
  const speedForTurn = Math.min(Math.abs(vFwd), 65);

  // Target angular velocity from front wheel steer
  const kinematicYaw =
    speedForTurn > 0.15
      ? (Math.tan(state.steerAngle) * vFwd) / wheelbase
      : 0;

  // Drift amplification when handbrake held or high throttle + sharp steer on low grip
  const driftTrigger =
    input.handbrake && absSpeed > 5.5
      ? 1.0
      : clamp((absSpeed - 12) / 28, 0, 1) *
        Math.abs(input.steer) *
        input.throttle *
        clamp(1.05 - totalGrip, 0, 0.55) *
        1.5;

  const targetYawRate =
    kinematicYaw * (1 + driftTrigger * 0.45 * steerSign) * clamp(totalGrip + 0.18, 0.55, 1.05);

  const yawSmoothing = input.handbrake ? 5.5 : 10.5;
  state.yawRate += (targetYawRate - state.yawRate) * (1 - Math.exp(-yawSmoothing * dt));
  state.heading += state.yawRate * dt;

  // Lateral slip velocity + authentic lateral hillside gravity pull (feels alive on steep grass hills!)
  const lateralGripStrength = state.airborne
    ? 0.25
    : input.handbrake
      ? 2.1 * totalGrip
      : 8.4 * totalGrip;
  const slopeLat = state.airborne ? 0 : -(normal.nx * rightX + normal.nz * rightZ) * 9.81 * 0.52;
  const centrifugal = state.airborne ? 0 : state.yawRate * vFwd * (input.handbrake ? 0.36 : 0.08);
  vLat += (centrifugal + slopeLat) * dt;
  vLat *= Math.exp(-lateralGripStrength * dt);
  vLat = clamp(vLat, -18, 18);

  // Reconstruct world XZ velocity from updated heading
  const nFwdX = Math.sin(state.heading);
  const nFwdZ = Math.cos(state.heading);
  const nRightX = Math.cos(state.heading);
  const nRightZ = -Math.sin(state.heading);

  state.vx = nFwdX * vFwd + nRightX * vLat;
  state.vz = nFwdZ * vFwd + nRightZ * vLat;

  // Record road relationship before position integration for swept barrier collision containment
  const closestBefore = findClosestRoadPoint(state.x, state.z);

  // Integrate world position & accumulate trip distance
  const prevX = state.x;
  const prevZ = state.z;
  state.x += state.vx * dt;
  state.z += state.vz * dt;
  state.distanceMeters += Math.hypot(state.x - prevX, state.z - prevZ);

  // =========================================================================
  // CONTINUOUS ROADSIDE BARRIER & BRIDGE PARAPET COLLISIONS
  // =========================================================================
  let collisionImpulse = Math.max(0, state.collisionImpulse - dt * 2.8);
  let barrierHit = false;
  let closestAfter = findClosestRoadPoint(state.x, state.z);

  const applyRoadBarrierResponse = (
    nx: number,
    nz: number,
    wallNormalSign: number, // +1 pushes toward +n, -1 pushes toward -n
    clampedOffset: number,
  ) => {
    state.x = closestAfter.point.x + nx * clampedOffset;
    state.z = closestAfter.point.z + nz * clampedOffset;
    // Outward velocity into the barrier face (opposite of push-back direction)
    const intoX = -nx * wallNormalSign;
    const intoZ = -nz * wallNormalSign;
    const intoVel = state.vx * intoX + state.vz * intoZ;
    if (intoVel > 0) {
      // Remove normal component + gentle elastic deflection so car slides smoothly along guardrail
      state.vx -= intoX * intoVel * 1.16;
      state.vz -= intoZ * intoVel * 1.16;
      // Slight sliding rail friction without dead-stopping on glancing scrapes
      state.vx *= 0.94;
      state.vz *= 0.94;
      // Gently damp yaw rate so barriers stabilize the chassis instead of spinning it wildly
      state.yawRate *= 0.55;
      collisionImpulse = Math.max(collisionImpulse, clamp(intoVel / 16, 0.14, 0.85));
      barrierHit = true;
    }
  };

  if (closestAfter.point.isBridge) {
    // Solid steel-and-concrete bridge parapet walls on both edges
    const bridgeLimit = ROAD_HALF_WIDTH - 0.68;
    if (Math.abs(closestAfter.signedOffset) > bridgeLimit) {
      const sideSign = Math.sign(closestAfter.signedOffset);
      applyRoadBarrierResponse(
        closestAfter.point.nx,
        closestAfter.point.nz,
        -sideSign,
        sideSign * bridgeLimit,
      );
    }
  } else if (
    closestBefore.distance < BARRIER_OFFSET + 4.5 ||
    closestAfter.distance < BARRIER_OFFSET + 4.5
  ) {
    const carHalfWidth = 1.06;
    const innerLimit = BARRIER_OFFSET - carHalfWidth;
    const outerLimit = BARRIER_OFFSET + carHalfWidth;

    // Right-side roadside barrier (+BARRIER_OFFSET)
    if (closestAfter.point.rightBarrier !== 'none') {
      if (closestBefore.signedOffset <= BARRIER_OFFSET && closestAfter.signedOffset > innerLimit) {
        applyRoadBarrierResponse(closestAfter.point.nx, closestAfter.point.nz, -1, innerLimit);
      } else if (
        closestBefore.signedOffset >= BARRIER_OFFSET &&
        closestAfter.signedOffset < outerLimit
      ) {
        applyRoadBarrierResponse(closestAfter.point.nx, closestAfter.point.nz, 1, outerLimit);
      }
    }

    // Left-side roadside barrier (-BARRIER_OFFSET)
    if (closestAfter.point.leftBarrier !== 'none') {
      if (closestBefore.signedOffset >= -BARRIER_OFFSET && closestAfter.signedOffset < -innerLimit) {
        applyRoadBarrierResponse(closestAfter.point.nx, closestAfter.point.nz, 1, -innerLimit);
      } else if (
        closestBefore.signedOffset <= -BARRIER_OFFSET &&
        closestAfter.signedOffset > -outerLimit
      ) {
        applyRoadBarrierResponse(closestAfter.point.nx, closestAfter.point.nz, -1, -outerLimit);
      }
    }
  }

  // Soft natural mountain perimeter containment
  const distCenter = Math.hypot(state.x, state.z);
  const maxDriveRadius = WORLD_RADIUS * 0.82;
  if (distCenter > maxDriveRadius) {
    const nx = state.x / distCenter;
    const nz = state.z / distCenter;
    state.x = nx * maxDriveRadius;
    state.z = nz * maxDriveRadius;
    const outVel = state.vx * nx + state.vz * nz;
    if (outVel > 0) {
      state.vx -= nx * outVel * 1.2;
      state.vz -= nz * outVel * 1.2;
      state.yawRate *= 0.6;
      collisionImpulse = Math.max(collisionImpulse, clamp(outVel / 20, 0.15, 0.8));
    }
  }

  // Tree & boulder collisions (pushout + elastic rebound + bounded rotational yaw kick)
  if (obstacles && obstacles.length > 0) {
    const carRadius = 1.15;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const dx = state.x - obs.x;
      const dz = state.z - obs.z;
      const minDist = carRadius + obs.radius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        const overlap = minDist - d;
        state.x += nx * overlap;
        state.z += nz * overlap;
        const intoVel = -(state.vx * nx + state.vz * nz);
        if (intoVel > 0) {
          state.vx += nx * intoVel * 1.28;
          state.vz += nz * intoVel * 1.28;
          state.vx *= 0.82;
          state.vz *= 0.82;
          // Glancing off-center tree impact rotates chassis realistically without uncontrolled spin
          const sideHit = nx * nRightX + nz * nRightZ;
          state.yawRate += sideHit * clamp(intoVel * 0.1, 0.08, 1.35);
          state.suspVelocity -= clamp(intoVel * 0.08, 0.1, 1.2);
          collisionImpulse = Math.max(collisionImpulse, clamp(intoVel / 15, 0.2, 1.0));
        }
      }
    }
  }

  // Bound angular velocity so collisions never spin the car uncontrollably
  state.yawRate = clamp(state.yawRate, -3.2, 3.2);

  // =========================================================================
  // REALISTIC WATER PHYSICS & DEEP-WATER SHORELINE BOUNDARY
  // =========================================================================
  closestAfter = findClosestRoadPoint(state.x, state.z);
  const onBridgeDeck = closestAfter.point.isBridge && closestAfter.distance <= ROAD_HALF_WIDTH + 0.5;
  let waterDepth = 0;
  let inDeepWater = state.inDeepWater;
  let waterSplashIntensity = 0;
  let activeWaterY = -999;

  if (onBridgeDeck) {
    waterDepth = 0;
    inDeepWater = false;
    waterSplashIntensity = 0;
  } else {
    let contact = getWaterContactAt(state.x, state.z);
    if (contact.inWater) {
      activeWaterY = contact.waterY;
      waterDepth = contact.waterDepth;
      const worldSpeed = Math.hypot(state.vx, state.vz);

      if (waterDepth > 0.52) {
        // Strict deep-water shoreline boundary: push back toward dry land so car NEVER drives across or under lakes!
        const intoShore = -(state.vx * contact.shoreNormalX + state.vz * contact.shoreNormalZ);
        if (intoShore > 0) {
          state.vx += contact.shoreNormalX * intoShore * 1.1;
          state.vz += contact.shoreNormalZ * intoShore * 1.1;
        }
        // Iteratively nudge back to max permissible wading depth (~0.56m) even if entering at high speed
        for (let iter = 0; iter < 5 && contact.inWater && contact.waterDepth > 0.58; iter++) {
          const pushStep = Math.min(1.8, (contact.waterDepth - 0.54) * 2.8 + 0.35);
          state.x += contact.shoreNormalX * pushStep;
          state.z += contact.shoreNormalZ * pushStep;
          contact = getWaterContactAt(state.x, state.z);
        }
        waterDepth = contact.inWater ? contact.waterDepth : 0;
        activeWaterY = contact.inWater ? contact.waterY : activeWaterY;

        // Heavy hydrodynamic braking & engine hydro-lock stop in deep water
        const deepDrag = Math.exp(-5.5 * dt);
        state.vx *= deepDrag;
        state.vz *= deepDrag;
        state.yawRate *= Math.exp(-4.5 * dt);
        inDeepWater = waterDepth > 0.48;
        waterSplashIntensity = clamp(worldSpeed / 9 + 0.3, 0.25, 1.0);
        if (worldSpeed > 5.5) {
          collisionImpulse = Math.max(collisionImpulse, clamp(worldSpeed / 26, 0.16, 0.6));
        }
      } else {
        // Shallow shoreline wading (0.04m .. 0.52m): realistic resistance + tire spray splash
        const wadeDrag = Math.exp(-clamp(waterDepth * 4.4, 0.45, 2.7) * dt);
        state.vx *= wadeDrag;
        state.vz *= wadeDrag;
        waterSplashIntensity =
          worldSpeed > 1.2
            ? clamp((worldSpeed / 14) * clamp(waterDepth / 0.34, 0.28, 1.0), 0, 1)
            : 0;
        if (waterDepth < 0.38) {
          inDeepWater = false;
        }
      }
    } else {
      waterDepth = 0;
      inDeepWater = false;
      waterSplashIntensity = 0;
    }
  }

  // =========================================================================
  // 4-WHEEL TERRAIN CONTACT, GRAVITY AIRTIME JUMPS & SPRING-DAMPER SUSPENSION
  // =========================================================================
  const halfWb = 1.43; // BMW M4 half wheelbase
  const halfTrack = 0.84; // BMW M4 half track width

  const hFL = getDrivableHeight(
    state.x + nFwdX * halfWb - nRightX * halfTrack,
    state.z + nFwdZ * halfWb - nRightZ * halfTrack,
  ).height;
  const hFR = getDrivableHeight(
    state.x + nFwdX * halfWb + nRightX * halfTrack,
    state.z + nFwdZ * halfWb + nRightZ * halfTrack,
  ).height;
  const hRL = getDrivableHeight(
    state.x - nFwdX * halfWb - nRightX * halfTrack,
    state.z - nFwdZ * halfWb - nRightZ * halfTrack,
  ).height;
  const hRR = getDrivableHeight(
    state.x - nFwdX * halfWb + nRightX * halfTrack,
    state.z - nFwdZ * halfWb + nRightZ * halfTrack,
  ).height;

  const finalGround = getDrivableHeight(state.x, state.z);
  const contactGroundY = (hFL + hFR + hRL + hRR) * 0.25;
  const prevY = state.y;

  // Compute expected ground rise/drop rate under moving vehicle
  const groundDeltaY = contactGroundY - prevY;
  const predictedAirY = prevY + state.vy * dt - 0.5 * 9.81 * dt * dt;

  if (state.airborne) {
    // Parabolic free-fall under gravity until tires reconnect with terrain
    state.vy -= 9.81 * dt;
    state.y += state.vy * dt;
    if (state.y <= contactGroundY) {
      const impactSpeed = Math.max(0, -state.vy);
      state.y = contactGroundY;
      state.vy = 0;
      state.airborne = false;
      // Convert vertical touchdown velocity into physical suspension compression & camera shock
      state.suspVelocity -= clamp(impactSpeed * 0.36, 0, 2.4);
      if (impactSpeed > 2.2) {
        collisionImpulse = Math.max(collisionImpulse, clamp((impactSpeed - 1.5) / 10, 0.15, 0.85));
      }
    }
  } else {
    // Check if cresting a steep off-road hill fast enough to launch smoothly into airtime
    const crestDrop = predictedAirY - contactGroundY;
    if (crestDrop > 0.22 && absSpeed > 18 && !finalGround.isOnRoad && waterDepth < 0.05) {
      state.airborne = true;
      state.vy -= 9.81 * dt;
      state.y = predictedAirY;
    } else {
      // Firmly planted: update vertical velocity from terrain slope following
      state.vy = clamp(groundDeltaY / dt, -14, 14);
      state.y = lerp(state.y, contactGroundY, 1 - Math.exp(-26 * dt));
      // Never allow chassis floor to sink underneath water surface
      if (activeWaterY > -900) {
        state.y = Math.max(state.y, activeWaterY - 0.38);
      }
      // Off-road surface micro-bumps excite the suspension physically on grass & forest floors
      if (!finalGround.isOnRoad && absSpeed > 3 && waterDepth < 0.05) {
        const bumpWave =
          Math.sin(state.x * 0.75 + state.z * 0.62) *
          Math.cos(state.x * 1.4 - state.z * 1.15);
        state.suspVelocity += bumpWave * clamp(absSpeed / 25, 0, 1.2) * 0.75 * dt;
      }
    }
  }

  // Hooke's Law spring-damper vertical chassis bounce (k=72, c=13)
  const springAccel = -72 * state.suspensionBounce - 13 * state.suspVelocity;
  state.suspVelocity += springAccel * dt;
  state.suspensionBounce = clamp(state.suspensionBounce + state.suspVelocity * dt, -0.14, 0.12);

  // Per-wheel suspension travel (each tire conforms independently to bumpy hill terrain!)
  const wheelTargets: [number, number, number, number] = state.airborne
    ? [-0.11, -0.11, -0.11, -0.11] // wheels droop downward cleanly while airborne!
    : [
        clamp(hFL - contactGroundY - state.suspensionBounce, -0.12, 0.12),
        clamp(hFR - contactGroundY - state.suspensionBounce, -0.12, 0.12),
        clamp(hRL - contactGroundY - state.suspensionBounce, -0.12, 0.12),
        clamp(hRR - contactGroundY - state.suspensionBounce, -0.12, 0.12),
      ];
  const wheelLerp = 1 - Math.exp(-18 * dt);
  for (let i = 0; i < 4; i++) {
    state.wheelCompression[i] = lerp(state.wheelCompression[i], wheelTargets[i], wheelLerp);
  }

  // True 4-corner terrain contact plane pitch & roll (handles steep rolling hills accurately!)
  const frontAvgY = (hFL + hFR) * 0.5;
  const rearAvgY = (hRL + hRR) * 0.5;
  const leftAvgY = (hFL + hRL) * 0.5;
  const rightAvgY = (hFR + hRR) * 0.5;

  const terrainPitch = state.airborne
    ? clamp(-Math.atan2(state.vy, Math.max(8, absSpeed)) * 0.65, -0.32, 0.32)
    : Math.atan2(rearAvgY - frontAvgY, halfWb * 2);
  const terrainRoll = state.airborne
    ? state.roll * 0.96
    : Math.atan2(rightAvgY - leftAvgY, halfTrack * 2);

  // Dynamic weight transfer (nose lifts under hard throttle, dives under braking, leans in corners)
  const targetBodyPitch = state.airborne ? 0 : clamp(-accelFwd * 0.0046, -0.062, 0.072);
  const targetBodyRoll = state.airborne ? 0 : clamp(state.yawRate * vFwd * 0.0044, -0.088, 0.088);
  const suspLerp = 1 - Math.exp(-9.5 * dt);
  state.bodyPitchOffset = lerp(state.bodyPitchOffset, targetBodyPitch, suspLerp);
  state.bodyRollOffset = lerp(state.bodyRollOffset, targetBodyRoll, suspLerp);

  const orientLerp = state.airborne ? 1 - Math.exp(-4.5 * dt) : 1 - Math.exp(-14 * dt);
  state.pitch = lerp(state.pitch, clamp(terrainPitch + state.bodyPitchOffset, -0.58, 0.58), orientLerp);
  state.roll = lerp(state.roll, clamp(terrainRoll + state.bodyRollOffset, -0.55, 0.55), orientLerp);

  // Recompute forward speed & wheel rotation
  const finalVFwd = state.vx * nFwdX + state.vz * nFwdZ;
  state.speedMs = finalVFwd;
  state.speedKmh = Math.abs(finalVFwd) * 3.6;
  state.wheelSpin += (finalVFwd / BMW_SPECS.wheelRadius) * dt;
  state.lateralSlip = vLat;
  state.driftIntensity = state.airborne
    ? 0
    : clamp(
        (Math.abs(vLat) - 1.2) / 7.2 + (input.handbrake && Math.abs(finalVFwd) > 4 ? 0.45 : 0),
        0,
        1,
      );
  state.brakingLights = brakingLights;
  state.reverseLights = reverseLights;
  state.surface = waterDepth > 0.06 ? 'water' : finalGround.surface;
  state.offRoad = !finalGround.isOnRoad;
  state.region = closestAfter.point.region;
  state.collisionImpulse = collisionImpulse;
  state.waterDepth = waterDepth;
  state.inDeepWater = inDeepWater;
  state.waterSplashIntensity = waterSplashIntensity;
  state.barrierHit = barrierHit;

  // Automatic 8-speed gearbox & RPM simulation
  updateGearboxAndRpm(state, input, dt);

  return state;
}

function updateGearboxAndRpm(state: VehicleState, input: VehicleInput, dt: number): void {
  if (state.parked) {
    state.gearIndex = 0;
    state.gearMode = 'P';
    state.gearDisplay = 'P';
    state.rpm = lerp(state.rpm, BMW_SPECS.idleRpm, 1 - Math.exp(-8 * dt));
    return;
  }

  if (state.speedMs < -0.35 || (state.reverseLights && state.speedMs <= 0.1)) {
    state.gearIndex = -1;
    state.gearMode = 'R';
    state.gearDisplay = 'R';
    const revFrac = clamp(Math.abs(state.speedMs) / BMW_SPECS.maxReverseSpeedMs, 0, 1);
    const targetRpm = lerp(1100, 5200, revFrac) + input.brake * 450;
    state.rpm = lerp(state.rpm, clamp(targetRpm, BMW_SPECS.idleRpm, BMW_SPECS.maxRpm), 1 - Math.exp(-10 * dt));
    return;
  }

  const absV = Math.abs(state.speedMs);
  if (absV < 0.15 && input.throttle < 0.03 && input.brake < 0.03) {
    state.gearIndex = 0;
    state.gearMode = 'N';
    state.gearDisplay = 'N';
    state.rpm = lerp(state.rpm, BMW_SPECS.idleRpm, 1 - Math.exp(-7 * dt));
    return;
  }

  if (state.inDeepWater && Math.abs(state.speedMs) < 1.2 && input.brake < 0.05) {
    state.gearIndex = 0;
    state.gearMode = 'N';
    state.gearDisplay = 'N';
    state.rpm = lerp(state.rpm, BMW_SPECS.idleRpm, 1 - Math.exp(-6 * dt));
    return;
  }

  // Drive gears D1..D8 with hysteresis
  const thresholds = BMW_SPECS.gearSpeeds;
  const prevGear = clamp(state.gearIndex, 1, 8);
  let gear = prevGear;
  while (gear < 8 && absV > thresholds[gear]) {
    gear++;
  }
  while (gear > 1 && absV < thresholds[gear - 1] * 0.82) {
    gear--;
  }

  state.gearIndex = gear;
  state.gearMode = 'D';
  state.gearDisplay = `D${gear}` as GearDisplay;

  const lowV = gear === 1 ? 0 : thresholds[gear - 1] * 0.62;
  const highV = thresholds[gear];
  const gearFrac = clamp((absV - lowV) / Math.max(1, highV - lowV), 0, 1);
  const baseLowRpm = gear === 1 ? 1050 : 2150;
  const loadRpm = input.throttle * 580 + state.driftIntensity * 720;
  const targetRpm = lerp(baseLowRpm, BMW_SPECS.redlineRpm + 240, gearFrac) + loadRpm;

  // Smooth response: crisp rise under throttle, realistic natural drop on upshift or off-throttle
  const rpmRate = gear > prevGear ? 16 : input.throttle > 0.1 ? 11.5 : 7.5;
  state.rpm = lerp(
    state.rpm,
    clamp(targetRpm, BMW_SPECS.idleRpm, BMW_SPECS.maxRpm),
    1 - Math.exp(-rpmRate * dt),
  );
}
