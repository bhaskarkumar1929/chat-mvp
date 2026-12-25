import { Link } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type AuthScreenProps = {
  title: string;
  submitLabel: string;
  alternateHref: '/login' | '/register';
  alternateLabel: string;
  includeDisplayName?: boolean;
  prefillSeededAccount?: boolean;
  onSubmit: (values: { email: string; password: string; displayName: string }) => Promise<void>;
};

export function AuthScreen({
  title,
  submitLabel,
  alternateHref,
  alternateLabel,
  includeDisplayName = false,
  prefillSeededAccount = false,
  onSubmit,
}: AuthScreenProps) {
  const theme = useTheme();
  const [email, setEmail] = useState(prefillSeededAccount ? 'alice@example.com' : '');
  const [password, setPassword] = useState(prefillSeededAccount ? 'Password123!' : '');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ email, password, displayName });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Unable to continue');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.form}>
          <ThemedText type="subtitle">{title}</ThemedText>
          <ThemedText themeColor="textSecondary">
            Seeded accounts: alice@example.com or bob@example.com, password Password123!
          </ThemedText>

          {includeDisplayName ? (
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Display name"
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="words"
              style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected }]}
            />
          ) : null}

          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="Email"
            placeholderTextColor={theme.textSecondary}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected }]}
          />
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            placeholderTextColor={theme.textSecondary}
            secureTextEntry
            autoComplete="password"
            style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected }]}
          />

          {error ? <ThemedText themeColor="textSecondary">{error}</ThemedText> : null}

          <Pressable onPress={() => void handleSubmit()} disabled={submitting} style={styles.button}>
            <ThemedView type="backgroundSelected" style={styles.buttonInner}>
              {submitting ? <ActivityIndicator /> : <ThemedText type="smallBold">{submitLabel}</ThemedText>}
            </ThemedView>
          </Pressable>

          <Link href={alternateHref}>
            <ThemedText type="linkPrimary">{alternateLabel}</ThemedText>
          </Link>
        </KeyboardAvoidingView>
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
    justifyContent: 'center',
  },
  form: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: Spacing.three,
  },
  input: {
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  button: {
    alignSelf: 'flex-start',
  },
  buttonInner: {
    minWidth: 120,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
  },
});
