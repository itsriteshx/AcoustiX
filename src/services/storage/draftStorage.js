import AsyncStorage from '@react-native-async-storage/async-storage';

const DRAFT_KEY = '@acoustitape_measure_draft_v1';

/**
 * Persists the current in-progress room measurement draft (room name & materials).
 *
 * @param {{ roomName: string, surfaceMaterials: string[] }} draft
 */
export async function saveMeasurementDraft(draft) {
  try {
    await AsyncStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch (_) {}
}

/**
 * Restores the last saved measurement draft on app startup.
 *
 * @returns {Promise<{ roomName: string, surfaceMaterials: string[] } | null>}
 */
export async function getMeasurementDraft() {
  try {
    const raw = await AsyncStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch (_) {
    return null;
  }
}
