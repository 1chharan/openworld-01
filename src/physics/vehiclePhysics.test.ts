import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAutodriveInput,
  computeRoadPreviewCurve,
  createInitialVehicleState,
  getWeatherGripMultiplier,
  stepVehiclePhysics,
} from './vehiclePhysics';
import {
  BARRIER_OFFSET,
  findClosestRoadPoint,
  LAKES,
} from '../world/roadNetwork';
import { getDrivableHeight } from '../world/terrain';

test('vehicle starts parked on the road with idle RPM and gear P', () => {
  const car = createInitialVehicleState(0);
  assert.equal(car.parked, true);
  assert.equal(car.gearDisplay, 'P');
  assert.equal(car.speedKmh, 0);
  assert.equal(car.distanceMeters, 0);
  assert.equal(car.offRoad, false);
  assert.equal(car.airborne, false);
  assert.equal(car.wheelCompression.length, 4);
  assert.ok(car.rpm >= 800 && car.rpm <= 950);
});

test('throttle accelerates the BMW smoothly, accumulates distance, and upshifts gears', () => {
  const car = createInitialVehicleState(0);
  for (let i = 0; i < 180; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
  }
  assert.equal(car.parked, false);
  assert.ok(car.speedKmh > 75, `expected speed > 75 km/h after 3s full throttle, got ${car.speedKmh}`);
  assert.ok(car.distanceMeters > 35, `expected odometer distance > 35m, got ${car.distanceMeters}`);
  assert.equal(car.gearMode, 'D');
  assert.ok(car.gearIndex >= 2, `expected gear >= 2, got ${car.gearIndex}`);
  assert.ok(car.rpm > 2000, `expected elevated RPM, got ${car.rpm}`);
  assert.ok(car.wheelSpin > 10, 'wheels should rotate forward');
});

test('braking stops the car and holding brake engages reverse gear R', () => {
  const car = createInitialVehicleState(0);
  // Accelerate first
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
  }
  const peakSpeed = car.speedKmh;
  assert.ok(peakSpeed > 25);

  // Brake to stop and continue into reverse
  for (let i = 0; i < 160; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0, brake: 1, steer: 0, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
  }
  assert.ok(car.speedMs < -2, `expected reverse velocity < -2 m/s, got ${car.speedMs}`);
  assert.equal(car.gearMode, 'R');
  assert.equal(car.gearDisplay, 'R');
  assert.equal(car.reverseLights, true);
});

test('steering turns heading and handbrake produces controlled lateral drift', () => {
  const car = createInitialVehicleState(0.75); // Meadows straight/sweeper
  const startHeading = car.heading;

  // Build speed
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
  }

  // Initiate steering + handbrake
  for (let i = 0; i < 30; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0.4, brake: 0, steer: 1, handbrake: true },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
  }

  assert.notEqual(car.heading, startHeading, 'car heading should turn');
  assert.ok(car.driftIntensity > 0.25, `expected drift intensity > 0.25, got ${car.driftIntensity}`);
});

test('autodrive cruises smoothly along the scenic downhill road while staying on tarmac', () => {
  const car = createInitialVehicleState(0);
  for (let i = 0; i < 300; i++) {
    const input = computeAutodriveInput(car, 72);
    stepVehiclePhysics(car, input, 1 / 60, { weather: 'clear', steeringSensitivity: 1.0 });
  }
  assert.ok(car.speedKmh > 45 && car.speedKmh < 90, `expected smooth cruise speed, got ${car.speedKmh}`);
  assert.ok(car.distanceMeters > 45, `expected autodrive distance > 45m, got ${car.distanceMeters}`);
  assert.equal(car.offRoad, false, 'autodrive should stay cleanly on the paved road');
});

test('weather reduces traction logically from clear to rain to snow', () => {
  const clearGrip = getWeatherGripMultiplier('clear');
  const rainGrip = getWeatherGripMultiplier('rain');
  const heavyRainGrip = getWeatherGripMultiplier('heavy_rain');
  const snowGrip = getWeatherGripMultiplier('snow');

  assert.ok(clearGrip > rainGrip);
  assert.ok(rainGrip > heavyRainGrip);
  assert.ok(heavyRainGrip > snowGrip);
});

test('airborne vehicle falls under gravity and compresses spring-damper suspension on touchdown', () => {
  const car = createInitialVehicleState(0);
  const groundY = car.y;
  car.y = groundY + 2.6;
  car.vy = 1.2;
  car.airborne = true;

  let sawFalling = false;
  let sawLandingCompression = false;

  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0.2, brake: 0, steer: 0, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
    if (car.airborne && car.vy < -1.0) sawFalling = true;
    if (!car.airborne && (Math.abs(car.suspensionBounce) > 0.015 || Math.abs(car.suspVelocity) > 0.05)) {
      sawLandingCompression = true;
    }
  }

  assert.equal(sawFalling, true, 'airborne vehicle should accelerate downward under gravity');
  assert.equal(car.airborne, false, 'vehicle should settle back onto terrain');
  assert.equal(sawLandingCompression, true, 'landing should trigger spring-damper suspension compression');
  assert.ok(Number.isFinite(car.y) && Number.isFinite(car.pitch) && Number.isFinite(car.roll));
});

