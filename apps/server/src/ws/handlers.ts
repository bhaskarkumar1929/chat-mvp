import {
  ApiErrorCode,
  messageSendPayloadSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from "@chat-mvp/shared";
import type { Socket } from "socket.io";
import { HttpError } from "../http/errors";
import { sendMessage } from "../services/message.service";
import { broadcastMessageNew } from "./broadcast";

type ChatSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

export function registerMessageHandlers(socket: ChatSocket): void {
  socket.on("message:send", (payload) => {
    void handleMessageSend(socket, payload);
  });
}

async function handleMessageSend(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = messageSendPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", {
      code: ApiErrorCode.VALIDATION_ERROR,
      message: "Invalid message:send payload",
      clientId:
        payload && typeof payload === "object" && "clientId" in payload && typeof payload.clientId === "string"
          ? payload.clientId
          : undefined,
    });
    return;
  }

  try {
    const result = await sendMessage({
      conversationId: parsed.data.conversationId,
      senderId: socket.data.userId as string,
      clientId: parsed.data.clientId,
      body: parsed.data.body,
    });

    socket.emit("message:ack", {
      clientId: parsed.data.clientId,
      message: result.message,
    });
    broadcastMessageNew(result.message);
  } catch (error) {
    const code = error instanceof HttpError ? error.code : ApiErrorCode.INTERNAL_ERROR;
    const message = error instanceof HttpError ? error.message : "Unable to send message";
    socket.emit("error", {
      code,
      message,
      clientId: parsed.data.clientId,
    });
  }
}
