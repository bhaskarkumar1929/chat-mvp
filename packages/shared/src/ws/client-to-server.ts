import type {
  CallIcePayload,
  CallIdPayload,
  CallInvitePayload,
  CallLanguagePayload,
  CallSdpPayload,
  CallSpeechAudioPayload,
  CallSpeechPayload,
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
  "call:invite": (payload: CallInvitePayload) => void;
  "call:accept": (payload: CallIdPayload) => void;
  "call:reject": (payload: CallIdPayload) => void;
  "call:hangup": (payload: CallIdPayload) => void;
  "call:offer": (payload: CallSdpPayload) => void;
  "call:answer": (payload: CallSdpPayload) => void;
  "call:ice": (payload: CallIcePayload) => void;
  "call:speech": (payload: CallSpeechPayload) => void;
  "call:speech-audio": (payload: CallSpeechAudioPayload) => void;
  "call:language": (payload: CallLanguagePayload) => void;
};
