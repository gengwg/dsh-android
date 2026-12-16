import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ConnectionGate } from '../features/connection/ConnectionGate';
import { ConnectionProvider } from '../features/connection/ConnectionProvider';

export default function RootLayout() {
  return (
    <ConnectionProvider>
      {/* The app is light-only; "auto" would follow system dark mode. */}
      <StatusBar style="dark" />
      <ConnectionGate>
        <Stack>
          <Stack.Screen name="index" options={{ title: 'DSH Sessions' }} />
          <Stack.Screen name="session/[id]" options={{ title: 'Session' }} />
          <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        </Stack>
      </ConnectionGate>
    </ConnectionProvider>
  );
}
