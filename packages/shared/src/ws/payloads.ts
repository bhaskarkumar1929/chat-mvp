import { z } from "zod";
import type { PresenceDto } from "../users";

export const messageStatusSchema = z.enum(["sent", "delivered", "read"]);

export const messageDtoSchema = z.object({
  id: z.string().uuid(),
  clientId: z.string().uuid(),
  conversationId: z.string().uuid(),
  senderId: z.string().uuid(),
  type: z.literal("text"),
  body: z.string(),
  originalText: z.string(),
  sourceLanguage: z.string(),
  translatedText: z.string().nullable(),
  displayLanguage: z.string(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  status: messageStatusSchema,
});

export const messageSendPayloadSchema = z.object({
  clientId: z.string().uuid(),
  conversationId: z.string().uuid(),
  body: z.string().min(1).max(4000),
});

export const messageAckPayloadSchema = z.object({
  clientId: z.string().uuid(),
  message: messageDtoSchema,
});

export const messageNewPayloadSchema = z.object({
  message: messageDtoSchema,
});

export const socketErrorPayloadSchema = z.object({
  code: z.string(),
  message: z.string(),
  clientId: z.string().uuid().optional(),
});

export const messageDeliveredPayloadSchema = z.object({
  conversationId: z.string().uuid(),
  messageIds: z.array(z.string().uuid()).min(1),
});

export const messageStatusPayloadSchema = z.object({
  conversationId: z.string().uuid(),
  messageId: z.string().uuid(),
  clientId: z.string().uuid().optional(),
  status: messageStatusSchema,
  at: z.string(),
});

export const messageEditPayloadSchema = z.object({
  conversationId: z.string().uuid(),
  messageId: z.string().uuid(),
  body: z.string().min(1).max(4000),
});

export const messageUpdatedPayloadSchema = z.object({
  message: messageDtoSchema,
});

export const conversationReadPayloadSchema = z.object({
  conversationId: z.string().uuid(),
  lastReadMessageId: z.string().uuid(),
});

export const conversationReadBroadcastPayloadSchema = z.object({
  conversationId: z.string().uuid(),
  readerId: z.string().uuid(),
  lastReadMessageId: z.string().uuid(),
  lastReadAt: z.string(),
});

export const typingPayloadSchema = z.object({
  conversationId: z.string().uuid(),
});

export const typingUpdatePayloadSchema = z.object({
  conversationId: z.string().uuid(),
  userId: z.string().uuid(),
  isTyping: z.boolean(),
});

export const presenceHeartbeatPayloadSchema = z.object({}).strict();

export const presenceDtoSchema = z.object({
  userId: z.string().uuid(),
  status: z.enum(["online", "offline"]),
  lastSeenAt: z.string().nullable(),
});

export const socketHandshakeAuthSchema = z.object({
  token: z.string().min(1),
});

export const callInvitePayloadSchema = z.object({
  callId: z.string().uuid(),
  conversationId: z.string().uuid(),
});

export const callIdPayloadSchema = z.object({
  callId: z.string().uuid(),
});

export const callSdpSchema = z.object({
  type: z.enum(["offer", "answer", "pranswer", "rollback"]),
  sdp: z.string().min(1),
});

export const callSdpPayloadSchema = z.object({
  callId: z.string().uuid(),
  sdp: callSdpSchema,
});

export const callIceCandidateSchema = z.object({
  candidate: z.string(),
  sdpMid: z.string().nullable().optional(),
  sdpMLineIndex: z.number().int().nullable().optional(),
  usernameFragment: z.string().nullable().optional(),
});

export const callIcePayloadSchema = z.object({
  callId: z.string().uuid(),
  candidate: callIceCandidateSchema.nullable(),
});

export const callIncomingPayloadSchema = z.object({
  callId: z.string().uuid(),
  conversationId: z.string().uuid(),
  fromUserId: z.string().uuid(),
  fromDisplayName: z.string(),
});

export const callRingingPayloadSchema = z.object({
  callId: z.string().uuid(),
  conversationId: z.string().uuid(),
  peerUserId: z.string().uuid(),
});

export const callAcceptedPayloadSchema = z.object({
  callId: z.string().uuid(),
  conversationId: z.string().uuid(),
});

export const callEndedReasonSchema = z.enum([
  "hangup",
  "reject",
  "busy",
  "timeout",
  "unavailable",
  "disconnect",
  "cancel",
]);

export const callEndedPayloadSchema = z.object({
  callId: z.string().uuid(),
  reason: callEndedReasonSchema,
});

export const iceServerSchema = z.object({
  urls: z.union([z.string(), z.array(z.string())]),
  username: z.string().optional(),
  credential: z.string().optional(),
});

export const iceServersResponseSchema = z.object({
  iceServers: z.array(iceServerSchema),
});

export const callSpeechPayloadSchema = z.object({
  callId: z.string().uuid(),
  utteranceId: z.string().uuid(),
  text: z.string().trim().min(1).max(500),
  sourceLanguage: z.string().min(2).max(8).optional(),
});

export const callSpeechAudioPayloadSchema = z.object({
  callId: z.string().uuid(),
  utteranceId: z.string().uuid(),
  audioBase64: z.string().min(1).max(900_000),
  mimeType: z.literal("audio/wav"),
  sourceLanguage: z.string().min(2).max(8).optional(),
});

export const callLanguagePayloadSchema = z.object({
  callId: z.string().uuid(),
  language: z.string().min(2).max(8),
});

export const callTranslatedPayloadSchema = z.object({
  callId: z.string().uuid(),
  utteranceId: z.string().uuid(),
  fromUserId: z.string().uuid(),
  sourceLanguage: z.string(),
  targetLanguage: z.string(),
  originalText: z.string(),
  translatedText: z.string().nullable(),
  audioBase64: z.string().nullable(),
  audioMimeType: z.string().nullable(),
  fallback: z.boolean(),
  reason: z.string().nullable(),
});

export const callTranslationStatusPayloadSchema = z.object({
  callId: z.string().uuid(),
  state: z.enum(["ready", "translating", "fallback", "unavailable"]),
  message: z.string(),
  listenerLanguage: z.string(),
  speakerLanguage: z.string(),
});

export type MessageSendPayload = z.infer<typeof messageSendPayloadSchema>;
export type MessageAckPayload = z.infer<typeof messageAckPayloadSchema>;
export type MessageNewPayload = z.infer<typeof messageNewPayloadSchema>;
export type SocketErrorPayload = z.infer<typeof socketErrorPayloadSchema>;
export type SocketHandshakeAuth = z.infer<typeof socketHandshakeAuthSchema>;
export type MessageDeliveredPayload = z.infer<typeof messageDeliveredPayloadSchema>;
export type MessageStatusPayload = z.infer<typeof messageStatusPayloadSchema>;
export type ConversationReadPayload = z.infer<typeof conversationReadPayloadSchema>;
export type ConversationReadBroadcastPayload = z.infer<typeof conversationReadBroadcastPayloadSchema>;
export type TypingPayload = z.infer<typeof typingPayloadSchema>;
export type TypingUpdatePayload = z.infer<typeof typingUpdatePayloadSchema>;
export type PresenceHeartbeatPayload = z.infer<typeof presenceHeartbeatPayloadSchema>;
export type MessageEditPayload = z.infer<typeof messageEditPayloadSchema>;
export type MessageUpdatedPayload = z.infer<typeof messageUpdatedPayloadSchema>;
export type CallInvitePayload = z.infer<typeof callInvitePayloadSchema>;
export type CallIdPayload = z.infer<typeof callIdPayloadSchema>;
export type CallSdp = z.infer<typeof callSdpSchema>;
export type CallSdpPayload = z.infer<typeof callSdpPayloadSchema>;
export type CallIceCandidate = z.infer<typeof callIceCandidateSchema>;
export type CallIcePayload = z.infer<typeof callIcePayloadSchema>;
export type CallIncomingPayload = z.infer<typeof callIncomingPayloadSchema>;
export type CallRingingPayload = z.infer<typeof callRingingPayloadSchema>;
export type CallAcceptedPayload = z.infer<typeof callAcceptedPayloadSchema>;
export type CallEndedReason = z.infer<typeof callEndedReasonSchema>;
export type CallEndedPayload = z.infer<typeof callEndedPayloadSchema>;
export type IceServer = z.infer<typeof iceServerSchema>;
export type IceServersResponse = z.infer<typeof iceServersResponseSchema>;
export type CallSpeechPayload = z.infer<typeof callSpeechPayloadSchema>;
export type CallSpeechAudioPayload = z.infer<typeof callSpeechAudioPayloadSchema>;
export type CallLanguagePayload = z.infer<typeof callLanguagePayloadSchema>;
export type CallTranslatedPayload = z.infer<typeof callTranslatedPayloadSchema>;
export type CallTranslationStatusPayload = z.infer<typeof callTranslationStatusPayloadSchema>;
export type { PresenceDto };

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function conversationRoom(conversationId: string): string {
  return `conversation:${conversationId}`;
}
