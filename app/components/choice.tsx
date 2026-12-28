import { Text } from '@/components/ui/text';
import { cn } from '@/lib/utils';
import { Pressable, View } from 'react-native';

interface Props<T extends string> {
  label: string;
  options: readonly { value: T; text: string }[];
  value: T | null;
  onChange: (value: T) => void;
  /** One option per row, for long names. */
  stacked?: boolean;
}

/** Pick one. Selection shows as fill and a tick, not colour alone. */
export function Choice<T extends string>({ label, options, value, onChange, stacked }: Props<T>) {
  return (
    <View role="radiogroup" aria-label={label} className={cn('gap-2', stacked ? '' : 'flex-row flex-wrap')}>
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable
            key={option.value}
            role="radio"
            aria-checked={chosen}
            onPress={() => onChange(option.value)}
            className={cn(
              'min-h-12 justify-center rounded-md border px-4 py-2',
              stacked ? '' : 'grow items-center',
              chosen ? 'border-primary bg-primary' : 'border-input bg-card active:bg-accent',
            )}>
            <Text className={cn('text-sm font-medium', chosen ? 'text-primary-foreground' : 'text-foreground')}>
              {chosen ? `✓ ${option.text}` : option.text}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
