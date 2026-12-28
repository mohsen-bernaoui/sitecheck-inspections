import '@/global.css';

import { AppProvider, useApp } from '@/lib/app-context';
import { NAV_THEME } from '@/lib/theme';
import { PortalHost } from '@rn-primitives/portal';
import { Stack } from 'expo-router';
import { ThemeProvider } from 'expo-router/react-navigation';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'nativewind';
import { ActivityIndicator, View } from 'react-native';

export { ErrorBoundary } from 'expo-router';

export default function RootLayout() {
  const { colorScheme } = useColorScheme();
  const scheme = colorScheme ?? 'light';
  return (
    <ThemeProvider value={NAV_THEME[scheme]}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <AppProvider>
        <Screens />
      </AppProvider>
      <PortalHost />
    </ThemeProvider>
  );
}

function Screens() {
  const { account } = useApp();
  if (account === undefined) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator aria-label="Loading" />
      </View>
    );
  }
  return (
    <Stack>
      <Stack.Protected guard={account !== null}>
        <Stack.Screen name="index" options={{ title: 'Inspections' }} />
        <Stack.Screen name="new" options={{ title: 'New inspection' }} />
        <Stack.Screen name="inspection/[id]" options={{ title: 'Inspection' }} />
        <Stack.Screen name="finding/[id]" options={{ title: 'Item' }} />
        <Stack.Screen name="conflicts" options={{ title: 'Review changes' }} />
      </Stack.Protected>
      <Stack.Protected guard={account === null}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}
