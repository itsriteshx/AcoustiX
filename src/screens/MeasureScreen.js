import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  AppState,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, FONT_SIZES } from '../constants/theme';
import { LiveVUMeter } from '../components/measurement/LiveVUMeter';
import { LevelBubble } from '../components/measurement/LevelBubble';
import { RoomPhotoPicker } from '../components/measurement/RoomPhotoPicker';
import { SignalGeneratorModal } from '../components/measurement/SignalGeneratorModal';
import { SPLMeterModal } from '../components/measurement/SPLMeterModal';
import {
  startImpulseRecording,
  stopImpulseRecording,
  cancelImpulseRecording,
} from '../services/audio/audioRecorder';
import {
  startStabilityGuard,
  stopStabilityGuard,
} from '../services/sensors/stabilityGuard';
import { getCurrentLocation } from '../services/location/locationService';
import {
  fetchLocalAcousticEnvironment,
  getCachedAcousticEnvironment,
} from '../services/weather/environmentService';
import { analyzeAcoustics } from '../services/dsp/acousticAnalyzer';
import { generateSampleMeasurement } from '../services/dsp/mockAcoustics';
import { averageMeasurements } from '../services/dsp/multiClapAverager';
import {
  saveMeasurementDraft,
  getMeasurementDraft,
} from '../services/storage/draftStorage';

