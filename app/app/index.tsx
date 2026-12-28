import { SyncBar } from '@/components/sync-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useApp, useData } from '@/lib/app-context';
import { summarise } from '@/lib/report';
import { router, Stack } from 'expo-router';
import { PlusIcon } from 'lucide-react-native';
import { Alert, FlatList, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function Inspections() {
  const { account, status, signOut } = useApp();
  const rows = useData(async (store) => {
    const sites = new Map((await store.sites()).map((site) => [site.id, site.name]));
    return Promise.all(
      (await store.inspections()).map(async (inspection) => {
        const findings = await store.findings(inspection.id);
        return { inspection, site: sites.get(inspection.site_id) ?? 'Unknown site', summary: summarise(findings).text };
      }),
    );
  });

  function confirmSignOut() {
    const kept = status.waiting ? ' Changes not yet sent stay on this phone and go up when you sign in again.' : '';
    Alert.alert('Sign out?', `${account?.session.name}.${kept}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', onPress: () => void signOut() },
    ]);
  }

  return (
    <SafeAreaView edges={['bottom']} className="flex-1 bg-background">
      <Stack.Screen
        options={{
          headerRight: () => (
            <Button variant="ghost" size="sm" onPress={confirmSignOut}>
              <Text>Sign out</Text>
            </Button>
          ),
        }}
      />
      <SyncBar />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.inspection.id}
        contentContainerClassName="gap-3 p-4"
        ListEmptyComponent={
          rows && (
            <Text className="p-6 text-center text-muted-foreground">
              No inspections yet. Start one; it works without a connection.
            </Text>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            role="button"
            onPress={() => router.push({ pathname: '/inspection/[id]', params: { id: item.inspection.id } })}
            className="gap-1 rounded-xl border border-border bg-card p-4 active:bg-accent">
            <View className="flex-row items-start gap-2">
              <Text className="flex-1 text-lg font-semibold">{item.inspection.title}</Text>
              {item.inspection.status === 'submitted' && (
                <Badge variant="secondary">
                  <Text>Submitted</Text>
                </Badge>
              )}
            </View>
            <Text className="text-sm text-muted-foreground">{item.site}</Text>
            <Text className="text-sm font-medium">{item.summary}</Text>
          </Pressable>
        )}
      />
      <View className="border-t border-border p-4">
        <Button onPress={() => router.push('/new')}>
          <Icon as={PlusIcon} size={18} />
          <Text>New inspection</Text>
        </Button>
      </View>
    </SafeAreaView>
  );
}
