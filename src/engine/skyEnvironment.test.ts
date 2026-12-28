import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldUpdateSkyEnvMap,
  SKY_ENV_HOUR_THRESHOLD,
  SkyEnvSnapshot,
  wrappedHourDelta,
} from './skyEnvironment';

function snap(overrides: Partial<SkyEnvSnapshot> = {}): SkyEnvSnapshot {
  return {
    hours: 9.6,
    weather: 'clear',
    topR: 0.32,
    topG: 0.59,
    topB: 0.92,
    horR: 0.76,
    horG: 0.88,
    horB: 0.98,
    ...overrides,
  };
}

test('wrappedHourDelta handles midnight wraparound correctly', () => {
  assert.ok(Math.abs(wrappedHourDelta(23.9, 0.1) - 0.2) < 1e-6);
  assert.ok(Math.abs(wrappedHourDelta(0.1, 23.9) - 0.2) < 1e-6);
  assert.ok(Math.abs(wrappedHourDelta(6.0, 18.0) - 12.0) < 1e-6);
  assert.equal(wrappedHourDelta(9.6, 9.6), 0);
});

test('shouldUpdateSkyEnvMap skips tiny per-frame drifts and updates on noticeable changes', () => {
  const base = snap();
  // First bake always runs
  assert.equal(shouldUpdateSkyEnvMap(null, base), true);

  // Small frame-to-frame time drift should NOT regenerate PMREM
  assert.equal(shouldUpdateSkyEnvMap(base, snap({ hours: base.hours + 0.01 })), false);
  assert.equal(shouldUpdateSkyEnvMap(base, snap({ hours: base.hours + 0.2 })), false);

  // Noticeable time-of-day shift (>= threshold) DOES regenerate PMREM
  assert.equal(
    shouldUpdateSkyEnvMap(base, snap({ hours: base.hours + SKY_ENV_HOUR_THRESHOLD + 0.01 })),
    true,
  );

  // Midnight wrap small step should NOT regenerate
  assert.equal(shouldUpdateSkyEnvMap(snap({ hours: 23.95 }), snap({ hours: 0.05 })), false);

  // Weather change DOES regenerate
  assert.equal(shouldUpdateSkyEnvMap(base, snap({ weather: 'heavy_rain' })), true);

  // Noticeable sky color shift DOES regenerate
  assert.equal(
    shouldUpdateSkyEnvMap(base, snap({ horR: 0.85, horG: 0.45, horB: 0.25 })),
    true,
  );
});
