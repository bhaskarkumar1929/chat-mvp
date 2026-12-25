import { describe, expect, it } from 'vitest';

import {
  appendInboundMessage,
  applyMessageStatus,
  createClientId,
  formatPresence,
  mergeCatchUpMessages,
  mergeOlderPage,
  receiptLabel,
  receiptTicks,
  replaceWithLatestPage,
} from '../src/chat/history';
import type { MessageDto } from '@chat-mvp/shared';

function message(id: string, body: string): MessageDto {
  return {
    id,
    clientId: id,
    conversationId: 'conversation-1',
    senderId: 'user-1',
    type: 'text',
    body,
    createdAt: '2026-12-24T00:00:00.000Z',
    status: 'sent',
  };
}

describe('history helpers', () => {
  it('loads older pages without duplicates and keeps newest-first order', () => {
    const latest = replaceWithLatestPage([message('3', 'three'), message('4', 'four')]);
    const merged = mergeOlderPage(latest, [message('1', 'one'), message('2', 'two'), message('3', 'three')]);
    expect(merged.map((item) => item.id)).toEqual(['4', '3', '2', '1']);
  });

  it('deduplicates inbound messages by id or clientId', () => {
    const existing = replaceWithLatestPage([message('1', 'one')]);
    const duplicate = appendInboundMessage(existing, message('1', 'one'));
    expect(duplicate).toHaveLength(1);
    const appended = appendInboundMessage(existing, message('2', 'two'));
    expect(appended.map((item) => item.id)).toEqual(['2', '1']);
  });

  it('maps receipt states for display', () => {
    expect(receiptLabel('sent')).toBe('Sent');
    expect(receiptLabel('delivered')).toBe('Delivered');
    expect(receiptLabel('read')).toBe('Read');
    expect(receiptLabel('sent', true)).toBe('Sending');
  });

  it('maps receipt ticks and ignores status regressions', () => {
    expect(receiptTicks('sent')).toBe('✓');
    expect(receiptTicks('delivered')).toBe('✓✓');
    expect(receiptTicks('read')).toBe('✓✓');
    const delivered = applyMessageStatus([message('1', 'one')], '1', 'delivered');
    expect(delivered[0]?.status).toBe('delivered');
    const ignored = applyMessageStatus(delivered, '1', 'sent');
    expect(ignored[0]?.status).toBe('delivered');
  });

  it('formats online and last-seen presence', () => {
    expect(formatPresence({ userId: 'u1', status: 'online', lastSeenAt: null })).toBe('Online');
    expect(formatPresence({ userId: 'u1', status: 'offline', lastSeenAt: null })).toBe('Offline');
  });

  it('merges catch-up messages by id and clientId without duplicates', () => {
    const optimistic = {
      ...message('client-1', 'hello'),
      id: 'client-1',
      clientId: 'client-1',
      pending: true,
    };
    const merged = mergeCatchUpMessages(
      [optimistic, message('2', 'two')],
      [
        { ...message('server-1', 'hello'), clientId: 'client-1', createdAt: '2026-12-24T00:00:01.000Z' },
        { ...message('3', 'three'), createdAt: '2026-12-24T00:00:02.000Z' },
        { ...message('2', 'two'), createdAt: '2026-12-24T00:00:00.000Z' },
      ],
    );
    expect(merged.map((item) => item.id)).toEqual(['3', 'server-1', '2']);
    expect(merged.find((item) => item.clientId === 'client-1')?.pending).toBe(false);
  });

  it('creates a UUID client id when crypto.randomUUID is missing', () => {
    const originalCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
    try {
      expect(createClientId()).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    } finally {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: originalCrypto });
    }
  });
});
