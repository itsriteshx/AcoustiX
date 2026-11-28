<div align="center">

# AcoustiX (`AcoustiTape`)
### Mobile Architectural Acoustics & ISO 3382 Impulse Analyzer

![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-0F172A?style=for-the-badge&logo=expo&logoColor=06B6D4)
![React Native](https://img.shields.io/badge/React%20Native-Pure%20JavaScript-0F172A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Standard](https://img.shields.io/badge/Acoustics-ISO%203382-0F172A?style=for-the-badge&logoColor=10B981)
![Tests](https://img.shields.io/badge/Unit%20Tests-16%2F16%20Passing-10B981?style=for-the-badge)
![Expo Doctor](https://img.shields.io/badge/Expo%20Doctor-20%2F20%20Checks-06B6D4?style=for-the-badge)
[![Android APK](https://img.shields.io/badge/Android%20APK-15.99%20MB%20%7C%20OTA-10B981?style=for-the-badge&logo=android&logoColor=white)](https://expo.dev/accounts/itsriteshx/projects/acousti-tape/builds/45cfdba3-a0c3-4b0d-a07e-b1777767766e)

**Project Code:** `2501010309` • **Platform:** Android & iOS (Expo Go / Hermes / Standalone APK)  
**EAS Android Build:** [View Cloud Build (`45cfdba3`)](https://expo.dev/accounts/itsriteshx/projects/acousti-tape/builds/45cfdba3-a0c3-4b0d-a07e-b1777767766e) • **Download APK:** [AcoustiTape v1.0.0 (`15.99 MB`, OTA-Enabled)](https://expo.dev/artifacts/eas/HZDDceWEEpQOGYnTGqOIEoSx3pP92u2lT0NtWnWy5Bc.apk)

Turn any smartphone into a portable ISO 3382 architectural acoustics analyzer. Capture a single handclap or synthesized Dirac impulse, compute **Manfred Schroeder's backward energy integration**, inspect **6-band octave spectra**, **$C_{50}/C_{80}$ clarity**, **STI intelligibility**, **standing-wave room modes**, simulate acoustic panels, and export **A4 PDF compliance certificates** or **CSV datasets**.

</div>

---

## Table of Contents
1. [Problem Statement](#-1-problem-statement)
2. [System Architecture & Lifecycle Diagrams](#-2-system-architecture--lifecycle-diagrams)
3. [ISO 3382 Acoustic & DSP Mathematics](#-3-iso-3382-acoustic--dsp-mathematics)
4. [Key Features Overview](#-4-key-features-overview)
5. [Mobile Engineering & Evaluation Design](#-5-mobile-engineering--evaluation-design)
6. [Native Hardware & OS Integrations](#-6-native-hardware--os-integrations)
7. [Project Structure](#-7-project-structure)
8. [Getting Started & Verification](#-8-getting-started--verification)
9. [AI Usage, Iteration & Engineering Q&A](#-9-ai-usage-iteration--engineering-qa)

---

## 1. Problem Statement

Professional room acoustics measurement requires Class-1 measurement microphones, omnidirectional dodecahedron loudspeakers, and dedicated hardware spectrum analyzers costing thousands of dollars. As a result, college classrooms, lecture halls, meeting rooms, podcast booths, and home studios are rarely tested either before or after acoustic treatment.

**AcoustiX (AcoustiTape)** solves this by implementing classical **ISO 3382-2** architectural acoustics signal processing directly on consumer mobile hardware in **100% Pure JavaScript**:
- **Overcoming Consumer Mic Noise Floors:** Typical smartphone microphones sit around $-45$ to $-50\text{ dBFS}$ ambient noise, making direct $60\text{ dB}$ decay measurement impossible. AcoustiX implements **Schroeder backward integration** with Ordinary Least Squares (OLS) linear regression on $T_{20}$ ($-5$ to $-25\text{ dB}$) and $T_{30}$ ($-5$ to $-35\text{ dB}$) to extrapolate $RT_{60}$ cleanly.
- **Preventing Bad Captures in Real Time:** Integrates an **accelerometer spirit level & $>1.75g$ motion artifact guard**, **8 ms block-RMS double-clap detection**, and **live VU noise checks** so hand-tremor or noisy bursts never corrupt a measurement.
- **Actionable Engineering Guidance:** Translates reverberation curves into **$m^2$ and exact panel counts** for commercial acoustic materials (Rockwool, Pyramid Foam, Bass Traps, Timber Diffusers), plus printable **ISO 3382 PDF certificates**.

---

## 2. System Architecture & Lifecycle Diagrams

### End-to-End DSP & Mobile Pipeline

```mermaid
flowchart TD
    MIC["Smartphone Mic (44.1 kHz PCM / M4A via expo-audio)"] --> WAV["wavParser.js: Float32Array Decoder"]
    ACC["Accelerometer Stream (expo-sensors Push Listener)"] --> GUARD["stabilityGuard.js: Pitch/Roll & >1.75g Bump Check"]
    WAV --> DET["impulseDetector.js: Onset t0, Pre-Trigger SNR & Symmetric Double-Clap Guard"]
    GUARD --> DET

    DET --> SCH["schroeder.js: Backward Energy Integral & OLS T20 / T30 / EDT"]
    DET --> OCT["octaveFilter.js: 6-Band Butterworth Biquad (125 Hz - 4 kHz)"]
    DET --> CLR["clarityMetrics.js: C50, C80, D50 & IEC 60268-16 STI"]

    GPS["GPS + Open-Meteo API"] --> ENV["environmentService.js: Speed of Sound c = 331.3 + 0.606T"]
    CAM["Camera / Gallery Staging Preview"] --> DOC["photoPersistence.js: Copy to documentDirectory"]

    SCH --> ANA["acousticAnalyzer.js"]
    OCT --> ANA
    CLR --> ANA
    GPS --> ANA
    DOC --> ANA

    ANA --> AVG["multiClapAverager.js: 3-Position ISO Averaging"]
    AVG --> STORE["AsyncStorage Persistence & FlatList History"]
    STORE --> OUT["ResultsScreen, Dual Comparison, PDF Certificate & CSV Export"]
```

### Measurement & Action Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> Ready
    Ready --> Recording: Start Live Capture (3.5s)
    Recording --> PausedOnBackground: App Minimized (AppState)
    PausedOnBackground --> Ready: Clean Recording Cancel
    Recording --> AnalyzingDSP: Audio Buffer Captured
    AnalyzingDSP --> Failed: Motion >1.75g / Double-Clap / Low SNR
    Failed --> Recording: Inline Retry Button
    AnalyzingDSP --> SavingAudit: Valid Schroeder R2 & T20
    SavingAudit --> Saved: Saved to AsyncStorage + Notify
    Saved --> ResultsScreen: Navigate with route.params
```

---

## 3. ISO 3382 Acoustic & DSP Mathematics

1. **Schroeder Backward Integration** ([schroeder.js](src/services/dsp/schroeder.js)):
   $$EDC[n] = \sum_{k=n}^{N-1} p^2[k], \qquad EDC_{\text{dB}}[n] = 10 \cdot \log_{10}\left(\frac{EDC[n]}{EDC[0]}\right)$$
   Evaluates OLS regression slopes to derive **$T_{20}$** ($-5$ to $-25\text{ dB}$, $RT_{60} = 3 \times T_{20}$), **$T_{30}$** ($-5$ to $-35\text{ dB}$, $RT_{60} = 2 \times T_{30}$), **Early Decay Time ($EDT$)** ($0$ to $-10\text{ dB}$), and coefficient of determination **$R^2$**.

2. **6-Band Octave Butterworth Bandpass Filtering** ([octaveFilter.js](src/services/dsp/octaveFilter.js)):
   Direct Form II transposed 2nd-order digital biquad filters at center frequencies `125 Hz`, `250 Hz`, `500 Hz`, `1000 Hz`, `2000 Hz`, and `4000 Hz` ($Q = \sqrt{2}$), deriving **Bass Ratio ($BR$)** and **Treble Ratio ($TR$)** for room tonal balance (*Warm*, *Neutral*, *Bright*).

3. **Speech & Music Clarity + STI** ([clarityMetrics.js](src/services/dsp/clarityMetrics.js)):
   $$C_{50} = 10 \log_{10}\left(\frac{\int_0^{50\text{ms}} p^2(t)\,dt}{\int_{50\text{ms}}^{\infty} p^2(t)\,dt}\right), \qquad C_{80} = 10 \log_{10}\left(\frac{\int_0^{80\text{ms}} p^2(t)\,dt}{\int_{80\text{ms}}^{\infty} p^2(t)\,dt}\right), \qquad D_{50} = \frac{\int_0^{50\text{ms}} p^2(t)\,dt}{\int_0^{\infty} p^2(t)\,dt} \times 100\%$$
   Combined with dynamic range SNR weighting to compute the **Speech Transmission Index ($\text{STI}$)** per IEC 60268-16.

4. **Physical Environment Calibration & Room Modes** ([environmentService.js](src/services/weather/environmentService.js), [roomModes.js](src/services/dsp/roomModes.js)):
   - Live local ambient temperature & humidity calibrate the physical speed of sound: $c = 331.3 + 0.606 \times T(^\circ\text{C})\text{ m/s}$.
   - Standing-wave eigenfrequencies ($< 250\text{ Hz}$) and the **Schroeder Crossover Frequency** $f_s = 2000\sqrt{RT_{60}/V}$ identify coincident dimension ratios and bass boom frequencies.

---

## 4. Key Features Overview

| Module | Capabilities |
|:---|:---|
| **Live Capture & DSP** | Live handclap WAV capture, 3-Clap ISO position averaging ($\sigma$ standard deviation), symmetric double-clap rejection, and ambient noise VU meter |
| **Built-In Signal Generator** | Synthesizes 16-bit PCM WAVs in memory: **1 kHz Dirac Impulse Burst (80 ms)**, **20 Hz–20 kHz Log Sine Sweep (2.5 s)**, and **Pink Noise (-3 dB/oct)** |
| **Live SPL Decibel Meter** | Continuous real-time dBA meter with Min/Avg/Peak Hold stats, **persisted calibration offset (`-15` to `+15 dB`)**, and $>85\text{ dBA}$ OSHA hazard notifications |
| **Interactive SVG Analytics** | Schroeder Energy Decay Curve (`DecayCurveChart`), 6-Band Octave Bar Chart, $C_{50}/C_{80}/D_{50}/\text{STI}$ scorecard, and ISO room suitability badges |
| **Acoustic Advisor & Modes** | **Treatment Simulator** (exact panel count, $m^2$ & cost for Rockwool, Foam, Bass Traps, Drapes, Diffusers), **Room Modes Calculator**, **Sabine Math**, and **ISO Benchmarks** |
| **History & Room Comparison** | Searchable `FlatList` archive, **Dual-Room Comparison Mode** overlaying two Schroeder curves & grouped bars ($\Delta RT_{60}$), and **CSV / PDF exports** |
| **Auth & Deep-Link Alerts** | Firebase Email/Password Auth (with local demo fallback & `AsyncStorage` persistence) + local/scheduled notifications with **direct `Results` deep-linking** |

---

## 5. Mobile Engineering & Evaluation Design

- **React Navigation Architecture (`Stack` + `BottomTabs`):** Configured in [App.js](App.js) with top-level `MainTabs` (`Measure`, `History`, `Standards`) inside `createNativeStackNavigator` plus `Results` as a Stack screen. Screen transitions pass `{ measurementId, measurement }` via `navigation.navigate('Results', ...)` and read `route.params` cleanly with native back-button/swipe support.
- **Push Listeners vs. Polling:**
  - *Event-driven push listeners:* Accelerometer tilt/bump events (`Accelerometer.addListener`), Firebase authentication (`onAuthStateChanged`), background/foreground lifecycle (`AppState.addEventListener`), and notification taps (`addNotificationResponseReceivedListener`).
  - *Scoped interval polling:* Active microphone metering (`audioRecorder.js`) polls `recorder.getStatus()` every `80 ms` exclusively during live 3.5 s capture windows or active SPL monitoring and clears timers immediately on stop/background.
- **Temporary vs. Persisted Media Lifecycle:** [RoomPhotoPicker.js](src/components/measurement/RoomPhotoPicker.js) requests Camera and Photo Library permissions explicitly with Settings fallbacks, renders a **Temporary Local Preview** (`Confirm & Persist` vs. `Discard`), and copies confirmed media via [photoPersistence.js](src/services/media/photoPersistence.js) into permanent `FileSystem.documentDirectory/room_photos/`.
- **Resilience, Failure Handling & Duplicate Prevention:**
  - Remote Open-Meteo `fetch` tracks explicit `loading` (`ActivityIndicator`), `error` (timeout/offline fallback from cache + inline `Retry` button), and refreshed states.
  - Recording/DSP errors display an **inline retry banner** alongside the action lifecycle state (`Ready → Recording → Analyzing DSP → Saving Audit → Saved ✓ / Failed`).
  - Duplicate history entries are deduplicated by `id` in [historyStorage.js](src/services/storage/historyStorage.js), and redundant foreground notifications are suppressed when the user is already viewing `Results`.

---

## 6. Native Hardware & OS Integrations

| Native Feature | Expo / RN API | Implementation File |
|:---|:---|:---|
| **Microphone Capture** | `expo-audio`, `expo-file-system` | [audioRecorder.js](src/services/audio/audioRecorder.js) |
| **Test Signal Synthesis & Playback** | `expo-audio`, `expo-file-system` | [signalGenerator.js](src/services/audio/signalGenerator.js) |
| **Accelerometer Spirit Level** | `expo-sensors` | [stabilityGuard.js](src/services/sensors/stabilityGuard.js) |
| **GPS Geotagging & Geocoding** | `expo-location` | [locationService.js](src/services/location/locationService.js) |
| **Remote Speed-of-Sound API** | `fetch` (Open-Meteo) + `AsyncStorage` | [environmentService.js](src/services/weather/environmentService.js) |
| **Camera, Gallery & Persistence** | `expo-image-picker`, `expo-file-system` | [RoomPhotoPicker.js](src/components/measurement/RoomPhotoPicker.js) |
| **Local Storage & Drafts** | `@react-native-async-storage/async-storage` | [historyStorage.js](src/services/storage/historyStorage.js), [draftStorage.js](src/services/storage/draftStorage.js) |
| **PDF Compliance Certificate** | `expo-print`, `expo-sharing` | [pdfCertificate.js](src/services/export/pdfCertificate.js) |
| **Batch CSV Dataset & Share** | `expo-file-system`, `expo-sharing`, `Share` | [csvExporter.js](src/services/export/csvExporter.js), [exportService.js](src/services/export/exportService.js) |
| **Firebase Authentication** | `firebase` (`firebase/auth`) | [authService.js](src/services/auth/authService.js) |
| **Local & Scheduled Notifications** | `expo-notifications` | [notificationService.js](src/services/notifications/notificationService.js) |

---

## 7. Project Structure

```text
AcoustiX/
├── App.js                                    # Root NavigationContainer (Stack + BottomTabs) & deep-linking
├── app.json                                  # Expo SDK 58 config plugins & iOS/Android permissions
├── .env.example                              # Firebase EXPO_PUBLIC_* environment template
├── src/
│   ├── config/firebaseConfig.js              # Lazy Firebase App/Auth init with AsyncStorage persistence
│   ├── context/AcoustiContext.js             # Shared measurement & comparison state across navigators
│   ├── constants/                            # Dark acoustic studio theme & ISO 3382 room targets
│   ├── screens/                              # MeasureScreen, ResultsScreen, HistoryScreen, AdvisorScreen
│   ├── components/
│   │   ├── auth/AuthModal.js                 # Firebase Sign In/Up/Reset + 4s Deep-Link Notification tester
│   │   ├── charts/                           # SVG DecayCurveChart, OctaveBarsChart & Comparison overlays
│   │   ├── measurement/                      # LiveVUMeter, LevelBubble, SPLMeterModal, SignalGeneratorModal, RoomPhotoPicker
│   │   └── treatment/                        # TreatmentSimulator & RoomModesCalculator
│   └── services/
│       ├── audio/                            # audioRecorder, audioPermissions, wavParser, signalGenerator
│       ├── auth/                             # authService & authValidation
│       ├── dsp/                              # impulseDetector, schroeder, octaveFilter, clarityMetrics, roomModes, multiClapAverager
│       ├── export/                           # pdfCertificate, csvFormatter, csvExporter, exportService
│       ├── location/                         # locationService
│       ├── media/                            # photoPersistence & photoRefHelper
│       ├── notifications/                    # notificationService (deep-link listeners, OSHA alerts, daily schedule)
│       ├── sensors/                          # stabilityGuard (Accelerometer)
│       ├── storage/                          # historyStorage, draftStorage, calibrationStorage
│       └── weather/                          # environmentService & speedOfSound
├── tests/                                    # Automated Node test suites (auth, dsp, env, export, media)
├── PROJECT_REPORT.md                         # Academic Major Project Report with mathematical proofs
└── DEMO_GUIDE.md                             # 3-minute classroom presentation & viva Q&A guide
```

---

## 8. Getting Started & Verification

### 1. Install Dependencies & Launch
```bash
npm install
cp .env.example .env   # Optional: add live Firebase keys (works out-of-the-box with Local Demo Auth)
npx expo start -c
```

### 2. Run Automated Tests & Health Checks
```bash
npm test               # Runs 16 unit tests (DSP, WAV, auth validation, Speed of Sound, CSV, photo refs)
npx expo-doctor        # Validates Expo SDK 58 dependency & config health (20/20 checks)
```

### 3. Android Executable (`.apk`) & Over-The-Air (OTA) Updates
| Artifact / Action | Reference / Command |
| :--- | :--- |
| **Verified EAS Cloud Build** | [`45cfdba3-a0c3-4b0d-a07e-b1777767766e`](https://expo.dev/accounts/itsriteshx/projects/acousti-tape/builds/45cfdba3-a0c3-4b0d-a07e-b1777767766e) (`arm64-v8a`, R8 minified, `15.99 MB`) |
| **Direct Android `.apk` Download** | [Download `AcoustiTape-v1.0.0.apk`](https://expo.dev/artifacts/eas/HZDDceWEEpQOGYnTGqOIEoSx3pP92u2lT0NtWnWy5Bc.apk) |
| **Publish OTA JS/UI Update** | `npx eas-cli@latest update --branch preview --message "Feature update"` |
| **Build Fresh APK via EAS** | `npx eas-cli@latest build -p android --profile preview` |

---

## 9. AI Usage, Iteration & Engineering Q&A

**Q1: How was AI leveraged during development?**  
AI accelerated scaffolding the pure-JavaScript Expo architecture, implementing ISO 3382 mathematical pipelines (Schroeder backward integration, biquad Butterworth filters, $C_{50}/C_{80}$ clarity, room eigenfrequencies), authoring automated Node unit tests, and auditing the mobile codebase against the project evaluation rubric.

**Q2: What concrete bugs were discovered and resolved during testing?**  
1. **`ExponentAV` Runtime Crash in Expo SDK 58 Go:** Running on Android Expo Go surfaced `[runtime not ready]: Cannot find native module 'ExponentAV'` because `expo-av` was removed from SDK 58 Expo Go. Migrated all permissions, recording (`AudioModule.AudioRecorder`), and signal playback (`createAudioPlayer`) cleanly to **`expo-audio`**.
2. **Inline `Tab.Navigator` Remounting Bug:** Defining `MainTabs` inside `App()` would cause React Navigation to unmount/remount tabs whenever top-level state changed. Extracted state to [AcoustiContext.js](src/context/AcoustiContext.js) and moved `MainTabs` to top-level scope.
3. **Pre-Peak Double-Clap Blind Spot (Caught by `npm test`):** When a second accidental clap was louder than the first, forward-only scanning missed the earlier peak. Added symmetric backward 8 ms block-RMS scanning prior to `peakBlock` in [impulseDetector.js](src/services/dsp/impulseDetector.js).
4. **Silent Numeric Calculator Fallbacks:** Replaced silent `parseFloat(x) || default` coercion with explicit inline validation error banners in [AdvisorScreen.js](src/screens/AdvisorScreen.js), [TreatmentSimulator.js](src/components/treatment/TreatmentSimulator.js), and [RoomModesCalculator.js](src/components/treatment/RoomModesCalculator.js).

**Q3: Key Engineering Takeaway**  
Reliable mobile signal processing requires far more than textbook math: defending against microphone noise floors (via Schroeder $T_{20}$ regression), handling compressed Android audio containers gracefully (`wavParser.js` fallback), separating temporary camera URIs from permanent `documentDirectory` storage, and wiring native Stack navigation and `AppState` transitions turn a prototype into a dependable field instrument.
