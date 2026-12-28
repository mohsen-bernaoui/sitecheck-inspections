import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { router } from 'expo-router';
import { View } from 'react-native';

/** A record deleted on another phone while this one had it open. */
export function Gone({ what }: { what: string }) {
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-background p-6">
      <Text className="text-center text-muted-foreground">This {what} was deleted.</Text>
      <Button onPress={() => router.dismissTo('/')}>
        <Text>Back to inspections</Text>
      </Button>
    </View>
  );
}
