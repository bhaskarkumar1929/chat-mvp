import type {
  CallAcceptedPayload,
  CallEndedPayload,
  CallIcePayload,
  CallIncomingPayload,
  CallRingingPayload,
  CallSdpPayload,
  CallTranslatedPayload,
  CallTranslationStatusPayload,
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
  "call:incoming": (payload: CallIncomingPayload) => void;
  "call:ringing": (payload: CallRingingPayload) => void;
  "call:accepted": (payload: CallAcceptedPayload) => void;
  "call:ended": (payload: CallEndedPayload) => void;
  "call:offer": (payload: CallSdpPayload) => void;
  "call:answer": (payload: CallSdpPayload) => void;
  "call:ice": (payload: CallIcePayload) => void;
  "call:translated": (payload: CallTranslatedPayload) => void;
  "call:translation-status": (payload: CallTranslationStatusPayload) => void;
  error: (payload: SocketErrorPayload) => void;
};
