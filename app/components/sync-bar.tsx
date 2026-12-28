import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-context';
import { cn } from '@/lib/utils';
import { router } from 'expo-router';
import { AlertTriangleIcon, CheckIcon, CloudOffIcon, RefreshCwIcon } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Always says where the person's work is: on the server, on its way, or still only on this phone. */
export function SyncBar() {
  const { status, syncNow } = useApp();
  const attention = status.conflicts + status.problems;

  let icon = CheckIcon;
  let text = status.connection === 'unknown' ? 'Checking the server…' : 'All changes sent';
  if (status.connection === 'offline') {
    icon = CloudOffIcon;
    text = status.waiting ? `Offline. ${count(status.waiting, 'change')} on this phone only` : 'Offline. Showing saved data';
  } else if (status.error) {
    icon = AlertTriangleIcon;
    text = `Could not sync: ${status.error}`;
  } else if (status.waiting) {
    icon = RefreshCwIcon;
    text = status.syncing ? 'Sending…' : `${count(status.waiting, 'change')} waiting to send`;
  }

  return (
    <View className="border-b border-border">
      {attention > 0 && (
        <Pressable role="button" onPress={() => router.push('/conflicts')} className="min-h-12 flex-row items-center gap-3 bg-primary px-4 py-2">
          <Icon as={AlertTriangleIcon} size={18} className="text-primary-foreground" />
          <Text className="flex-1 text-sm font-semibold text-primary-foreground">
            {[status.conflicts ? count(status.conflicts, 'conflict') + ' to resolve' : '', status.problems ? count(status.problems, 'record') + ' not accepted' : '']
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <Text className="text-sm font-semibold text-primary-foreground">Review ›</Text>
        </Pressable>
      )}
      <Pressable role="button" aria-label={`${text}. Sync now`} onPress={syncNow} className="min-h-12 flex-row items-center gap-3 px-4 py-2 active:bg-accent">
        <Icon as={icon} size={18} className={cn(status.connection === 'offline' ? 'text-destructive' : 'text-muted-foreground')} />
        <Text aria-live="polite" className="flex-1 text-sm text-muted-foreground">{text}</Text>
        <Text className="text-sm font-medium text-primary">Sync</Text>
      </Pressable>
    </View>
  );
}
