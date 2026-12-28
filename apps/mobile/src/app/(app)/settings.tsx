import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LANGUAGES } from '@chat-mvp/shared';

import { updateLanguagePreferences } from '@/api/users';
import { updateSessionUser } from '@/auth/session';
import { useSession } from '@/auth/session-provider';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

export default function LanguageSettingsScreen() {
  const session = useSession();
  const [active, setActive] = useState(session.user?.activeLanguage ?? 'en');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const result = await updateLanguagePreferences([active], active);
      updateSessionUser(result.user);
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save language');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['bottom']}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText themeColor="textSecondary">
            Choose one language. Incoming messages and call speech are translated into this language.
          </ThemedText>
          {error ? <ThemedText themeColor="textSecondary">{error}</ThemedText> : null}
          {saved ? (
            <ThemedText themeColor="textSecondary">
              Saved. Incoming messages and later call speech use this language.
            </ThemedText>
          ) : null}
          <View style={styles.list}>
            {LANGUAGES.map((language) => {
              const selected = active === language.code;
              return (
                <Pressable
                  key={language.code}
                  onPress={() => {
                    setSaved(false);
                    setActive(language.code);
                  }}>
                  <ThemedView type={selected ? 'backgroundSelected' : 'backgroundElement'} style={styles.row}>
                    <View style={styles.rowText}>
                      <ThemedText type="smallBold">
                        {language.englishName}
                        {selected ? ' · Selected' : ''}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {language.nativeName}
                      </ThemedText>
                    </View>
                  </ThemedView>
                </Pressable>
              );
            })}
          </View>
          <Pressable onPress={() => void save()} disabled={saving} style={styles.save}>
            <ThemedText type="linkPrimary">{saving ? 'Saving…' : 'Save language'}</ThemedText>
          </Pressable>
        </ScrollView>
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
  },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  list: {
    gap: Spacing.two,
  },
  row: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowText: {
    gap: Spacing.half,
  },
  save: {
    alignSelf: 'flex-start',
    paddingVertical: Spacing.two,
  },
});
