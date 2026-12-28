import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { DEFAULT_SERVER } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import * as React from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function SignIn() {
  const { signIn } = useApp();
  const [server, setServer] = React.useState(DEFAULT_SERVER);
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showServer, setShowServer] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit() {
    if (!email.trim() || !password) return setError('Enter your email and password.');
    setBusy(true);
    setError(null);
    try {
      await signIn(server, email, password);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-background">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView contentContainerClassName="grow justify-center gap-4 p-6" keyboardShouldPersistTaps="handled">
          <View className="gap-1">
            <Text role="heading" className="text-4xl font-extrabold tracking-tight">SiteCheck</Text>
            <Text className="text-muted-foreground">Inspect with no signal. Nothing you write gets lost or overwritten.</Text>
          </View>
          <View className="gap-1.5">
            <Text className="text-sm font-medium">Email</Text>
            <Input aria-label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
          </View>
          <View className="gap-1.5">
            <Text className="text-sm font-medium">Password</Text>
            <Input aria-label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" onSubmitEditing={submit} />
          </View>
          {error && <Text role="alert" className="text-sm font-medium text-destructive">{error}</Text>}
          <Button onPress={submit} disabled={busy}>
            <Text>{busy ? 'Signing in…' : 'Sign in'}</Text>
          </Button>
          {showServer ? (
            <View className="gap-1.5">
              <Text className="text-sm font-medium">Server address</Text>
              <Input aria-label="Server address" value={server} onChangeText={setServer} autoCapitalize="none" keyboardType="url" />
            </View>
          ) : (
            <Button variant="ghost" onPress={() => setShowServer(true)}>
              <Text>Server address</Text>
            </Button>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
