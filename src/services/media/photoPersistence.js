import * as FileSystem from 'expo-file-system/legacy';
import { PERSISTED_PHOTO_FOLDER, isPersistedPhotoUri } from './photoRefHelper';

export { isPersistedPhotoUri };

/**
 * Copies a temporary camera/gallery URI into permanent app document storage
 * so the room photo survives OS cache eviction and app restarts.
 *
 * @param {string} tempUri - Temporary file URI from ImagePicker.
 * @returns {Promise<string>} Permanent persisted URI in documentDirectory.
 */
export async function persistRoomPhoto(tempUri) {
  if (!tempUri) {
    throw new Error('No photo URI provided to persist.');
  }

  if (isPersistedPhotoUri(tempUri)) {
    return tempUri;
  }

  const baseDir = FileSystem.documentDirectory;
  if (!baseDir) {
    return tempUri;
  }

  const folder = `${baseDir}${PERSISTED_PHOTO_FOLDER}`;
  const dirInfo = await FileSystem.getInfoAsync(folder);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  }

  const destUri = `${folder}room_${Date.now()}.jpg`;
  await FileSystem.copyAsync({
    from: tempUri,
    to: destUri,
  });

  return destUri;
}
