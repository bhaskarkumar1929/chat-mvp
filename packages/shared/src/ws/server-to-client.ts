import type {
  ConversationReadBroadcastPayload,
  MessageAckPayload,
  MessageNewPayload,
  MessageStatusPayload,
  MessageUpdatedPayload,
  PresenceDto,
  SocketErrorPayload,
  TypingUpdatePayload,
} from "./payloads";

export type ServerToClientEvents = {
  "message:ack": (payload: MessageAckPayload) => void;
  "message:new": (payload: MessageNewPayload) => void;
  "message:status": (payload: MessageStatusPayload) => void;
  "conversation:read": (payload: ConversationReadBroadcastPayload) => void;
  "typing:update": (payload: TypingUpdatePayload) => void;
  "presence:update": (payload: PresenceDto) => void;
  "message:updated": (payload: MessageUpdatedPayload) => void;
  error: (payload: SocketErrorPayload) => void;
};
