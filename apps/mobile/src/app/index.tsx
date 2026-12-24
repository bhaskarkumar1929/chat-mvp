import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fetchHealth, getApiUrl } from '@/api/health';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';

type HealthState =
  | { status: 'loading' }
  | { status: 'ok' }
  | { status: 'error'; message: string };

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

export default function HomeScreen() {
  const [health, setHealth] = useState<HealthState>({ status: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    fetchHealth()
      .then(() => {
        if (!cancelled) {
          setHealth({ status: 'ok' });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setHealth({ status: 'error', message: toErrorMessage(error) });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const retryHealthCheck = useCallback(() => {
    setHealth({ status: 'loading' });
    setReloadKey((current) => current + 1);
  }, []);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ThemedText type="subtitle">Chat MVP</ThemedText>
        <ThemedText themeColor="textSecondary">API health</ThemedText>

        <ThemedView type="backgroundElement" style={styles.card}>
          {health.status === 'loading' ? (
            <>
              <ActivityIndicator />
              <ThemedText>Checking {getApiUrl()}/health</ThemedText>
            </>
          ) : null}

          {health.status === 'ok' ? (
            <>
              <ThemedText type="smallBold">API is healthy</ThemedText>
              <ThemedText type="code">{'{ "ok": true }'}</ThemedText>
            </>
          ) : null}

          {health.status === 'error' ? (
            <>
              <ThemedText type="smallBold">API is unreachable</ThemedText>
              <ThemedText themeColor="textSecondary">{health.message}</ThemedText>
            </>
          ) : null}
        </ThemedView>

        <Pressable onPress={retryHealthCheck} style={styles.retry}>
          <ThemedView type="backgroundSelected" style={styles.retryInner}>
            <ThemedText type="smallBold">Check again</ThemedText>
          </ThemedView>
        </Pressable>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.three,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
  },
  card: {
    gap: Spacing.two,
    padding: Spacing.four,
    borderRadius: Spacing.three,
  },
  retry: {
    alignSelf: 'flex-start',
  },
  retryInner: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
  },
});