export const MeasureScreen = ({ navigation, onMeasurementComplete, lastMeasurement }) => {
  const [recordingState, setRecordingState] = useState('idle'); // 'idle' | 'recording' | 'processing'
  const [lifecycleStatus, setLifecycleStatus] = useState('Ready'); // 'Ready' | 'Recording...' | 'Analyzing DSP...' | 'Saving Audit...' | 'Saved ✓' | 'Failed'
  const [captureError, setCaptureError] = useState(null);
  const [currentDb, setCurrentDb] = useState(-60);
  const [roomName, setRoomName] = useState('Room Acoustics');
  const [captureStats, setCaptureStats] = useState(null);
  const [locationData, setLocationData] = useState(null);
  const [envState, setEnvState] = useState({ loading: true, data: null, error: null });
  const [photoUri, setPhotoUri] = useState(null);
  const [surfaceMaterials, setSurfaceMaterials] = useState([]);
  const [showSignalGen, setShowSignalGen] = useState(false);
  const [showSPLMeter, setShowSPLMeter] = useState(false);
  const [isMultiClapMode, setIsMultiClapMode] = useState(false);
  const [clapBuffer, setClapBuffer] = useState([]);

  // Day 6 Accelerometer Stability State
  const [sensorData, setSensorData] = useState({
    pitch: 0,
    roll: 0,
    gForce: 1.0,
    isSteady: true,
    isLevel: true,
    isBumped: false,
  });

  const recordingTimeoutRef = useRef(null);
  const wasBumpedDuringRecordRef = useRef(false);

  const loadEnvironment = useCallback(async (lat = 28.6139, lon = 77.2090) => {
    setEnvState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const data = await fetchLocalAcousticEnvironment(lat, lon);
      setEnvState({ loading: false, data, error: null });
    } catch (err) {
      const cached = await getCachedAcousticEnvironment();
      setEnvState({
        loading: false,
        data: cached,
        error: err.message || 'Offline: could not reach environment API.',
      });
    }
  }, []);

  // Restore draft roomName / materials on mount
  useEffect(() => {
    getMeasurementDraft().then((draft) => {
      if (draft?.roomName) setRoomName(draft.roomName);
      if (Array.isArray(draft?.surfaceMaterials)) setSurfaceMaterials(draft.surfaceMaterials);
    });
  }, []);

  const handleRoomNameChange = (text) => {
    setRoomName(text);
    saveMeasurementDraft({ roomName: text, surfaceMaterials });
  };

  const handleMaterialsChange = (mats) => {
    setSurfaceMaterials(mats);
    saveMeasurementDraft({ roomName, surfaceMaterials: mats });
  };

  // Initialize Accelerometer Stability Guard, GPS Location, Remote Env & AppState listener
  useEffect(() => {
    const startGuard = () =>
      startStabilityGuard((data) => {
        setSensorData(data);
        if (data.isBumped) {
          wasBumpedDuringRecordRef.current = true;
        }
      });

    startGuard();

    // Acquire GPS location tag and fetch local temperature -> Speed of Sound
    getCurrentLocation().then((loc) => {
      setLocationData(loc);
      if (loc && loc.venueName && loc.venueName !== 'Manual Entry (No GPS)') {
        setRoomName((prev) => (prev === 'Room Acoustics' ? loc.venueName : prev));
      }
      loadEnvironment(loc?.latitude || 28.6139, loc?.longitude || 77.2090);
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        stopStabilityGuard();
        if (recordingTimeoutRef.current) {
          clearTimeout(recordingTimeoutRef.current);
          recordingTimeoutRef.current = null;
          cancelImpulseRecording();
          setRecordingState('idle');
          setLifecycleStatus('Paused on Background');
        }
      } else if (nextState === 'active') {
        startGuard();
      }
    });

    return () => {
      stopStabilityGuard();
      appStateSub.remove();
    };
  }, [loadEnvironment]);

  // Starts real hardware microphone recording
  const handleStartLiveRecording = async () => {
    try {
      wasBumpedDuringRecordRef.current = false;
      setCaptureError(null);
      setRecordingState('recording');
      setLifecycleStatus('Recording (3.5s)...');
      setCurrentDb(-60);
      setCaptureStats(null);

      await startImpulseRecording(({ meteringDb }) => {
        setCurrentDb(meteringDb);
      });

      // Capture a 3.5-second impulse window
      recordingTimeoutRef.current = setTimeout(async () => {
        await handleStopLiveRecording();
      }, 3500);
    } catch (error) {
      console.error('[MeasureScreen] Recording error:', error);
      setRecordingState('idle');
      setLifecycleStatus('Failed — Tap to Retry');
      setCaptureError(error.message || 'Could not start microphone recording. Check permissions.');
      Alert.alert(
        'Recording Failed',
        error.message || 'Could not start microphone recording. Please check permissions.'
      );
    }
  };

  const finalizeMeasurement = (measurement) => {
    if (!isMultiClapMode) {
      onMeasurementComplete(measurement);
      return;
    }

    const updated = [...clapBuffer, measurement];
    if (updated.length < 3) {
      setClapBuffer(updated);
      Alert.alert(
        `Clap ${updated.length} of 3 Captured`,
        `RT60: ${measurement.overallRT60.toFixed(2)}s. Move to another spot in the room and record clap #${updated.length + 1}.`
      );
    } else {
      const averaged = averageMeasurements(updated);
      setClapBuffer([]);
      onMeasurementComplete(averaged);
    }
  };

  // Stops recording and executes the full DSP pipeline (Days 3, 4, 5)
  const handleStopLiveRecording = async () => {
    if (recordingTimeoutRef.current) {
      clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
    }

    try {
      setRecordingState('processing');
      setLifecycleStatus('Analyzing DSP...');
      const audioData = await stopImpulseRecording();

      // Check if phone was bumped/dropped during recording
      if (wasBumpedDuringRecordRef.current) {
        const msg = 'Phone acceleration spiked (> 2.25g) during capture. Hold steady and retry.';
        setRecordingState('idle');
        setLifecycleStatus('Failed (Motion Artifact)');
        setCaptureError(msg);
        Alert.alert(
          'Motion Artifact Detected',
          'Phone acceleration spiked (> 2.25g) during capture. Please hold the phone steady and retry.',
          [
            { text: 'Retry', onPress: () => handleStartLiveRecording() },
            { text: 'Cancel', style: 'cancel' },
          ]
        );
        return;
      }

      const safeRoomName = (roomName || '').trim() || 'Measured Room';

      // Execute full ISO 3382 DSP Analysis (Days 3, 4, 5, 7, 8)
      const measurement = analyzeAcoustics(
        audioData.samples,
        audioData.sampleRate,
        safeRoomName,
        locationData
      );
      measurement.photoUri = photoUri;
      measurement.surfaceMaterials = surfaceMaterials;

      setCaptureStats({
        sampleRate: audioData.sampleRate,
        samplesCount: audioData.samples.length,
        decayCurvePoints: measurement.decayCurve.length,
        overallRT60: measurement.overallRT60,
        t20: measurement.t20,
        t30: measurement.t30,
        edt: measurement.edt,
        rSquared: measurement.rSquared,
        peakDb: measurement.peakDb,
        noiseFloorDb: measurement.noiseFloorDb,
        snrDb: measurement.snrDb,
        bassRatio: measurement.bassRatio,
        warmth: measurement.interpretation.warmth,
        isValid: true,
      });

      setLifecycleStatus('Saving Audit...');
      setTimeout(() => {
        setRecordingState('idle');
        setLifecycleStatus('Saved ✓');
        finalizeMeasurement(measurement);
      }, 600);
    } catch (error) {
      console.error('[MeasureScreen] Analysis error:', error);
      const errMsg = error.message || 'Failed to analyze impulse response. Please clap firmly in a quiet room.';
      setRecordingState('idle');
      setLifecycleStatus('Failed — Tap to Retry');
      setCaptureError(errMsg);
      Alert.alert(
        'Impulse Analysis Warning',
        error.message || 'Failed to analyze impulse response. Please clap firmly in a quiet room.',
        [
          { text: 'Try Again', onPress: () => handleStartLiveRecording() },
          {
            text: 'Use Demo',
            style: 'cancel',
            onPress: () => {
              const sample = generateSampleMeasurement(roomName);
              onMeasurementComplete(sample);
            },
          },
        ]
      );
    }
  };

  const handleCancelRecording = async () => {
    if (recordingTimeoutRef.current) {
      clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
    }
    await cancelImpulseRecording();
    setRecordingState('idle');
    setCurrentDb(-60);
  };

  const handleSimulateClap = () => {
    setRecordingState('processing');
    setTimeout(() => {
      const sample = generateSampleMeasurement(roomName);
      if (isMultiClapMode) {
        // Add slight realistic spatial variance for multi-position demo
        const jitter = Number(((Math.random() - 0.5) * 0.06).toFixed(2));
        sample.overallRT60 = Number(Math.max(0.2, sample.overallRT60 + jitter).toFixed(2));
      }
      setRecordingState('idle');
      finalizeMeasurement(sample);
    }, 800);
  };

  const isRecording = recordingState === 'recording';
  const isProcessing = recordingState === 'processing';

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {/* App Title Header */}
        <View style={styles.header}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>ISO 3382 SCHROEDER ENGINE</Text>
          </View>
          <Text style={styles.title}>AcoustiTape</Text>
          <Text style={styles.subtitle}>
            Impulse analysis, octave bandpass filters & sensor stability guard.
          </Text>
        </View>

        {/* Central Pulse / Clap Trigger Circle (Interactive Tap-to-Record) */}
        <View style={styles.meterContainer}>
          <TouchableOpacity
            style={[
              styles.outerRing,
              isRecording && { borderColor: COLORS.danger, transform: [{ scale: 1.05 }] },
            ]}
            activeOpacity={0.85}
            disabled={isProcessing}
            onPress={() => (isRecording ? handleCancelRecording() : handleStartLiveRecording())}
          >
            <View
              style={[
                styles.innerCircle,
                isRecording && { backgroundColor: COLORS.primaryHover },
                isProcessing && { backgroundColor: COLORS.surfaceLight },
              ]}
            >
              <Ionicons
                name={
                  isProcessing
                    ? 'hourglass-outline'
                    : isRecording
                    ? 'radio-outline'
                    : 'mic'
                }
                size={48}
                color={COLORS.text}
              />
              <Text style={styles.meterStatus}>
                {isProcessing
                  ? 'Calculating RT60...'
                  : isRecording
                  ? `CLAP NOW! (${Math.max(-60, currentDb).toFixed(0)} dB)`
                  : 'Tap to Record Clap'}
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Live Ambient Noise VU Meter (Immediately visible below trigger) */}
        <LiveVUMeter meteringDb={currentDb} isActive={isRecording} />

        {/* GPS Location Tagging */}
        <View style={styles.locationPill}>
          <Ionicons
            name={locationData?.isGeoTagged ? 'location' : 'location-outline'}
            size={14}
            color={locationData?.isGeoTagged ? COLORS.primary : COLORS.textMuted}
          />
          <Text style={styles.locationText} numberOfLines={1}>
            {locationData?.venueName || 'Acquiring GPS venue...'}
          </Text>
        </View>

        {/* Remote Open-Meteo Speed-of-Sound Calibration Card (Loading / Error / Retry) */}
        <View style={styles.envCard}>
          {envState.loading ? (
            <View style={styles.envRow}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <Text style={styles.envText}>Fetching live temperature &amp; Speed of Sound...</Text>
            </View>
          ) : envState.error && !envState.data ? (
            <View style={styles.envRow}>
              <Ionicons name="cloud-offline-outline" size={16} color={COLORS.danger} />
              <Text style={[styles.envText, { color: COLORS.danger, flex: 1 }]}>
                {envState.error}
              </Text>
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={() => loadEnvironment(locationData?.latitude, locationData?.longitude)}
              >
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.envRow}>
              <Ionicons name="thermometer-outline" size={15} color={COLORS.accent} />
              <Text style={styles.envText}>
                {envState.data.temperatureC}°C • {envState.data.humidityPct}% RH • c = {envState.data.speedOfSound} m/s
                {envState.error ? ' (Cached)' : ''}
              </Text>
              {envState.error && (
                <TouchableOpacity
                  style={styles.retryBtn}
                  onPress={() => loadEnvironment(locationData?.latitude, locationData?.longitude)}
                >
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {/* Visible Action Lifecycle Status & Failure Retry Banner */}
        <View style={styles.lifecycleRow}>
          <Text style={styles.lifecycleLabel}>Pipeline State:</Text>
          <Text
            style={[
              styles.lifecycleValue,
              lifecycleStatus.includes('Failed') && { color: COLORS.danger },
              lifecycleStatus.includes('Saved') && { color: COLORS.accent },
            ]}
          >
            {lifecycleStatus}
          </Text>
        </View>

        {captureError && (
          <View style={styles.captureErrorBanner}>
            <Ionicons name="warning-outline" size={16} color={COLORS.danger} />
            <Text style={styles.captureErrorText}>{captureError}</Text>
            <Pressable
              style={styles.captureRetryBtn}
              onPress={handleStartLiveRecording}
            >
              <Text style={styles.captureRetryText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {/* Editable Room Name Input (Draft Persisted in AsyncStorage) */}
        <View style={styles.roomInputCard}>
          <Ionicons name="business-outline" size={16} color={COLORS.primary} />
          <TextInput
            style={styles.roomInput}
            value={roomName}
            onChangeText={handleRoomNameChange}
            placeholder="Room Name (e.g. Lecture Hall 302)"
            placeholderTextColor={COLORS.textMuted}
            maxLength={50}
          />
          {roomName.length > 0 && (
            <Pressable onPress={() => handleRoomNameChange('')}>
              <Ionicons name="close-circle" size={16} color={COLORS.textMuted} />
            </Pressable>
          )}
        </View>

        {/* Day 6: Accelerometer Spirit Level & Motion Guard */}
        <LevelBubble
          pitch={sensorData.pitch}
          roll={sensorData.roll}
          isSteady={sensorData.isSteady}
          isLevel={sensorData.isLevel}
          isBumped={sensorData.isBumped}
        />

        {/* Day 8: Room Visual Documentation & Surface Materials */}
        <RoomPhotoPicker
          photoUri={photoUri}
          onPhotoSelected={setPhotoUri}
          selectedMaterials={surfaceMaterials}
          onMaterialsChanged={handleMaterialsChange}
        />

        {/* Action Buttons */}
        <View style={styles.actionSection}>
          {/* Multi-Clap Averaging Toggle */}
          <View style={styles.modeToggleRow}>
            <TouchableOpacity
              style={[styles.modeChip, !isMultiClapMode && styles.modeChipActive]}
              onPress={() => {
                setIsMultiClapMode(false);
                setClapBuffer([]);
              }}
              disabled={isRecording || isProcessing}
            >
              <Text style={[styles.modeChipText, !isMultiClapMode && styles.modeChipTextActive]}>
                Single Clap
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeChip, isMultiClapMode && styles.modeChipActive]}
              onPress={() => setIsMultiClapMode(true)}
              disabled={isRecording || isProcessing}
            >
              <Text style={[styles.modeChipText, isMultiClapMode && styles.modeChipTextActive]}>
                3-Clap ISO Avg ({clapBuffer.length}/3)
              </Text>
            </TouchableOpacity>
          </View>

          {isMultiClapMode && clapBuffer.length > 0 && (
            <View style={styles.clapBufferCard}>
              <Text style={styles.clapBufferTitle}>
                Captured Claps ({clapBuffer.length}/3):{' '}
                {clapBuffer.map((c, idx) => `#${idx + 1}: ${c.overallRT60}s`).join('  •  ')}
              </Text>
              {clapBuffer.length >= 2 && (
                <TouchableOpacity
                  onPress={() => {
                    const avg = averageMeasurements(clapBuffer);
                    setClapBuffer([]);
                    onMeasurementComplete(avg);
                  }}
                >
                  <Text style={styles.finalizeNowText}>Average {clapBuffer.length} Claps Now →</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {isRecording ? (
            <TouchableOpacity
              style={[styles.primaryButton, { backgroundColor: COLORS.danger }]}
              onPress={handleCancelRecording}
              activeOpacity={0.8}
            >
              <Ionicons name="stop-circle-outline" size={20} color="#FFF" />
              <Text style={[styles.primaryButtonText, { color: '#FFF' }]}>
                Cancel Recording
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.primaryButton, isProcessing && styles.buttonDisabled]}
              disabled={isProcessing}
              onPress={handleStartLiveRecording}
              activeOpacity={0.8}
            >
              <Ionicons name="mic" size={20} color="#000" />
              <Text style={styles.primaryButtonText}>
                {isProcessing ? 'Processing Schroeder Math...' : 'Record Live Handclap'}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.secondaryButton}
            disabled={isRecording || isProcessing}
            onPress={handleSimulateClap}
            activeOpacity={0.7}
          >
            <Ionicons name="sparkles-outline" size={16} color={COLORS.primary} />
            <Text style={styles.secondaryButtonText}>Test with Demo Impulse</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.secondaryButton, { borderColor: 'rgba(6, 182, 212, 0.4)' }]}
            disabled={isRecording || isProcessing}
            onPress={() => setShowSignalGen(true)}
            activeOpacity={0.7}
          >
            <Ionicons name="volume-high-outline" size={16} color={COLORS.primary} />
            <Text style={styles.secondaryButtonText}>Acoustic Signal Generator</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.secondaryButton, { borderColor: 'rgba(16, 185, 129, 0.4)' }]}
            disabled={isRecording || isProcessing}
            onPress={() => setShowSPLMeter(true)}
            activeOpacity={0.7}
          >
            <Ionicons name="speedometer-outline" size={16} color={COLORS.accent} />
            <Text style={[styles.secondaryButtonText, { color: COLORS.accent }]}>
              Live SPL Decibel Meter
            </Text>
          </TouchableOpacity>

          <Text style={styles.dayNotice}>
            Schroeder Engine, 6-Band Octave Filters, C50/C80 Clarity, 3-Clap Avg & SPL Meter Active.
          </Text>
        </View>

        {/* In-App Test Signal Generator Modal */}
        <SignalGeneratorModal
          visible={showSignalGen}
          onClose={() => setShowSignalGen(false)}
        />

        {/* Live SPL Decibel Meter Modal */}
        <SPLMeterModal
          visible={showSPLMeter}
          onClose={() => setShowSPLMeter(false)}
        />

        {/* Real DSP Measurement Summary Card */}
        {captureStats && (
          <View style={styles.statsCard}>
            <View style={styles.statsHeaderRow}>
              <Text style={styles.cardHeader}>Live DSP Analysis (ISO 3382)</Text>
              <View style={styles.qualityBadge}>
                <Text style={styles.qualityBadgeText}>R² = {(captureStats.rSquared * 100).toFixed(1)}%</Text>
              </View>
            </View>

            <View style={styles.statsGrid}>
              <View style={styles.statCell}>
                <Text style={styles.statLabel}>Broadband RT60</Text>
                <Text style={styles.statValue}>{captureStats.overallRT60}s</Text>
              </View>
              <View style={styles.statCell}>
                <Text style={styles.statLabel}>T20 (-5 to -25dB)</Text>
                <Text style={styles.statValue}>{captureStats.t20}s</Text>
              </View>
              <View style={styles.statCell}>
                <Text style={styles.statLabel}>Early Decay (EDT)</Text>
                <Text style={styles.statValue}>{captureStats.edt}s</Text>
              </View>
              <View style={styles.statCell}>
                <Text style={styles.statLabel}>Bass Ratio</Text>
                <Text style={styles.statValue}>{captureStats.bassRatio} ({captureStats.warmth})</Text>
              </View>
            </View>
          </View>
        )}

        {/* Step-by-Step Instructions Card */}
        <View style={styles.card}>
          <Text style={styles.cardHeader}>Measurement Guidelines</Text>

          <View style={styles.stepRow}>
            <View style={styles.stepNumber}>
              <Text style={styles.stepNumberText}>1</Text>
            </View>
            <View style={styles.stepContent}>
              <Text style={styles.stepTitle}>Position & Stability</Text>
              <Text style={styles.stepDesc}>
                Hold phone steady at chest height. Check the spirit bubble above (green is steady).
              </Text>
            </View>
          </View>

          <View style={styles.stepRow}>
            <View style={styles.stepNumber}>
              <Text style={styles.stepNumberText}>2</Text>
            </View>
            <View style={styles.stepContent}>
              <Text style={styles.stepTitle}>Background Noise</Text>
              <Text style={styles.stepDesc}>
                VU meter should read below -40 dB before clapping.
              </Text>
            </View>
          </View>

          <View style={styles.stepRow}>
            <View style={styles.stepNumber}>
              <Text style={styles.stepNumberText}>3</Text>
            </View>
            <View style={styles.stepContent}>
              <Text style={styles.stepTitle}>Single Sharp Clap</Text>
              <Text style={styles.stepDesc}>
                Tap record and produce one crisp handclap. The Schroeder curve is computed instantly.
              </Text>
            </View>
          </View>
        </View>

        {/* Previous Measurement Quick Peek */}
        {lastMeasurement && (
          <View style={styles.previousResultCard}>
            <View style={styles.previousResultHeader}>
              <Text style={styles.previousTitle}>Last Measurement</Text>
              <Text style={styles.previousRoom}>{lastMeasurement.roomName}</Text>
            </View>
            <View style={styles.previousStats}>
              <View>
                <Text style={styles.statLabel}>Overall RT60</Text>
                <Text style={styles.statValue}>
                  {lastMeasurement.overallRT60.toFixed(2)}s
                </Text>
              </View>
              <View>
                <Text style={styles.statLabel}>Fit Quality (R²)</Text>
                <Text style={styles.statValue}>
                  {(lastMeasurement.rSquared * 100).toFixed(1)}%
                </Text>
              </View>
              <View>
                <Text style={styles.statLabel}>Early Decay (EDT)</Text>
                <Text style={styles.statValue}>
                  {lastMeasurement.edt.toFixed(2)}s
                </Text>
              </View>
            </View>
          </View>
        )}
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  container: {
    padding: SPACING.md,
    paddingBottom: SPACING.xl,
  },
  header: {
    alignItems: 'center',
    marginVertical: SPACING.md,
  },
  badge: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.primary,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginBottom: 8,
  },
  badgeText: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  title: {
    color: COLORS.text,
    fontSize: FONT_SIZES.hero,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZES.sm,
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 290,
  },
  meterContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: SPACING.sm,
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: SPACING.xs,
    maxWidth: '90%',
  },
  locationText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  envCard: {
    backgroundColor: COLORS.card,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginVertical: 4,
  },
  envRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  envText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    flex: 1,
  },
  retryBtn: {
    backgroundColor: 'rgba(6, 182, 212, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  retryBtnText: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  lifecycleRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginVertical: 2,
  },
  lifecycleLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  lifecycleValue: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  roomInputCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.card,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 6,
  },
  roomInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
    paddingVertical: 2,
  },
  captureErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.danger,
    marginVertical: 4,
  },
  captureErrorText: {
    color: COLORS.danger,
    fontSize: 11,
    fontWeight: '600',
    flex: 1,
  },
  captureRetryBtn: {
    backgroundColor: COLORS.danger,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  captureRetryText: {
    color: '#FFF',
    fontSize: 11,
    fontWeight: '700',
  },
  outerRing: {
    width: 170,
    height: 170,
    borderRadius: 85,
    borderWidth: 2,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(6, 182, 212, 0.03)',
  },
  innerCircle: {
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 10,
  },
  meterStatus: {
    color: COLORS.text,
    fontSize: 11,
    marginTop: 6,
    fontWeight: '700',
    textAlign: 'center',
  },
  actionSection: {
    marginVertical: SPACING.sm,
    alignItems: 'center',
    gap: 8,
  },
  modeToggleRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    padding: 3,
    borderWidth: 1,
    borderColor: COLORS.border,
    width: '100%',
    marginBottom: 4,
  },
  modeChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
  },
  modeChipActive: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  modeChipText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  modeChipTextActive: {
    color: COLORS.primary,
    fontWeight: '700',
  },
  clapBufferCard: {
    width: '100%',
    backgroundColor: 'rgba(6, 182, 212, 0.08)',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(6, 182, 212, 0.3)',
    alignItems: 'center',
    gap: 4,
  },
  clapBufferTitle: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '600',
  },
  finalizeNowText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  primaryButton: {
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 12,
    width: '100%',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  primaryButtonText: {
    color: '#000',
    fontSize: FONT_SIZES.md,
    fontWeight: '700',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: COLORS.border,
    width: '100%',
  },
  secondaryButtonText: {
    color: COLORS.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  dayNotice: {
    color: COLORS.textMuted,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 16,
  },
  statsCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.primary,
    marginTop: SPACING.md,
  },
  statsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  qualityBadge: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  qualityBadgeText: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  statCell: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: COLORS.surface,
    padding: 8,
    borderRadius: 8,
  },
  statLabel: {
    color: COLORS.textSecondary,
    fontSize: 10,
  },
  statValue: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: SPACING.md,
  },
  cardHeader: {
    color: COLORS.text,
    fontSize: FONT_SIZES.md,
    fontWeight: '700',
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: SPACING.md,
    gap: 12,
  },
  stepNumber: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepNumberText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  stepContent: {
    flex: 1,
  },
  stepTitle: {
    color: COLORS.text,
    fontSize: FONT_SIZES.sm,
    fontWeight: '600',
  },
  stepDesc: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  previousResultCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: SPACING.md,
  },
  previousResultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  previousTitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  previousRoom: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  previousStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  statLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  statValue: {
    color: COLORS.text,
    fontSize: FONT_SIZES.md,
    fontWeight: '700',
    marginTop: 2,
  },
});
