import type { PresenceDto } from '@chat-mvp/shared';

import { formatPresence } from '@/chat/history';
import { ThemedText } from '@/components/themed-text';

export function PresenceLabel({
  presence,
  numberOfLines,
}: {
  presence: PresenceDto | null | undefined;
  numberOfLines?: number;
}) {
  const label = formatPresence(presence);
  if (!label) {
    return null;
  }

  return (
    <ThemedText type="small" themeColor="textSecondary" numberOfLines={numberOfLines}>
      {label}
    </ThemedText>
  );
}
