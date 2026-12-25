import type { MessageSendPayload } from "./payloads";

export type ClientToServerEvents = {
  "message:send": (payload: MessageSendPayload) => void;
};
