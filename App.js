import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  AppState,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import {
  NavigationContainer,
  DarkTheme,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import { COLORS } from './src/constants/theme';
import { AcoustiContext, useAcousti } from './src/context/AcoustiContext';
import { MeasureScreen } from './src/screens/MeasureScreen';
import { ResultsScreen } from './src/screens/ResultsScreen';
import { AdvisorScreen } from './src/screens/AdvisorScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { ComparisonModal } from './src/components/measurement/ComparisonModal';
import { AuthModal } from './src/components/auth/AuthModal';
import { saveMeasurement, getAllMeasurements } from './src/services/storage/historyStorage';
import { subscribeAuthState } from './src/services/auth/authService';
import {
  setupNotifications,
  sendAuditCompleteNotification,
  addNotificationTapListener,
  getInitialNotificationData,
} from './src/services/notifications/notificationService';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
export const navigationRef = createNavigationContainerRef();

const AcoustiTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: COLORS.background,
    card: COLORS.surface,
    text: COLORS.text,
    border: COLORS.border,
    primary: COLORS.primary,
  },
};

function MeasureTabScreen({ navigation, route }) {
  const { currentMeasurement, onMeasurementComplete } = useAcousti();
  return (
    <MeasureScreen
      navigation={navigation}
      route={route}
      onMeasurementComplete={onMeasurementComplete}
      lastMeasurement={currentMeasurement}
    />
  );
}

function HistoryTabScreen({ navigation, route }) {
  const { onCompareRooms } = useAcousti();
  return (
    <HistoryScreen
      navigation={navigation}
      route={route}
      onCompareRooms={onCompareRooms}
    />
  );
}

function ResultsStackScreen({ navigation, route }) {
  const { currentMeasurement } = useAcousti();
  return (
    <ResultsScreen
      navigation={navigation}
      route={route}
      measurement={currentMeasurement}
      onNewMeasurement={() => navigation.navigate('MainTabs', { screen: 'Measure' })}
    />
  );
}

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: styles.tabBar,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarLabelStyle: styles.tabLabel,
        tabBarIcon: ({ focused, color }) => {
          let iconName = 'mic-outline';
          if (route.name === 'Measure') iconName = focused ? 'mic' : 'mic-outline';
          else if (route.name === 'History') iconName = focused ? 'time' : 'time-outline';
          else if (route.name === 'Standards') iconName = focused ? 'book' : 'book-outline';
          return <Ionicons name={iconName} size={22} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Measure" component={MeasureTabScreen} />
      <Tab.Screen name="History" component={HistoryTabScreen} />
      <Tab.Screen name="Standards" component={AdvisorScreen} />
    </Tab.Navigator>
  );
}

