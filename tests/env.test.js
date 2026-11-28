import test from 'node:test';
import assert from 'node:assert/strict';

import { computeSpeedOfSound } from '../src/services/weather/speedOfSound.js';

test('computeSpeedOfSound: calculates physical speed of sound in air', () => {
  assert.equal(computeSpeedOfSound(0), 331.3);
  assert.equal(computeSpeedOfSound(20), 343.4);
  assert.equal(computeSpeedOfSound(30), 349.5);
  assert.equal(computeSpeedOfSound(NaN), 343.4);
});
