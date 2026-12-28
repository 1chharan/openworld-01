import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_RIVERS,
  findClosestRoadPoint,
  getRoadTotalLength,
  LAKES,
  RIVER_SAMPLES,
  ROAD_SAMPLES,
  sampleRoadAt,
  WATERFALL,
  WORLD_RADIUS,
} from './roadNetwork';
import { getDrivableHeight, getForestClusterDensity, getWaterContactAt } from './terrain';
import { createGraphicsPreset, mergeSettings } from '../systems/storage';

test('scenic road loop is significantly expanded (6.4km world), continuous, and connects all 4 natural regions', () => {
  const totalLen = getRoadTotalLength();
  assert.ok(WORLD_RADIUS >= 3000, `expected expanded world radius >= 3000, got ${WORLD_RADIUS}`);
  assert.ok(totalLen > 10000, `expected expanded scenic highway (> 10000m), got ${totalLen}`);

  const regions = new Set(ROAD_SAMPLES.map((p) => p.region));
  assert.equal(regions.has('mountain'), true);
  assert.equal(regions.has('forest'), true);
  assert.equal(regions.has('lake'), true);
  assert.equal(regions.has('meadow'), true);

  const bridgeSegments = ROAD_SAMPLES.filter((p) => p.isBridge);
  assert.ok(bridgeSegments.length > 12, 'road should include bridge segments over lakes and rivers');

  assert.ok(LAKES.length >= 6, `expected >= 6 natural lakes/ponds, got ${LAKES.length}`);
  assert.ok(ALL_RIVERS.length >= 2, `expected >= 2 flowing rivers, got ${ALL_RIVERS.length}`);
  assert.ok(RIVER_SAMPLES.length >= 50, 'primary river should have rich smooth samples');
  assert.ok(WATERFALL.topY > WATERFALL.bottomY + 12, 'waterfall should cascade down a cliff');

  // Verify all 4 continuous roadside barrier types exist along the highway
  const barrierTypes = new Set<string>();
  for (const p of ROAD_SAMPLES) {
    barrierTypes.add(p.leftBarrier);
    barrierTypes.add(p.rightBarrier);
  }
  assert.equal(barrierTypes.has('timber_fence'), true);
  assert.equal(barrierTypes.has('metal_guardrail'), true);
  assert.equal(barrierTypes.has('concrete_wall'), true);
  assert.equal(barrierTypes.has('bridge_rail'), true);
});

test('starting ridge road runs smoothly downhill toward Emerald Mirror Lake', () => {
  const start = sampleRoadAt(0);
  const ahead = sampleRoadAt(0.06);
  const mainLake = LAKES[0];
  assert.ok(
    start.y > ahead.y + 8,
    `expected road at start (${start.y.toFixed(1)}m) to descend smoothly toward lake (${ahead.y.toFixed(1)}m)`,
  );
  const startDistToLake = Math.hypot(start.x - mainLake.x, start.z - mainLake.z);
  const aheadDistToLake = Math.hypot(ahead.x - mainLake.x, ahead.z - mainLake.z);
  assert.ok(
    aheadDistToLake < startDistToLake,
    `expected road direction to head straight toward Emerald Mirror Lake`,
  );
});

test('bridges stay safely above water surfaces', () => {
  const mainLake = LAKES[0];
  const bridgePoints = ROAD_SAMPLES.filter((p) => p.isBridge);
  for (const bp of bridgePoints) {
    const surface = getDrivableHeight(bp.x, bp.z);
    assert.equal(surface.surface, 'bridge');
    assert.ok(
      surface.height >= mainLake.waterY + 2.0,
      `bridge height ${surface.height} should be safely above water ${mainLake.waterY}`,
    );
  }
});

test('water contact lookup detects lake interior and computes outward shoreline normals', () => {
  const lake = LAKES[0];
  const nearShoreX = lake.x + lake.rx * 0.78;
  const nearShoreZ = lake.z;
  const contact = getWaterContactAt(nearShoreX, nearShoreZ);
  assert.equal(contact.inWater, true);
  assert.ok(contact.waterDepth > 0.5, `expected deep water inside lake, got ${contact.waterDepth}`);
  // Outward shoreline normal at +X side of lake must point toward +X (dry land)
  assert.ok(contact.shoreNormalX > 0.85, `expected outward +X shore normal, got ${contact.shoreNormalX}`);
});

test('closest road lookup accurately snaps back to sampled highway points', () => {
  const pt = sampleRoadAt(0.35);
  const res = findClosestRoadPoint(pt.x + pt.nx * 2.0, pt.z + pt.nz * 2.0);
  assert.ok(Math.abs(res.distance - 2.0) < 0.5, `expected distance ~2.0m, got ${res.distance}`);
});

test('organic woodland cluster mask creates both dense forest copses and sweeping open meadows', () => {
  let denseCount = 0;
  let openCount = 0;
  for (let x = -1500; x <= 1500; x += 150) {
    for (let z = -1500; z <= 1500; z += 150) {
      const d = getForestClusterDensity(x, z);
      assert.ok(d >= 0 && d <= 1, `cluster density out of [0,1]: ${d}`);
      if (d > 0.65) denseCount++;
      if (d < 0.25) openCount++;
    }
  }
  assert.ok(denseCount >= 12, `expected dense woodland clusters, got ${denseCount}`);
  assert.ok(openCount >= 20, `expected broad open hills/meadows, got ${openCount}`);
});

test('graphics presets and settings merging preserve schema defaults including expanded viewDistance', () => {
  const low = createGraphicsPreset('low');
  const med = createGraphicsPreset('medium');
  const high = createGraphicsPreset('high');
  const ultra = createGraphicsPreset('ultra');
  assert.ok(ultra.viewDistance >= 2600 && ultra.viewDistance > low.viewDistance);
  assert.equal(low.shadowQuality, 'off');
  assert.equal(ultra.shadowQuality, 'high');
  assert.equal(low.waterQuality, 'low');
  assert.equal(med.waterQuality, 'medium');
  assert.equal(high.waterQuality, 'high');
  assert.equal(ultra.waterQuality, 'high');

  const merged = mergeSettings({ weather: 'snow' });
  assert.equal(merged.weather, 'snow');
  assert.equal(merged.customization.paintColor, '#134e9e');
  assert.equal(merged.keyBindings.accelerate, 'KeyW');
});



