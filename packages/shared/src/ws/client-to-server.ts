import type {
  ConversationReadPayload,
  MessageDeliveredPayload,
  MessageEditPayload,
  MessageSendPayload,
  PresenceHeartbeatPayload,
  TypingPayload,
} from "./payloads";

export type ClientToServerEvents = {
  "message:send": (payload: MessageSendPayload) => void;
  "message:delivered": (payload: MessageDeliveredPayload) => void;
  "conversation:read": (payload: ConversationReadPayload) => void;
  "typing:start": (payload: TypingPayload) => void;
  "typing:stop": (payload: TypingPayload) => void;
  "presence:heartbeat": (payload?: PresenceHeartbeatPayload) => void;
  "message:edit": (payload: MessageEditPayload) => void;
};
