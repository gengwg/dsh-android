import { Stack } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Button,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { StatusBanner } from '../../components/StatusBanner';
import { useConnection } from './ConnectionProvider';
import { scanDshQrCode } from './qrScanner';

export function ConnectScreen() {
  const { controller, snapshot } = useConnection();
  const [serverUrl, setServerUrl] = useState(snapshot.serverUrl ?? '');
  const [launchToken, setLaunchToken] = useState('');
  const [showLaunchToken, setShowLaunchToken] = useState(false);
  const [allowInsecureHttp, setAllowInsecureHttp] = useState(false);
  const [scanError, setScanError] = useState<string>();
  // A ref, not state: a second tap can land before a re-render disables the button.
  const scanning = useRef(false);
  const connecting = snapshot.status === 'connecting';

  async function connect() {
    const token = launchToken;
    try {
      await controller.connect({ serverUrl, launchToken: token, allowInsecureHttp });
    } finally {
      setLaunchToken('');
    }
  }

  async function scanQrCode() {
    if (scanning.current) return;
    scanning.current = true;
    setScanError(undefined);
    try {
      let qrUrl: string | undefined;
      try {
        qrUrl = await scanDshQrCode();
      } catch {
        setScanError('The QR scanner could not start. Use a launch token instead.');
        return;
      }
      if (qrUrl !== undefined) await controller.connectWithQr({ qrUrl, allowInsecureHttp });
    } finally {
      scanning.current = false;
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Connect to DSH' }} />
      <Text style={styles.title}>Connect to DSH</Text>
      <Text>Scan the sign-in QR code from Settings &gt; Remote connection in DSH, or use your DSH base URL and a launch token from its connection link.</Text>
      {snapshot.error && <StatusBanner text={snapshot.error} tone="error" />}
      {scanError && <StatusBanner text={scanError} tone="error" />}
      <Button
        accessibilityLabel="Scan QR code"
        title="Scan QR code"
        disabled={connecting}
        onPress={() => void scanQrCode()}
      />
      <TextInput
        accessibilityLabel="DSH server URL"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        onChangeText={setServerUrl}
        placeholder="https://dsh.example.com"
        style={styles.input}
        value={serverUrl}
      />
      <TextInput
        accessibilityLabel="DSH launch token"
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={setLaunchToken}
        placeholder="Launch token"
        secureTextEntry={!showLaunchToken}
        style={styles.input}
        value={launchToken}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={showLaunchToken ? 'Hide launch token' : 'Show launch token'}
        onPress={() => setShowLaunchToken(current => !current)}
        style={styles.tokenVisibilityButton}
      >
        <Text style={styles.tokenVisibilityText}>{showLaunchToken ? 'Hide token' : 'Show token'}</Text>
      </Pressable>
      <View style={styles.insecureRow}>
        <Text style={styles.insecureText}>Allow HTTP for development</Text>
        <Switch value={allowInsecureHttp} onValueChange={setAllowInsecureHttp} />
      </View>
      {allowInsecureHttp && (
        <StatusBanner text="HTTP can expose prompts and credentials on the network. Android may still block cleartext traffic." tone="error" />
      )}
      <Button
        title={connecting ? 'Connecting…' : 'Connect'}
        disabled={connecting || !serverUrl.trim() || !launchToken.trim()}
        onPress={() => void connect()}
      />
      <Text style={styles.note}>
        QR codes and launch tokens are used once and are not saved. Reusable cookies are encrypted with Expo Secure Store.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, gap: 16, justifyContent: 'center', padding: 24 },
  title: { fontSize: 28, fontWeight: '600' },
  input: { borderColor: '#d1d5db', borderRadius: 10, borderWidth: 1, padding: 12 },
  tokenVisibilityButton: { alignSelf: 'flex-end', justifyContent: 'center', minHeight: 44 },
  tokenVisibilityText: { color: '#1d4ed8', fontSize: 14 },
  insecureRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  insecureText: { flexShrink: 1 },
  note: { color: '#4b5563', fontSize: 13, lineHeight: 19 },
});
