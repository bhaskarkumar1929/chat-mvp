import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { emitTypingStart, emitTypingStop } from '@/socket/client';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const TYPING_THROTTLE_MS = 2000;

export function Composer({
  conversationId,
  onSend,
  onFocus,
}: {
  conversationId: string;
  onSend: (body: string) => Promise<void> | void;
  onFocus?: () => void;
}) {
  const theme = useTheme();
  const [draft, setDraft] = useState('');
  const lastTypingAt = useRef(0);

  useEffect(() => {
    return () => {
      emitTypingStop({ conversationId });
    };
  }, [conversationId]);

  function handleChange(text: string) {
    setDraft(text);
    if (!text.trim()) {
      lastTypingAt.current = 0;
      emitTypingStop({ conversationId });
      return;
    }

    const now = Date.now();
    if (now - lastTypingAt.current >= TYPING_THROTTLE_MS) {
      lastTypingAt.current = now;
      emitTypingStart({ conversationId });
    }
  }

  async function handleSend() {
    const body = draft.trim();
    if (!body) {
      return;
    }
    setDraft('');
    lastTypingAt.current = 0;
    emitTypingStop({ conversationId });
    await onSend(body);
  }

  return (
    <View style={styles.composer}>
      <TextInput
        value={draft}
        onChangeText={handleChange}
        onFocus={onFocus}
        placeholder="Message"
        placeholderTextColor={theme.textSecondary}
        style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected }]}
        onSubmitEditing={() => {
          void handleSend();
        }}
      />
      <Pressable onPress={() => void handleSend()}>
        <ThemedView type="backgroundSelected" style={styles.send}>
          <ThemedText type="smallBold">Send</ThemedText>
        </ThemedView>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  send: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
  },
});
