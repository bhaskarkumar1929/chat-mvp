import { Pressable, StyleSheet, View } from 'react-native';

import { receiptTicks, type LocalMessage } from '@/chat/history';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

export function MessageBubble({
  message,
  mine,
  onLongPress,
  onEdit,
}: {
  message: LocalMessage;
  mine: boolean;
  onLongPress?: () => void;
  onEdit?: () => void;
}) {
  const ticks = receiptTicks(message.status, message.pending, message.failed);
  const read = message.status === 'read' && !message.pending && !message.failed;
  const canEdit = mine && !message.pending && !message.failed;
  const showMeta = Boolean(message.editedAt) || mine;

  function handleEdit() {
    if (!canEdit) {
      return;
    }
    (onEdit ?? onLongPress)?.();
  }

  return (
    <View style={[styles.bubbleRow, mine ? styles.mineRow : styles.theirRow]}>
      <Pressable
        onPress={canEdit ? handleEdit : undefined}
        onLongPress={canEdit ? handleEdit : undefined}
        delayLongPress={350}
        hitSlop={12}
        pressRetentionOffset={20}
        collapsable={false}
        style={styles.bubblePressable}
      >
        <ThemedView type={mine ? 'backgroundSelected' : 'backgroundElement'} style={styles.bubble}>
          <ThemedText>{message.body}</ThemedText>
          {showMeta ? (
            <View style={styles.meta}>
              {message.editedAt ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Edited
                </ThemedText>
              ) : null}
              {canEdit ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Edit
                </ThemedText>
              ) : null}
              {mine ? (
                <ThemedText type="small" themeColor={read ? 'text' : 'textSecondary'} style={read ? styles.readTicks : undefined}>
                  {ticks}
                </ThemedText>
              ) : null}
            </View>
          ) : null}
        </ThemedView>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bubbleRow: {
    width: '100%',
    flexDirection: 'row',
  },
  mineRow: {
    justifyContent: 'flex-end',
  },
  theirRow: {
    justifyContent: 'flex-start',
  },
  bubblePressable: {
    maxWidth: '80%',
    minWidth: 44,
    minHeight: 44,
  },
  bubble: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.three,
    gap: Spacing.one,
  },
  meta: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: Spacing.two,
  },
  readTicks: {
    color: '#1D9BF0',
  },
});
