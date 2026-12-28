import { Gone } from '@/components/gone';
import { SyncBar } from '@/components/sync-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { useAccount, useApp, useData } from '@/lib/app-context';
import { summarise } from '@/lib/report';
import { shareReport } from '@/lib/share-report';
import type { Finding, Inspection, Site } from '@/lib/sync/model';
import { useDraft } from '@/lib/use-draft';
import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronRightIcon, FileTextIcon, PlusIcon } from 'lucide-react-native';
import * as React from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function InspectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useData(
    async (store) => {
      const inspection = await store.inspection(id);
      const sites = await store.sites();
      return { inspection, site: sites.find((s) => s.id === inspection?.site_id), findings: await store.findings(id) };
    },
    [id],
  );

  if (!data) return null;
  if (!data.inspection || data.inspection.deleted) return <Gone what="inspection" />;
  return <Loaded inspection={data.inspection} site={data.site} findings={data.findings} />;
}

function Loaded({ inspection, site, findings }: { inspection: Inspection; site?: Site; findings: Finding[] }) {
  const account = useAccount();
  const { status } = useApp();
  const { store } = account;
  const [item, setItem] = React.useState('');
  const [sharing, setSharing] = React.useState(false);
  const title = useDraft(inspection.title, (text) => {
    if (text.trim()) void store.edit('inspection', inspection.id, { title: text.trim() });
  });
  const submitted = inspection.status === 'submitted';

  async function addItem() {
    const text = item.trim();
    if (!text) return;
    setItem('');
    await store.edit('finding', randomUUID(), { inspection_id: inspection.id, title: text });
  }

  async function share() {
    setSharing(true);
    try {
      await shareReport(account, inspection, site, findings, status.waiting);
    } catch (error) {
      Alert.alert('Could not make the report', (error as Error).message);
    } finally {
      setSharing(false);
    }
  }

  function remove() {
    Alert.alert('Delete this inspection?', 'It is deleted for everyone once this phone syncs.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void store.edit('inspection', inspection.id, { deleted: true }).then(() => router.back()),
      },
    ]);
  }

  return (
    <SafeAreaView edges={['bottom']} className="flex-1 bg-background">
      <SyncBar />
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <FlatList
          data={findings}
          keyExtractor={(finding) => finding.id}
          contentContainerClassName="gap-2 p-4"
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View className="gap-2 pb-2">
              <Input aria-label="Inspection name" {...title} maxLength={120} className="text-lg font-semibold" />
              <Text className="text-sm text-muted-foreground">
                {site ? `${site.name}, ${site.address}` : 'Unknown site'}
              </Text>
              <Text className="font-medium">{summarise(findings).text}</Text>
            </View>
          }
          ListEmptyComponent={<Text className="py-4 text-muted-foreground">No items yet. Add the first one below.</Text>}
          renderItem={({ item: finding }) => (
            <Pressable
              role="button"
              onPress={() => router.push({ pathname: '/finding/[id]', params: { id: finding.id } })}
              className="min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 active:bg-accent">
              <Text className="flex-1">{finding.title}</Text>
              <ResultBadge finding={finding} />
              <Icon as={ChevronRightIcon} size={18} className="text-muted-foreground" />
            </Pressable>
          )}
          ListFooterComponent={
            <View className="gap-3 pt-3">
              <View className="flex-row gap-2">
                <Input
                  aria-label="New item"
                  placeholder="Add an item"
                  value={item}
                  onChangeText={setItem}
                  onSubmitEditing={addItem}
                  maxLength={120}
                  className="flex-1"
                />
                <Button size="icon" variant="secondary" aria-label="Add item" onPress={addItem} disabled={!item.trim()}>
                  <Icon as={PlusIcon} size={20} />
                </Button>
              </View>
              <Button onPress={share} disabled={sharing}>
                <Icon as={FileTextIcon} size={18} />
                <Text>{sharing ? 'Making the report…' : 'Share PDF report'}</Text>
              </Button>
              <Button
                variant="outline"
                onPress={() => void store.edit('inspection', inspection.id, { status: submitted ? 'open' : 'submitted' })}>
                <Text>{submitted ? 'Reopen inspection' : 'Mark as submitted'}</Text>
              </Button>
              <Button variant="ghost" onPress={remove}>
                <Text className="text-destructive">Delete inspection</Text>
              </Button>
            </View>
          }
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The result in words, so it does not depend on colour. */
function ResultBadge({ finding }: { finding: Finding }) {
  const defect = finding.result === 'defect';
  const text = defect
    ? `Defect${finding.severity ? `, ${finding.severity}` : ''}`
    : finding.result === 'ok'
      ? 'OK'
      : 'Not checked';
  return (
    <Badge variant={defect ? 'destructive' : finding.result === 'ok' ? 'secondary' : 'outline'}>
      <Text>{text}</Text>
    </Badge>
  );
}
