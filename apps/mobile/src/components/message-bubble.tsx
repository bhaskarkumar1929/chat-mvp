import { StyleSheet, View } from 'react-native';

import { receiptTicks, type LocalMessage } from '@/chat/history';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

export function MessageBubble({ message, mine }: { message: LocalMessage; mine: boolean }) {
  const ticks = receiptTicks(message.status, message.pending, message.failed);
  const read = message.status === 'read' && !message.pending && !message.failed;

  return (
    <View style={[styles.bubbleRow, mine ? styles.mineRow : styles.theirRow]}>
      <ThemedView type={mine ? 'backgroundSelected' : 'backgroundElement'} style={styles.bubble}>
        <ThemedText>{message.body}</ThemedText>
        {mine ? (
          <ThemedText type="small" themeColor={read ? 'text' : 'textSecondary'} style={read ? styles.readTicks : undefined}>
            {ticks}
          </ThemedText>
        ) : null}
      </ThemedView>
    </View>
  );
}

const styles = StyleSheet.create({
  bubbleRow: {
    flexDirection: 'row',
  },
  mineRow: {
    justifyContent: 'flex-end',
  },
  theirRow: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '80%',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.three,
    gap: Spacing.one,
  },
  readTicks: {
    color: '#1D9BF0',
  },
});
