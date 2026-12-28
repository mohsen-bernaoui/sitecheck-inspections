import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useAccount, useData } from '@/lib/app-context';
import type { Kind, Value } from '@/lib/sync/model';
import type { Store } from '@/lib/sync/store';
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const labels: Record<string, string> = {
  title: 'Name',
  note: 'Note',
  result: 'Result',
  severity: 'Severity',
  fix: 'Fix',
  status: 'Status',
  deleted: 'Deletion',
};

function show(field: string, value: Value): string {
  if (field === 'deleted') return value ? 'Delete it' : 'Keep it';
  if (field === 'result') return value === 'ok' ? 'OK' : value === 'defect' ? 'Defect' : 'Not checked';
  return value === null || value === '' ? 'Nothing' : String(value);
}

async function nameOf(store: Store, kind: Kind, id: string): Promise<string> {
  const record = kind === 'inspection' ? await store.inspection(id) : await store.finding(id);
  return record?.title ?? 'A record';
}

export default function Conflicts() {
  const { store } = useAccount();
  const data = useData(async (s) => ({
    conflicts: await Promise.all(
      (await s.conflicts()).map(async (c) => ({ ...c, name: await nameOf(s, c.kind, c.record_id) })),
    ),
    problems: await Promise.all(
      (await s.problems()).map(async (p) => ({ ...p, name: await nameOf(s, p.kind, p.record_id) })),
    ),
  }));

  if (!data) return null;
  return (
    <SafeAreaView edges={['bottom']} className="flex-1 bg-background">
      <ScrollView contentContainerClassName="gap-4 p-4">
        {data.conflicts.length + data.problems.length === 0 && (
          <Text className="p-6 text-center text-muted-foreground">Nothing left to review.</Text>
        )}

        {data.conflicts.map((c) => (
          <View key={`${c.record_id}.${c.field}`} className="gap-3 rounded-xl border border-border bg-card p-4">
            <View className="gap-1">
              <Text role="heading" className="text-lg font-semibold">{c.name}</Text>
              <Text className="text-sm text-muted-foreground">
                {labels[c.field] ?? c.field}: {c.by} changed this while you were editing it.
              </Text>
            </View>
            <View className="gap-2 rounded-lg border border-border p-3">
              <Text className="text-xs font-medium text-muted-foreground">Yours</Text>
              <Text>{show(c.field, c.mine)}</Text>
              <Button variant="outline" onPress={() => void store.resolve(c.record_id, c.field, 'mine')}>
                <Text>Keep mine</Text>
              </Button>
            </View>
            <View className="gap-2 rounded-lg border border-border p-3">
              <Text className="text-xs font-medium text-muted-foreground">{c.by}’s</Text>
              <Text>{show(c.field, c.theirs)}</Text>
              <Button variant="outline" onPress={() => void store.resolve(c.record_id, c.field, 'theirs')}>
                <Text>Keep theirs</Text>
              </Button>
            </View>
          </View>
        ))}

        {data.problems.map((p) => (
          <View key={p.record_id} className="gap-2 rounded-xl border border-destructive bg-card p-4">
            <Text role="heading" className="text-lg font-semibold">{p.name}</Text>
            <Text className="text-sm">The server did not accept this: {p.reason}.</Text>
            <Button
              variant="outline"
              onPress={() =>
                router.push({
                  pathname: p.kind === 'inspection' ? '/inspection/[id]' : '/finding/[id]',
                  params: { id: p.record_id },
                })
              }>
              <Text>Open and correct it</Text>
            </Button>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
