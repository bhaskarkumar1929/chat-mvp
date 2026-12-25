import type { ConversationDto, MessageDto } from '@chat-mvp/shared';

type CatchUpListener = (payload: { conversations: ConversationDto[]; messages: MessageDto[] }) => void;

const listeners = new Set<CatchUpListener>();
let openConversationId: string | null = null;

export function setOpenConversationId(conversationId: string | null) {
  openConversationId = conversationId;
}

export function getOpenConversationId(): string | null {
  return openConversationId;
}

export function subscribeCatchUp(listener: CatchUpListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishCatchUp(payload: { conversations: ConversationDto[]; messages: MessageDto[] }) {
  for (const listener of listeners) {
    listener(payload);
  }
}
