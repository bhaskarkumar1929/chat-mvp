import type { MessageAckPayload, MessageNewPayload, SocketErrorPayload } from "./payloads";

export type ServerToClientEvents = {
  "message:ack": (payload: MessageAckPayload) => void;
  "message:new": (payload: MessageNewPayload) => void;
  error: (payload: SocketErrorPayload) => void;
};
