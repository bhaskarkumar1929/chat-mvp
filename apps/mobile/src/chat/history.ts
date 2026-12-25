import type { MessageDto, MessageStatus } from '@chat-mvp/shared';

export type LocalMessage = MessageDto & {
  pending?: boolean;
  failed?: boolean;
};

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

export function appendInboundMessage(existing: LocalMessage[], message: MessageDto): LocalMessage[] {
  const matchIndex = existing.findIndex((item) => item.id === message.id || item.clientId === message.clientId);
  if (matchIndex >= 0) {
    return existing.map((item, index) => (index === matchIndex ? { ...message, pending: false, failed: false } : item));
  }
  return [message, ...existing];
}

export function reconcileOptimistic(
  existing: LocalMessage[],
  clientId: string,
  serverMessage: MessageDto,
): LocalMessage[] {
  return existing.map((item) => (item.clientId === clientId ? serverMessage : item));
}

export function markOptimisticFailed(existing: LocalMessage[], clientId: string): LocalMessage[] {
  return existing.map((item) =>
    item.clientId === clientId ? { ...item, pending: false, failed: true } : item,
  );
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

export function createClientId(): string {
  return globalThis.crypto.randomUUID();
}
