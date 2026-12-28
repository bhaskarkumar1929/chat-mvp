import type {
  CallAcceptedPayload,
  CallEndedPayload,
  CallIcePayload,
  CallIncomingPayload,
  CallTranslatedPayload,
  CallTranslationStatusPayload,
  CallRingingPayload,
  CallSdpPayload,
  ConversationReadBroadcastPayload,
  MessageAckPayload,
  MessageNewPayload,
  MessageStatusPayload,
  MessageUpdatedPayload,
  PresenceDto,
  TypingUpdatePayload,
} from '@chat-mvp/shared';

import { connectChatSocket, emitDelivered } from '@/socket/client';

type AckListener = (payload: MessageAckPayload) => void;
type NewListener = (payload: MessageNewPayload) => void;
type StatusListener = (payload: MessageStatusPayload) => void;
type ReadListener = (payload: ConversationReadBroadcastPayload) => void;
type TypingListener = (payload: TypingUpdatePayload) => void;
type PresenceListener = (payload: PresenceDto) => void;
type UpdatedListener = (payload: MessageUpdatedPayload) => void;

export function subscribeMessageAck(listener: AckListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('message:ack', listener);
  return () => {
    socket.off('message:ack', listener);
  };
}

export function subscribeMessageNew(listener: NewListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('message:new', listener);
  return () => {
    socket.off('message:new', listener);
  };
}

export function subscribeMessageStatus(listener: StatusListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('message:status', listener);
  return () => {
    socket.off('message:status', listener);
  };
}

export function subscribeConversationRead(listener: ReadListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('conversation:read', listener);
  return () => {
    socket.off('conversation:read', listener);
  };
}

export function subscribeTyping(listener: TypingListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('typing:update', listener);
  return () => {
    socket.off('typing:update', listener);
  };
}

export function subscribePresence(listener: PresenceListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('presence:update', listener);
  return () => {
    socket.off('presence:update', listener);
  };
}

export function subscribeMessageUpdated(listener: UpdatedListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('message:updated', listener);
  return () => {
    socket.off('message:updated', listener);
  };
}

function subscribeEvent<T>(event: string, listener: (payload: T) => void): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on(event as never, listener as never);
  return () => {
    socket.off(event as never, listener as never);
  };
}

export function subscribeCallIncoming(listener: (payload: CallIncomingPayload) => void): () => void {
  return subscribeEvent('call:incoming', listener);
}

export function subscribeCallRinging(listener: (payload: CallRingingPayload) => void): () => void {
  return subscribeEvent('call:ringing', listener);
}

export function subscribeCallAccepted(listener: (payload: CallAcceptedPayload) => void): () => void {
  return subscribeEvent('call:accepted', listener);
}

export function subscribeCallEnded(listener: (payload: CallEndedPayload) => void): () => void {
  return subscribeEvent('call:ended', listener);
}

export function subscribeCallOffer(listener: (payload: CallSdpPayload) => void): () => void {
  return subscribeEvent('call:offer', listener);
}

export function subscribeCallAnswer(listener: (payload: CallSdpPayload) => void): () => void {
  return subscribeEvent('call:answer', listener);
}

export function subscribeCallIce(listener: (payload: CallIcePayload) => void): () => void {
  return subscribeEvent('call:ice', listener);
}

export function subscribeCallTranslated(listener: (payload: CallTranslatedPayload) => void): () => void {
  return subscribeEvent('call:translated', listener);
}

export function subscribeCallTranslationStatus(
  listener: (payload: CallTranslationStatusPayload) => void,
): () => void {
  return subscribeEvent('call:translation-status', listener);
}

export function startInboundDeliveryAcks(userId: string): () => void {
  return subscribeMessageNew((payload) => {
    if (payload.message.senderId === userId) {
      return;
    }
    emitDelivered({
      conversationId: payload.message.conversationId,
      messageIds: [payload.message.id],
    });
  });
}
