import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type { Similar } from '@/lib/api';
import { Unavailable } from '@/lib/api';
import { useAccount } from '@/lib/app-context';
import type { Finding } from '@/lib/sync/model';
import { SparklesIcon } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';

interface Props {
  finding: Finding;
  onUse: (suggestion: { severity: string | null; fix: string }) => void;
}

/** What was done about similar defects before. The person sees the cases behind the suggestion and decides. */
export function Suggestions({ finding, onUse }: Props) {
  const { api } = useAccount();
  const [found, setFound] = React.useState<Similar | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function look() {
    setBusy(true);
    setMessage(null);
    try {
      setFound(await api.similar(`${finding.title}. ${finding.note}`, finding.id));
    } catch (error) {
      setFound(null);
      setMessage(
        error instanceof Unavailable
          ? 'Suggestions need a connection. Everything else works without one.'
          : (error as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View className="gap-2">
      <Button variant="secondary" onPress={look} disabled={busy}>
        <Icon as={SparklesIcon} size={18} />
        <Text>{busy ? 'Looking…' : 'Find similar past defects'}</Text>
      </Button>
      {message && <Text role="alert" className="text-sm text-muted-foreground">{message}</Text>}
      {found?.matches.length === 0 && (
        <Text className="text-sm text-muted-foreground">No past defect is close enough to suggest anything.</Text>
      )}
      {found?.suggestion && (
        <View className="gap-2 rounded-lg border border-primary bg-card p-3">
          <Text className="font-semibold">
            Suggested{found.suggestion.severity ? `: ${found.suggestion.severity} severity` : ''}
          </Text>
          <Text>{found.suggestion.fix}</Text>
          <Button onPress={() => onUse(found.suggestion!)}>
            <Text>Use this suggestion</Text>
          </Button>
        </View>
      )}
      {found?.matches.map((match) => (
        <View key={match.id} className="gap-0.5 rounded-lg border border-border bg-card p-3">
          <Text className="text-sm font-semibold">{match.title}</Text>
          <Text className="text-xs text-muted-foreground">
            {match.site}
            {match.severity ? ` · ${match.severity}` : ''}
          </Text>
          <Text className="text-sm">{match.fix}</Text>
        </View>
      ))}
    </View>
  );
}
