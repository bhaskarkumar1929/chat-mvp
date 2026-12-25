export const ClientToServerEvent = {
  MESSAGE_SEND: "message:send",
} as const;

export const ServerToClientEvent = {
  MESSAGE_ACK: "message:ack",
  MESSAGE_NEW: "message:new",
  ERROR: "error",
} as const;

export type ClientToServerEventName = (typeof ClientToServerEvent)[keyof typeof ClientToServerEvent];
export type ServerToClientEventName = (typeof ServerToClientEvent)[keyof typeof ServerToClientEvent];
