import * as Updates from 'expo-updates';

/**
 * Returns metadata about the currently running EAS Update bundle.
 */
export function getOtaMetadata() {
  return {
    isEnabled: Boolean(Updates.isEnabled),
    channel: Updates.channel || 'local / expo-go',
    runtimeVersion: Updates.runtimeVersion || '1.0.0',
    updateId: Updates.updateId ? Updates.updateId.slice(0, 8) : 'embedded',
    isEmbeddedLaunch: Boolean(Updates.isEmbeddedLaunch),
  };
}

/**
 * Checks EAS Update for a newer JavaScript bundle on the build's channel,
 * downloads it silently, and informs the caller when a reload can apply it.
 *
 * @returns {Promise<{
 *   status: 'unavailable' | 'up_to_date' | 'downloaded' | 'error',
 *   message: string
 * }>}
 */
export async function checkAndFetchOtaUpdate() {
  if (!Updates.isEnabled) {
    return {
      status: 'unavailable',
      message: 'Live OTA updates activate automatically inside the installed .apk build.',
    };
  }

  try {
    const checkResult = await Updates.checkForUpdateAsync();
    if (!checkResult.isAvailable) {
      return {
        status: 'up_to_date',
        message: 'AcoustiTape is already running the latest build.',
      };
    }

    const fetchResult = await Updates.fetchUpdateAsync();
    if (fetchResult.isNew) {
      return {
        status: 'downloaded',
        message: 'New features downloaded! Reload the app to apply immediately.',
      };
    }

    return {
      status: 'up_to_date',
      message: 'Already on the latest update.',
    };
  } catch (error) {
    return {
      status: 'error',
      message: error?.message || 'Could not reach EAS Update server.',
    };
  }
}

/**
 * Immediately reloads the app into the newly fetched OTA bundle.
 */
export async function applyOtaUpdateNow() {
  if (Updates.isEnabled) {
    await Updates.reloadAsync();
  }
}