export default function App() {
  const [currentMeasurement, setCurrentMeasurement] = useState(null);
  const [user, setUser] = useState(null);
  const [pushToken, setPushToken] = useState(null);
  const [authModalVisible, setAuthModalVisible] = useState(false);
  const [comparisonModal, setComparisonModal] = useState({
    visible: false,
    roomA: null,
    roomB: null,
  });

  const navigateToResultById = (measurementId, fallbackMeasurement = null) => {
    if (!navigationRef.isReady()) return;
    if (fallbackMeasurement) {
      navigationRef.navigate('Results', {
        measurementId: fallbackMeasurement.id,
        measurement: fallbackMeasurement,
      });
      return;
    }
    if (measurementId) {
      navigationRef.navigate('Results', { measurementId });
    }
  };

  useEffect(() => {
    getAllMeasurements().then((list) => {
      if (list && list.length > 0) {
        setCurrentMeasurement(list[0]);
      }
    });

    const unsubscribeAuth = subscribeAuthState((activeUser) => {
      setUser(activeUser);
    });

    setupNotifications().then(({ expoPushToken }) => {
      if (expoPushToken) setPushToken(expoPushToken);
    });

    getInitialNotificationData().then((data) => {
      if (data?.screen === 'Results' && data?.measurementId) {
        setTimeout(() => navigateToResultById(data.measurementId), 300);
      }
    });

    const unsubscribeNotifTap = addNotificationTapListener((data) => {
      if (data?.screen === 'Results' && data?.measurementId) {
        navigateToResultById(data.measurementId);
      }
    });

    return () => {
      unsubscribeAuth();
      unsubscribeNotifTap();
    };
  }, []);

  const handleMeasurementComplete = async (measurement) => {
    setCurrentMeasurement(measurement);
    await saveMeasurement(measurement);

    // Avoid redundant notification banner if user stays in foreground and views Results immediately
    const isBackgrounded = AppState.currentState !== 'active';
    const activeRoute = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : null;
    const isViewingResults = !isBackgrounded || activeRoute === 'Results';

    sendAuditCompleteNotification(measurement, { isViewingResults });
    navigateToResultById(measurement.id, measurement);
  };

  const contextValue = {
    currentMeasurement,
    onMeasurementComplete: handleMeasurementComplete,
    onCompareRooms: (roomA, roomB) => {
      setComparisonModal({ visible: true, roomA, roomB });
    },
  };

  return (
    <SafeAreaProvider>
    <AcoustiContext.Provider value={contextValue}>
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />

        {/* Premium Header Bar */}
        <View style={styles.topBar}>
          <View style={styles.brandGroup}>
            <View style={styles.brandDot} />
            <Text style={styles.topBrand}>AcoustiTape</Text>
          </View>
          <View style={styles.topActions}>
            {currentMeasurement && (
              <Pressable
                style={({ pressed }) => [
                  styles.lastResultPill,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => navigateToResultById(currentMeasurement.id, currentMeasurement)}
              >
                <Ionicons name="stats-chart" size={13} color={COLORS.accent} />
                <Text style={styles.lastResultText}>
                  {currentMeasurement.overallRT60.toFixed(2)}s
                </Text>
              </Pressable>
            )}
            <Pressable
              style={({ pressed }) => [
                styles.accountPill,
                pressed && { opacity: 0.7 },
              ]}
              onPress={() => setAuthModalVisible(true)}
            >
              <Ionicons
                name={user ? 'person-circle' : 'person-circle-outline'}
                size={16}
                color={COLORS.primary}
              />
              <Text style={styles.accountText} numberOfLines={1}>
                {user ? user.displayName : 'Sign In'}
              </Text>
              <Ionicons name="notifications-outline" size={14} color={COLORS.textSecondary} />
            </Pressable>
          </View>
        </View>

        {/* Stable Root Stack + Bottom Tabs Navigator */}
        <NavigationContainer ref={navigationRef} theme={AcoustiTheme}>
          <Stack.Navigator
            screenOptions={{
              headerStyle: { backgroundColor: COLORS.surface },
              headerTintColor: COLORS.text,
              headerTitleStyle: { fontWeight: '700', fontSize: 16 },
              headerBackTitleVisible: false,
            }}
          >
            <Stack.Screen
              name="MainTabs"
              component={MainTabs}
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="Results"
              component={ResultsStackScreen}
              options={({ route }) => ({
                title: route?.params?.measurement?.roomName || 'Acoustic Analysis',
              })}
            />
          </Stack.Navigator>
        </NavigationContainer>

        {/* Room Comparison Modal */}
        <ComparisonModal
          visible={comparisonModal.visible}
          roomA={comparisonModal.roomA}
          roomB={comparisonModal.roomB}
          onClose={() => setComparisonModal({ visible: false, roomA: null, roomB: null })}
        />

        {/* Firebase Auth & Notifications Modal */}
        <AuthModal
          visible={authModalVisible}
          onClose={() => setAuthModalVisible(false)}
          user={user}
          pushToken={pushToken}
          currentMeasurement={currentMeasurement}
        />
      </SafeAreaView>
    </AcoustiContext.Provider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
  },
  topBrand: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lastResultPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  lastResultText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '700',
  },
  accountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: 165,
  },
  accountText: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '600',
  },
  tabBar: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 6,
    paddingBottom: 6,
    height: 60,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
});
