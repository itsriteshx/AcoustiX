/**
 * Pure JavaScript helpers distinguishing temporary picker cache URIs
 * from permanent application-persisted documentDirectory URIs.
 */

export const PERSISTED_PHOTO_FOLDER = 'room_photos/';

/**
 * Returns true if the given URI points to permanently persisted app storage.
 *
 * @param {string | null | undefined} uri
 * @returns {boolean}
 */
export function isPersistedPhotoUri(uri) {
  if (!uri || typeof uri !== 'string') return false;
  return uri.includes(PERSISTED_PHOTO_FOLDER);
}