test('off-road hillside driving articulates 4-wheel suspension and maintains valid road preview curve', () => {
  const car = createInitialVehicleState(0);
  for (let i = 0; i < 180; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0.75, brake: 0, steer: i < 45 ? -0.8 : 0.15, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
  }

  for (let w = 0; w < 4; w++) {
    assert.ok(Number.isFinite(car.wheelCompression[w]), `wheel ${w} compression must be finite`);
    assert.ok(Math.abs(car.wheelCompression[w]) <= 0.25, `wheel ${w} travel must remain bounded`);
  }

  const curve = computeRoadPreviewCurve(car, 0.35);
  assert.equal(curve.length, 7);
  assert.equal(curve[0].y, 0);
  assert.equal(curve[6].y, 1);
  for (const pt of curve) {
    assert.ok(Number.isFinite(pt.x) && pt.x >= -1 && pt.x <= 1, `curve x out of bounds: ${pt.x}`);
    assert.ok(Number.isFinite(pt.y) && pt.y >= 0 && pt.y <= 1, `curve y out of bounds: ${pt.y}`);
  }
});

test('roadside barriers solidly contain the vehicle without pass-through or uncontrolled spin', () => {
  // Spawn on the starting ridge where leftBarrier is a continuous timber fence
  const car = createInitialVehicleState(0.02);
  let sawBarrierHit = false;
  let maxAbsYawRate = 0;

  // Accelerate and steer hard left directly into the continuous roadside barrier
  for (let i = 0; i < 180; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0.9, brake: 0, steer: -0.75, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
    if (car.barrierHit) sawBarrierHit = true;
    maxAbsYawRate = Math.max(maxAbsYawRate, Math.abs(car.yawRate));
    const closest = findClosestRoadPoint(car.x, car.z);
    if (closest.point.leftBarrier !== 'none') {
      assert.ok(
        closest.signedOffset >= -(BARRIER_OFFSET + 0.15),
        `car passed through left roadside barrier! signedOffset=${closest.signedOffset.toFixed(2)}`,
      );
    }
  }

  assert.equal(sawBarrierHit, true, 'expected vehicle to collide solidly with roadside barrier');
  assert.ok(maxAbsYawRate <= 3.25, `expected bounded yawRate after barrier impact, got ${maxAbsYawRate}`);
});

test('deep water shoreline strictly blocks the car from driving across lakes and triggers splash/hydro-lock', () => {
  const lake = LAKES[0];
  const car = createInitialVehicleState(0);
  // Position car on dry shore facing straight toward Emerald Mirror Lake center
  const startX = lake.x + lake.rx * 1.16;
  const startZ = lake.z;
  car.x = startX;
  car.z = startZ;
  car.y = getDrivableHeight(startX, startZ).height;
  car.heading = -Math.PI / 2; // pointing toward -X (into the lake)
  car.parked = false;

  let sawSplash = false;
  let sawDeepWaterStop = false;

  for (let i = 0; i < 280; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 1.0, brake: 0, steer: 0, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
    if (car.waterSplashIntensity > 0.08) sawSplash = true;
    if (car.inDeepWater) sawDeepWaterStop = true;

    // Car must NEVER cross deep into the lake center or sink underneath water
    const distToLakeCenter = Math.hypot((car.x - lake.x) / lake.rx, (car.z - lake.z) / lake.rz);
    assert.ok(
      distToLakeCenter > 0.72,
      `car entered deep lake interior! normalized dist=${distToLakeCenter.toFixed(3)}`,
    );
    assert.ok(
      car.y >= lake.waterY - 0.55,
      `car submerged underneath water surface! y=${car.y.toFixed(2)}, waterY=${lake.waterY}`,
    );
  }

  assert.equal(sawSplash, true, 'expected tire splash effect when entering shoreline water');
  assert.equal(sawDeepWaterStop, true, 'expected deep-water hydro-lock stop at shoreline');
  assert.ok(car.speedKmh < 8, `expected car stopped/nearly stopped in deep water, got ${car.speedKmh.toFixed(1)} km/h`);
});

test('off-throttle deceleration drops RPM smoothly back toward idle', () => {
  const car = createInitialVehicleState(0);
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
  }
  const highRpm = car.rpm;
  assert.ok(highRpm > 3200, `expected high RPM under throttle, got ${highRpm}`);

  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0, brake: 0.9, steer: 0, handbrake: false },
      1 / 60,
      { weather: 'clear', steeringSensitivity: 1.0 },
    );
  }
  assert.ok(car.rpm < highRpm - 1500, `expected RPM to drop significantly on braking, got ${car.rpm} vs ${highRpm}`);
});



