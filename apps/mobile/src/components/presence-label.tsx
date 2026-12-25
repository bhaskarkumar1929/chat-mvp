import type { PresenceDto } from '@chat-mvp/shared';

import { formatPresence } from '@/chat/history';
import { ThemedText } from '@/components/themed-text';

export function PresenceLabel({ presence }: { presence: PresenceDto | null | undefined }) {
  const label = formatPresence(presence);
  if (!label) {
    return null;
  }

  return (
    <ThemedText type="small" themeColor="textSecondary">
      {label}
    </ThemedText>
  );
}
