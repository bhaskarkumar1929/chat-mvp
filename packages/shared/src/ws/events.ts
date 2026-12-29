export const ClientToServerEvent = {
  MESSAGE_SEND: "message:send",
  MESSAGE_DELIVERED: "message:delivered",
  CONVERSATION_READ: "conversation:read",
  TYPING_START: "typing:start",
  TYPING_STOP: "typing:stop",
  PRESENCE_HEARTBEAT: "presence:heartbeat",
  MESSAGE_EDIT: "message:edit",
  CALL_INVITE: "call:invite",
  CALL_ACCEPT: "call:accept",
  CALL_REJECT: "call:reject",
  CALL_HANGUP: "call:hangup",
  CALL_OFFER: "call:offer",
  CALL_ANSWER: "call:answer",
  CALL_ICE: "call:ice",
  CALL_SPEECH: "call:speech",
  CALL_SPEECH_AUDIO: "call:speech-audio",
  CALL_LANGUAGE: "call:language",
} as const;

export const ServerToClientEvent = {
  MESSAGE_ACK: "message:ack",
  MESSAGE_NEW: "message:new",
  MESSAGE_STATUS: "message:status",
  CONVERSATION_READ: "conversation:read",
  TYPING_UPDATE: "typing:update",
  PRESENCE_UPDATE: "presence:update",
  MESSAGE_UPDATED: "message:updated",
  CALL_INCOMING: "call:incoming",
  CALL_RINGING: "call:ringing",
  CALL_ACCEPTED: "call:accepted",
  CALL_ENDED: "call:ended",
  CALL_OFFER: "call:offer",
  CALL_ANSWER: "call:answer",
  CALL_ICE: "call:ice",
  CALL_TRANSLATED: "call:translated",
  CALL_TRANSLATION_STATUS: "call:translation-status",
  ERROR: "error",
} as const;

export type ClientToServerEventName = (typeof ClientToServerEvent)[keyof typeof ClientToServerEvent];
export type ServerToClientEventName = (typeof ServerToClientEvent)[keyof typeof ServerToClientEvent];
