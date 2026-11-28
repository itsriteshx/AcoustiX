/**
 * Pure JavaScript acoustic physics helpers (testable in Node without RN/Expo).
 */

/**
 * Computes the physical speed of sound in air:
 *   c = 331.3 + 0.606 * T(°C) m/s
 *
 * @param {number} tempCelsius
 * @returns {number}
 */
export function computeSpeedOfSound(tempCelsius = 20) {
  const t = Number(tempCelsius);
  if (!Number.isFinite(t)) return 343.4;
  return Number((331.3 + 0.606 * t).toFixed(1));
}
