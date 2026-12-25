import type { MessageDto } from '@chat-mvp/shared';

import { listMessages, sendMessage } from '@/api/messages';
import { syncSince } from '@/api/sync';
import { connectChatSocket, emitConversationRead, emitDelivered, sendSocketMessage } from '@/socket/client';
import { getOpenConversationId, publishCatchUp } from '@/state/messages';
import {
  dequeuePendingSend,
  getLastSyncAt,
  getPendingSends,
  setLastSyncAt,
  type PendingSend,
} from '@/sync/storage';

let inFlight: Promise<void> | null = null;

function groupInbound(messages: MessageDto[], userId: string): Map<string, MessageDto[]> {
  const grouped = new Map<string, MessageDto[]>();
  for (const message of messages) {
    if (message.senderId === userId) {
      continue;
    }
    const current = grouped.get(message.conversationId) ?? [];
    current.push(message);
    grouped.set(message.conversationId, current);
  }
  return grouped;
}

async function retryPendingSend(item: PendingSend): Promise<MessageDto | null> {
  try {
    const ack = await sendSocketMessage({
      conversationId: item.conversationId,
      clientId: item.clientId,
      body: item.body,
    });
    await dequeuePendingSend(item.clientId);
    return ack.message;
  } catch {
    try {
      const result = await sendMessage(item.conversationId, item.clientId, item.body);
      await dequeuePendingSend(item.clientId);
      return result.message;
    } catch {
      return null;
    }
  }
}

export async function runCatchUp(userId: string): Promise<void> {
  if (inFlight) {
    return inFlight;
  }

  inFlight = (async () => {
    const since = await getLastSyncAt();
    const sync = await syncSince(since);
    const retried: MessageDto[] = [];

    for (const pending of await getPendingSends()) {
      const message = await retryPendingSend(pending);
      if (message) {
        retried.push(message);
      }
    }

    const openConversationId = getOpenConversationId();
    const latestOpenThread = openConversationId ? (await listMessages(openConversationId, { limit: 30 })).items : [];
    const messages = [...sync.messages, ...retried, ...latestOpenThread];
    publishCatchUp({ conversations: sync.conversations, messages });

    for (const [conversationId, inbound] of groupInbound(messages, userId)) {
      emitDelivered({ conversationId, messageIds: inbound.map((message) => message.id) });
    }

    if (openConversationId) {
      const threadMessages = messages.filter((message) => message.conversationId === openConversationId);
      const newest = [...threadMessages].sort((left, right) => {
        const time = right.createdAt.localeCompare(left.createdAt);
        return time !== 0 ? time : right.id.localeCompare(left.id);
      })[0];
      if (newest) {
        emitConversationRead({ conversationId: openConversationId, lastReadMessageId: newest.id });
      }
    }

    await setLastSyncAt(sync.serverTime);
  })().finally(() => {
    inFlight = null;
  });

  return inFlight;
}

export function startCatchUpOnConnect(userId: string): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }

  const onConnect = () => {
    void runCatchUp(userId);
  };

  socket.on('connect', onConnect);
  if (socket.connected) {
    void runCatchUp(userId);
  }

  return () => {
    socket.off('connect', onConnect);
  };
}
