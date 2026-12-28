import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeActiveRainDrops,
  computeRainStreakTilt,
  computeTyreSprayIntensity,
  getRainQualityProfile,
} from './rainConfig';

test('rain quality profile scales monotonically from low to ultra presets', () => {
  const low = getRainQualityProfile('low');
  const med = getRainQualityProfile('medium');
  const high = getRainQualityProfile('high');
  const ultra = getRainQualityProfile('ultra');

  assert.ok(low.maxRainDrops < med.maxRainDrops);
  assert.ok(med.maxRainDrops < high.maxRainDrops);
  assert.ok(high.maxRainDrops < ultra.maxRainDrops);

  assert.equal(low.puddleEnabled, false);
  assert.equal(low.puddleRipples, false);
  assert.equal(low.tyreSprayEnabled, false);
  assert.equal(low.windshieldDropletsEnabled, false);

  assert.equal(med.puddleEnabled, true);
  assert.equal(med.puddleRipples, false);
  assert.equal(med.tyreSprayEnabled, true);
  assert.equal(med.windshieldDropletsEnabled, true);

  assert.equal(high.puddleRipples, true);
  assert.ok(high.puddleReflectionStrength > med.puddleReflectionStrength);
  assert.ok(ultra.puddleReflectionStrength > high.puddleReflectionStrength);

  assert.ok(ultra.maxTyreSprayParticles > high.maxTyreSprayParticles);
  assert.ok(high.maxTyreSprayParticles > med.maxTyreSprayParticles);
  assert.ok(ultra.windshieldDetail > high.windshieldDetail);
  assert.ok(high.windshieldDetail > med.windshieldDetail);
});

test('computeActiveRainDrops respects zero rain and software WebGL cap', () => {
  assert.equal(computeActiveRainDrops(2400, 0, false), 0);
  assert.equal(computeActiveRainDrops(2400, 0.01, false), 0);
  assert.ok(computeActiveRainDrops(2400, 0.65, false) < computeActiveRainDrops(2400, 1.0, false));
  assert.equal(computeActiveRainDrops(3800, 1.0, true), 900);
});

test('computeTyreSprayIntensity requires wet road, paved surface, and sufficient speed', () => {
  assert.equal(computeTyreSprayIntensity(0, 1.0, false, false, false), 0);
  assert.equal(computeTyreSprayIntensity(90, 0.1, false, false, false), 0);
  assert.equal(computeTyreSprayIntensity(90, 1.0, true, false, false), 0);
  assert.equal(computeTyreSprayIntensity(90, 1.0, false, true, false), 0);
  assert.equal(computeTyreSprayIntensity(90, 1.0, false, false, true), 0);

  const moderate = computeTyreSprayIntensity(50, 0.75, false, false, false);
  const heavyFast = computeTyreSprayIntensity(130, 1.0, false, false, false);
  assert.ok(moderate > 0 && moderate < heavyFast);
  assert.equal(heavyFast, 1);
});

test('computeRainStreakTilt grows cleanly with vehicle speed and caps at high velocity', () => {
  assert.equal(computeRainStreakTilt(0), 0);
  assert.ok(computeRainStreakTilt(20) > computeRainStreakTilt(10));
  assert.equal(computeRainStreakTilt(120), computeRainStreakTilt(60));
});
