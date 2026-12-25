import { languageEnglishName, type MessageDto, type MessageStatus, type PresenceDto } from '@chat-mvp/shared';

export type LocalMessage = MessageDto & {
  pending?: boolean;
  failed?: boolean;
};

const STATUS_RANK: Record<MessageStatus, number> = {
  sent: 0,
  delivered: 1,
  read: 2,
};

export function higherStatus(left: MessageStatus, right: MessageStatus): MessageStatus {
  return STATUS_RANK[left] >= STATUS_RANK[right] ? left : right;
}

function mergeServerMessage(current: LocalMessage | undefined, incoming: MessageDto): LocalMessage {
  if (!current) {
    return { ...incoming, pending: false, failed: false };
  }
  return {
    ...current,
    ...incoming,
    status: higherStatus(current.status, incoming.status),
    editedAt: incoming.editedAt ?? current.editedAt ?? null,
    pending: false,
    failed: false,
  };
}

export function toNewestFirst(items: MessageDto[]): MessageDto[] {
  return [...items].reverse();
}

export function mergeOlderPage(existing: LocalMessage[], pageItems: MessageDto[]): LocalMessage[] {
  const seenIds = new Set(existing.map((item) => item.id));
  const seenClientIds = new Set(existing.map((item) => item.clientId));
  const older = toNewestFirst(pageItems).filter(
    (item) => !seenIds.has(item.id) && !seenClientIds.has(item.clientId),
  );
  return [...existing, ...older];
}

export function replaceWithLatestPage(pageItems: MessageDto[]): LocalMessage[] {
  return toNewestFirst(pageItems);
}

export function prependOptimistic(existing: LocalMessage[], message: LocalMessage): LocalMessage[] {
  return [message, ...existing.filter((item) => item.clientId !== message.clientId)];
}

export function mergeCatchUpMessages(existing: LocalMessage[], incoming: MessageDto[]): LocalMessage[] {
  const byClientId = new Map<string, LocalMessage>();
  const idToClientId = new Map<string, string>();

  for (const item of existing) {
    byClientId.set(item.clientId, item);
    idToClientId.set(item.id, item.clientId);
  }

  for (const message of incoming) {
    const existingClientId = byClientId.has(message.clientId)
      ? message.clientId
      : idToClientId.get(message.id);
    const current = existingClientId ? byClientId.get(existingClientId) : undefined;
    if (current && current.clientId !== message.clientId) {
      byClientId.delete(current.clientId);
    }
    byClientId.set(message.clientId, mergeServerMessage(current, message));
    idToClientId.set(message.id, message.clientId);
  }

  return [...byClientId.values()].sort((left, right) => {
    const time = right.createdAt.localeCompare(left.createdAt);
    return time !== 0 ? time : right.id.localeCompare(left.id);
  });
}

export function appendInboundMessage(existing: LocalMessage[], message: MessageDto): LocalMessage[] {
  const matchIndex = existing.findIndex((item) => item.id === message.id || item.clientId === message.clientId);
  if (matchIndex >= 0) {
    return existing.map((item, index) => (index === matchIndex ? mergeServerMessage(item, message) : item));
  }
  return [message, ...existing];
}

export function reconcileOptimistic(
  existing: LocalMessage[],
  clientId: string,
  serverMessage: MessageDto,
): LocalMessage[] {
  return existing.map((item) => (item.clientId === clientId ? mergeServerMessage(item, serverMessage) : item));
}

export function markOptimisticFailed(existing: LocalMessage[], clientId: string): LocalMessage[] {
  return existing.map((item) =>
    item.clientId === clientId ? { ...item, pending: false, failed: true } : item,
  );
}

export function applyMessageStatus(
  existing: LocalMessage[],
  messageId: string,
  status: MessageStatus,
  clientId?: string,
): LocalMessage[] {
  return existing.map((item) => {
    if (item.id !== messageId && item.clientId !== messageId && item.clientId !== clientId) {
      return item;
    }
    if (STATUS_RANK[status] <= STATUS_RANK[item.status]) {
      return item;
    }
    return { ...item, status };
  });
}

export function applyConversationRead(
  existing: LocalMessage[],
  lastReadMessageId: string,
  readerId: string,
  currentUserId: string,
): LocalMessage[] {
  if (readerId === currentUserId) {
    return existing;
  }
  const cursor = existing.find((item) => item.id === lastReadMessageId);
  if (!cursor) {
    return existing;
  }
  return existing.map((item) => {
    if (item.senderId !== currentUserId) {
      return item;
    }
    const olderOrEqual =
      item.createdAt < cursor.createdAt || (item.createdAt === cursor.createdAt && item.id <= cursor.id);
    if (!olderOrEqual) {
      return item;
    }
    return { ...item, status: higherStatus(item.status, 'read') };
  });
}

export function applyMessageEdit(existing: LocalMessage[], message: MessageDto): LocalMessage[] {
  return existing.map((item) =>
    item.id === message.id || item.clientId === message.clientId ? mergeServerMessage(item, message) : item,
  );
}

export function visibleMessageBody(message: Pick<LocalMessage, 'body' | 'originalText'>, showOriginal: boolean): string {
  if (showOriginal) {
    return message.originalText || message.body;
  }
  return message.body;
}

export function translationCaption(
  message: Pick<LocalMessage, 'translatedText' | 'sourceLanguage' | 'originalText'>,
): string | null {
  if (!message.translatedText || message.translatedText === message.originalText) {
    return null;
  }
  return `Translated from ${languageEnglishName(message.sourceLanguage)}`;
}

export function receiptLabel(status: MessageStatus, pending?: boolean, failed?: boolean): string {
  if (failed) {
    return 'Failed';
  }
  if (pending) {
    return 'Sending';
  }
  if (status === 'read') {
    return 'Read';
  }
  if (status === 'delivered') {
    return 'Delivered';
  }
  return 'Sent';
}

export function receiptTicks(status: MessageStatus, pending?: boolean, failed?: boolean): string {
  if (failed) {
    return '!';
  }
  if (pending) {
    return '…';
  }
  if (status === 'delivered' || status === 'read') {
    return '✓✓';
  }
  return '✓';
}

export function formatPresence(presence: PresenceDto | null | undefined): string {
  if (!presence) {
    return '';
  }
  if (presence.status === 'online') {
    return 'Online';
  }
  if (presence.lastSeenAt) {
    return `Last seen ${new Date(presence.lastSeenAt).toLocaleString()}`;
  }
  return 'Offline';
}

export function undeliveredInboundIds(messages: LocalMessage[], userId: string): string[] {
  return messages
    .filter((message) => message.senderId !== userId && message.status === 'sent' && !message.pending)
    .map((message) => message.id);
}

export function inboundMessageIds(messages: LocalMessage[], userId: string): string[] {
  return messages.filter((message) => message.senderId !== userId && !message.pending).map((message) => message.id);
}

function uuidFromBytes(bytes: Uint8Array): string {
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createClientId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  return uuidFromBytes(bytes);
}
