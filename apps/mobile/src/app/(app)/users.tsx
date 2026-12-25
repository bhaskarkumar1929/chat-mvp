import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, TextInput } from 'react-native';
import type { UserDto } from '@chat-mvp/shared';

import { openDirectConversation } from '@/api/conversations';
import { searchUsers } from '@/api/users';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export default function UsersScreen() {
  const router = useRouter();
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<UserDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    searchUsers(query)
      .then((result) => {
        if (!cancelled) {
          setItems(result.items);
          setError(null);
        }
      })
      .catch((searchError: unknown) => {
        if (!cancelled) {
          setError(searchError instanceof Error ? searchError.message : 'Unable to search users');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [query]);

  async function startChat(peer: UserDto) {
    setOpeningId(peer.id);
    setError(null);
    try {
      const result = await openDirectConversation(peer.id);
      router.replace({
        pathname: '/chat/[conversationId]',
        params: { conversationId: result.conversation.id },
      });
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : 'Unable to open conversation');
    } finally {
      setOpeningId(null);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <TextInput
        value={query}
        placeholder="Search by name or email"
        placeholderTextColor={theme.textSecondary}
        autoCapitalize="none"
        onChangeText={(value) => {
          setQuery(value);
          setLoading(true);
        }}
        style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected }]}
      />
      {loading ? <ActivityIndicator /> : null}
      {error ? <ThemedText themeColor="textSecondary">{error}</ThemedText> : null}
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <Pressable onPress={() => void startChat(item)} disabled={openingId === item.id}>
            <ThemedView type="backgroundElement" style={styles.row}>
              <ThemedText type="smallBold">{item.displayName}</ThemedText>
              <ThemedText themeColor="textSecondary">{item.email}</ThemedText>
            </ThemedView>
          </Pressable>
        )}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  input: {
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  list: {
    gap: Spacing.two,
  },
  row: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
    gap: Spacing.one,
  },
});
