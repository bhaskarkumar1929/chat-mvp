export const ClientToServerEvent = {
  MESSAGE_SEND: "message:send",
  MESSAGE_DELIVERED: "message:delivered",
  CONVERSATION_READ: "conversation:read",
  TYPING_START: "typing:start",
  TYPING_STOP: "typing:stop",
  PRESENCE_HEARTBEAT: "presence:heartbeat",
  MESSAGE_EDIT: "message:edit",
} as const;

export const ServerToClientEvent = {
  MESSAGE_ACK: "message:ack",
  MESSAGE_NEW: "message:new",
  MESSAGE_STATUS: "message:status",
  CONVERSATION_READ: "conversation:read",
  TYPING_UPDATE: "typing:update",
  PRESENCE_UPDATE: "presence:update",
  MESSAGE_UPDATED: "message:updated",
  ERROR: "error",
} as const;

export type ClientToServerEventName = (typeof ClientToServerEvent)[keyof typeof ClientToServerEvent];
export type ServerToClientEventName = (typeof ServerToClientEvent)[keyof typeof ServerToClientEvent];
