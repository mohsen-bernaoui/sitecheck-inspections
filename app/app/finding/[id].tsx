import { Choice } from '@/components/choice';
import { Gone } from '@/components/gone';
import { Suggestions } from '@/components/suggestions';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { Textarea } from '@/components/ui/textarea';
import { useAccount, useData } from '@/lib/app-context';
import { keepPhoto } from '@/lib/native';
import type { Finding, Photo } from '@/lib/sync/model';
import { useDraft } from '@/lib/use-draft';
import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { CameraIcon, ImageIcon } from 'lucide-react-native';
import { Alert, Image, KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const results = [
  { value: 'unchecked', text: 'Not checked' },
  { value: 'ok', text: 'OK' },
  { value: 'defect', text: 'Defect' },
] as const;

const severities = [
  { value: 'low', text: 'Low' },
  { value: 'medium', text: 'Medium' },
  { value: 'high', text: 'High' },
] as const;

export default function FindingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useData(async (store) => ({ finding: await store.finding(id), photos: await store.photos(id) }), [id]);

  if (!data) return null;
  if (!data.finding || data.finding.deleted) return <Gone what="item" />;
  return <Loaded finding={data.finding} photos={data.photos} />;
}

function Loaded({ finding, photos }: { finding: Finding; photos: Photo[] }) {
  const { store, api } = useAccount();
  const save = (values: Record<string, string | boolean>) => store.edit('finding', finding.id, values);
  const title = useDraft(finding.title, (text) => {
    if (text.trim()) void save({ title: text.trim() });
  });
  const note = useDraft(finding.note, (text) => void save({ note: text }));
  const fix = useDraft(finding.fix, (text) => void save({ fix: text }));
  const defect = finding.result === 'defect';

  async function addPhoto(from: 'camera' | 'library') {
    try {
      if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        Alert.alert('Camera is off for SiteCheck', 'Allow it in Android settings, or choose a photo instead.');
        return;
      }
      const open = from === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await open({ mediaTypes: ['images'], quality: 0.5 });
      if (result.canceled) return;
      const id = randomUUID();
      await store.addPhoto(id, finding.id, await keepPhoto(id, result.assets[0].uri));
    } catch (error) {
      Alert.alert('Could not add the photo', (error as Error).message);
    }
  }

  function remove() {
    Alert.alert('Delete this item?', finding.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void save({ deleted: true }).then(() => router.back()) },
    ]);
  }

  return (
    <SafeAreaView edges={['bottom']} className="flex-1 bg-background">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView contentContainerClassName="gap-5 p-4" keyboardShouldPersistTaps="handled">
          <View className="gap-1">
            <Input aria-label="Item" {...title} maxLength={120} className="text-lg font-semibold" />
            {finding.updated_by && (
              <Text className="text-xs text-muted-foreground">Last synced change by {finding.updated_by}</Text>
            )}
          </View>

          <Choice label="Result" value={finding.result} options={results} onChange={(result) => void save({ result })} />

          {defect && (
            <View className="gap-2">
              <Text className="font-semibold">Severity</Text>
              <Choice
                label="Severity"
                value={finding.severity}
                options={severities}
                onChange={(severity) => void save({ severity })}
              />
            </View>
          )}

          <View className="gap-2">
            <Text className="font-semibold">Note</Text>
            <Textarea aria-label="Note" {...note} maxLength={2000} placeholder="What did you see?" />
          </View>

          {defect && (
            <>
              <View className="gap-2">
                <Text className="font-semibold">Fix</Text>
                <Textarea aria-label="Fix" {...fix} maxLength={2000} placeholder="What should be done?" />
              </View>
              <Suggestions
                finding={finding}
                onUse={({ severity, fix: suggested }) => {
                  // Save anything still being typed first, so it cannot overwrite the suggestion afterwards.
                  fix.onBlur();
                  void save(severity ? { fix: suggested, severity } : { fix: suggested });
                }}
              />
            </>
          )}

          <View className="gap-2">
            <Text className="font-semibold">Photos</Text>
            {photos.map((photo, index) => (
              <View key={photo.id} className="gap-1">
                <Image
                  source={photo.uri ? { uri: photo.uri } : api.photoSource(photo.id)}
                  accessible
                  accessibilityLabel={`Photo ${index + 1} of ${finding.title}`}
                  className="h-48 w-full rounded-lg bg-muted"
                  resizeMode="cover"
                />
                {photo.state !== 'sent' && (
                  <Text className="text-xs text-muted-foreground">
                    {photo.state === 'waiting' ? 'Not sent yet' : 'The server did not accept this photo'}
                  </Text>
                )}
              </View>
            ))}
            <View className="flex-row flex-wrap gap-2">
              <Button variant="secondary" className="grow" onPress={() => void addPhoto('camera')}>
                <Icon as={CameraIcon} size={18} />
                <Text>Take photo</Text>
              </Button>
              <Button variant="outline" className="grow" onPress={() => void addPhoto('library')}>
                <Icon as={ImageIcon} size={18} />
                <Text>Choose photo</Text>
              </Button>
            </View>
          </View>

          <Button variant="ghost" onPress={remove}>
            <Text className="text-destructive">Delete item</Text>
          </Button>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
