import type { MessageAckPayload, MessageNewPayload } from '@chat-mvp/shared';

import { connectChatSocket } from '@/socket/client';

type AckListener = (payload: MessageAckPayload) => void;
type NewListener = (payload: MessageNewPayload) => void;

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
