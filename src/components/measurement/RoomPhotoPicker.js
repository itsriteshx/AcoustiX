import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Image,
  Alert,
  Linking,
  Platform,
  ActivityIndicator,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, FONT_SIZES } from '../../constants/theme';
import { persistRoomPhoto, isPersistedPhotoUri } from '../../services/media/photoPersistence';

export const SURFACE_MATERIALS = [
  'Carpet Floor',
  'Hardwood / Tile',
  'Concrete / Brick',
  'Glass Windows',
  'Acoustic Panels',
  'Heavy Curtains',
];

function showPermissionDeniedAlert(featureName) {
  Alert.alert(
    `${featureName} Permission Denied`,
    `AcoustiTape needs ${featureName.toLowerCase()} permission to document room surfaces. You can enable it anytime in Settings.`,
    [
      { text: 'Not Now', style: 'cancel' },
      {
        text: 'Open Settings',
        onPress: () => {
          if (Platform.OS === 'ios') {
            Linking.openURL('app-settings:');
          } else {
            Linking.openSettings();
          }
        },
      },
    ]
  );
}

export const RoomPhotoPicker = ({
  photoUri,
  onPhotoSelected,
  selectedMaterials = [],
  onMaterialsChanged,
}) => {
  const [isPicking, setIsPicking] = useState(false);
  const [draftPhotoUri, setDraftPhotoUri] = useState(null);
  const [isPersisting, setIsPersisting] = useState(false);
  const [permissionNotice, setPermissionNotice] = useState(null);

  const handleLaunchCamera = async () => {
    try {
      setPermissionNotice(null);
      setIsPicking(true);
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        setIsPicking(false);
        setPermissionNotice('Camera access denied. Use Gallery or allow access in Settings.');
        showPermissionDeniedAlert('Camera');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.75,
      });

      setIsPicking(false);
      if (!result.canceled && result.assets && result.assets.length > 0) {
        setDraftPhotoUri(result.assets[0].uri);
      }
    } catch (err) {
      setIsPicking(false);
      setPermissionNotice('Camera unavailable on this device.');
      console.warn('[RoomPhotoPicker] Camera error:', err);
    }
  };

  const handleLaunchLibrary = async () => {
    try {
      setPermissionNotice(null);
      setIsPicking(true);
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        setIsPicking(false);
        setPermissionNotice('Photo library access denied. Allow access in Settings to attach images.');
        showPermissionDeniedAlert('Photo Library');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.75,
      });

      setIsPicking(false);
      if (!result.canceled && result.assets && result.assets.length > 0) {
        setDraftPhotoUri(result.assets[0].uri);
      }
    } catch (err) {
      setIsPicking(false);
      setPermissionNotice('Could not open photo library.');
      console.warn('[RoomPhotoPicker] Library error:', err);
    }
  };

  const handleConfirmDraft = async () => {
    if (!draftPhotoUri) return;
    try {
      setIsPersisting(true);
      const permanentUri = await persistRoomPhoto(draftPhotoUri);
      onPhotoSelected(permanentUri);
      setDraftPhotoUri(null);
    } catch (err) {
      Alert.alert('Save Failed', 'Could not persist room photo to permanent storage.');
    } finally {
      setIsPersisting(false);
    }
  };

  const toggleMaterial = (mat) => {
    if (selectedMaterials.includes(mat)) {
      onMaterialsChanged(selectedMaterials.filter((m) => m !== mat));
    } else {
      onMaterialsChanged([...selectedMaterials, mat]);
    }
  };

  const persisted = isPersistedPhotoUri(photoUri);

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>Room Visual Audit (Optional)</Text>

      {permissionNotice && (
        <View style={styles.noticeBox}>
          <Ionicons name="alert-circle-outline" size={14} color={COLORS.warning} />
          <Text style={styles.noticeText}>{permissionNotice}</Text>
        </View>
      )}

      {/* Staging Preview Before Persisting (Temporary Local Reference) */}
      {draftPhotoUri ? (
        <View style={styles.stagingCard}>
          <Image source={{ uri: draftPhotoUri }} style={styles.previewImage} />
          <View style={styles.refPill}>
            <Ionicons name="time-outline" size={12} color={COLORS.warning} />
            <Text style={styles.refTextWarn}>
              Temporary Local Preview — Confirm to Persist Photo
            </Text>
          </View>
          <View style={styles.stagingActions}>
            <Pressable
              style={[styles.stagingBtn, styles.discardBtn]}
              onPress={() => setDraftPhotoUri(null)}
              disabled={isPersisting}
            >
              <Text style={styles.discardText}>Discard</Text>
            </Pressable>
            <Pressable
              style={[styles.stagingBtn, styles.confirmBtn]}
              onPress={handleConfirmDraft}
              disabled={isPersisting}
            >
              {isPersisting ? (
                <ActivityIndicator size="small" color="#000" />
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={15} color="#000" />
                  <Text style={styles.confirmText}>Confirm &amp; Persist</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      ) : photoUri ? (
        <View style={styles.previewContainer}>
          <Image source={{ uri: photoUri }} style={styles.previewImage} />
          <View style={styles.persistedBar}>
            <View style={styles.persistedLeft}>
              <Ionicons
                name={persisted ? 'shield-checkmark' : 'document-outline'}
                size={13}
                color={persisted ? COLORS.accent : COLORS.warning}
              />
              <Text style={[styles.persistedText, !persisted && { color: COLORS.warning }]}>
                {persisted ? 'Persisted Reference Saved ✓' : 'Local Reference'}
              </Text>
            </View>
            <View style={styles.previewBtns}>
              <Pressable style={styles.retakeButton} onPress={handleLaunchCamera}>
                <Ionicons name="camera-reverse" size={13} color="#FFF" />
                <Text style={styles.retakeText}>Retake</Text>
              </Pressable>
              <Pressable
                style={[styles.retakeButton, { backgroundColor: 'rgba(239, 68, 68, 0.75)' }]}
                onPress={() => onPhotoSelected(null)}
              >
                <Ionicons name="trash-outline" size={13} color="#FFF" />
              </Pressable>
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.buttonsRow}>
          <Pressable
            style={({ pressed }) => [styles.actionBtn, pressed && { opacity: 0.75 }]}
            onPress={handleLaunchCamera}
            disabled={isPicking}
          >
            <Ionicons name="camera" size={18} color={COLORS.primary} />
            <Text style={styles.actionBtnText}>Take Room Photo</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.actionBtn, pressed && { opacity: 0.75 }]}
            onPress={handleLaunchLibrary}
            disabled={isPicking}
          >
            <Ionicons name="images" size={18} color={COLORS.textSecondary} />
            <Text style={[styles.actionBtnText, { color: COLORS.textSecondary }]}>
              Gallery
            </Text>
          </Pressable>
        </View>
      )}

      {/* Surface Material Tags */}
      <Text style={styles.materialPrompt}>Select primary surface materials:</Text>
      <View style={styles.pillsWrap}>
        {SURFACE_MATERIALS.map((mat) => {
          const isSelected = selectedMaterials.includes(mat);
          return (
            <Pressable
              key={mat}
              style={[styles.pill, isSelected && styles.pillSelected]}
              onPress={() => toggleMaterial(mat)}
            >
              <Text style={[styles.pillText, isSelected && styles.pillTextSelected]}>
                {mat}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginVertical: SPACING.sm,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: FONT_SIZES.sm,
    fontWeight: '700',
    marginBottom: 8,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    padding: 8,
    borderRadius: 8,
    marginBottom: 8,
  },
  noticeText: {
    color: COLORS.warning,
    fontSize: 11,
    flex: 1,
  },
  buttonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  actionBtnText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  stagingCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.warning,
    marginBottom: 10,
    gap: 8,
  },
  refPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  refTextWarn: {
    color: COLORS.warning,
    fontSize: 11,
    fontWeight: '600',
  },
  stagingActions: {
    flexDirection: 'row',
    gap: 8,
  },
  stagingBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 8,
  },
  discardBtn: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  discardText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  confirmBtn: {
    backgroundColor: COLORS.primary,
  },
  confirmText: {
    color: '#000',
    fontSize: 12,
    fontWeight: '700',
  },
  previewContainer: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accent,
    marginBottom: 10,
  },
  previewImage: {
    width: '100%',
    height: 145,
    borderRadius: 8,
  },
  persistedBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  persistedLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  persistedText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '700',
  },
  previewBtns: {
    flexDirection: 'row',
    gap: 6,
  },
  retakeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
  },
  retakeText: {
    color: '#FFF',
    fontSize: 11,
    fontWeight: '600',
  },
  materialPrompt: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginBottom: 8,
  },
  pillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
  },
  pillSelected: {
    backgroundColor: 'rgba(6, 182, 212, 0.15)',
    borderColor: COLORS.primary,
  },
  pillText: {
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  pillTextSelected: {
    color: COLORS.primary,
    fontWeight: '700',
  },
});
