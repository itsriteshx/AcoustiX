import AsyncStorage from '@react-native-async-storage/async-storage';
import { computeSpeedOfSound } from './speedOfSound.js';

export { computeSpeedOfSound };

const ENV_CACHE_KEY = '@acoustitape_env_cache';

/**
 * Fetches live temperature & relative humidity from Open-Meteo API
 * to calibrate the speed of sound for room mode & acoustic calculations.
 *
 * @param {number} [latitude=28.6139]
 * @param {number} [longitude=77.2090]
 * @returns {Promise<{
 *   temperatureC: number,
 *   humidityPct: number,
 *   speedOfSound: number,
 *   fetchedAt: string
 * }>}
 */
export async function fetchLocalAcousticEnvironment(latitude = 28.6139, longitude = 77.2090) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Weather API error (HTTP ${response.status})`);
    }

    const json = await response.json();
    const temp = json?.current?.temperature_2m;
    const humidity = json?.current?.relative_humidity_2m;

    if (typeof temp !== 'number') {
      throw new Error('Unexpected response from acoustic environment API.');
    }

    const result = {
      temperatureC: Number(temp.toFixed(1)),
      humidityPct: typeof humidity === 'number' ? Math.round(humidity) : 50,
      speedOfSound: computeSpeedOfSound(temp),
      fetchedAt: new Date().toISOString(),
    };

    await AsyncStorage.setItem(ENV_CACHE_KEY, JSON.stringify(result));
    return result;
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Environment API request timed out. Tap Retry to reconnect.');
    }
    throw new Error(error.message || 'Failed to fetch live temperature & speed of sound.');
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Restores the last cached environment reading from AsyncStorage.
 */
export async function getCachedAcousticEnvironment() {
  try {
    const raw = await AsyncStorage.getItem(ENV_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}
