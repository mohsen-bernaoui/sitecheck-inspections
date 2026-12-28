import { Choice } from '@/components/choice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { useAccount, useData } from '@/lib/app-context';
import { templates } from '@/lib/templates';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import * as React from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function NewInspection() {
  const { store } = useAccount();
  const sites = useData((s) => s.sites());
  const [siteId, setSiteId] = React.useState<string | null>(null);
  const [templateId, setTemplateId] = React.useState<(typeof templates)[number]['id']>('fire');
  const [title, setTitle] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const template = templates.find((t) => t.id === templateId)!;
  const suggested = `${template.name}, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  const site = siteId ?? (sites?.length ? String(sites[0].id) : null);

  async function create() {
    if (!site) return;
    setBusy(true);
    const id = randomUUID();
    await store.edit('inspection', id, { site_id: Number(site), title: title.trim() || suggested });
    for (const item of template.items) await store.edit('finding', randomUUID(), { inspection_id: id, title: item });
    router.replace({ pathname: '/inspection/[id]', params: { id } });
  }

  return (
    <SafeAreaView edges={['bottom']} className="flex-1 bg-background">
      {/* Without this the keyboard covers the Start button while the title is being typed. */}
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView contentContainerClassName="gap-5 p-4" keyboardShouldPersistTaps="handled">
          <View className="gap-2">
            <Text className="font-semibold">Site</Text>
            {sites?.length === 0 && (
              <Text className="text-muted-foreground">Sites are downloaded on first sync. Connect once, then try again.</Text>
            )}
            <Choice stacked label="Site" value={site} onChange={setSiteId} options={(sites ?? []).map((s) => ({ value: String(s.id), text: s.name }))} />
          </View>
          <View className="gap-2">
            <Text className="font-semibold">Checklist</Text>
            <Choice label="Checklist" value={templateId} onChange={setTemplateId} options={templates.map((t) => ({ value: t.id, text: t.name }))} />
            <Text className="text-sm text-muted-foreground">
              {template.items.length ? template.items.join(' · ') : 'Add your own items as you go.'}
            </Text>
          </View>
          <View className="gap-2">
            <Text className="font-semibold">Title</Text>
            <Input aria-label="Title" value={title} onChangeText={setTitle} placeholder={suggested} maxLength={120} />
          </View>
        </ScrollView>
        <View className="border-t border-border p-4">
          <Button onPress={create} disabled={!site || busy}>
            <Text>Start inspection</Text>
          </Button>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
