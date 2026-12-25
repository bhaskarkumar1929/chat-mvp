import {
  ApiErrorCode,
  conversationReadPayloadSchema,
  messageDeliveredPayloadSchema,
  messageEditPayloadSchema,
  messageSendPayloadSchema,
  typingPayloadSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from "@chat-mvp/shared";
import { userRoom } from "@chat-mvp/shared";
import type { Socket } from "socket.io";
import { HttpError } from "../http/errors";
import { editMessage, sendMessage } from "../services/message.service";
import { markOnline, refreshPresence, startTyping, stopTyping } from "../services/presence.service";
import { markConversationRead, markDelivered, receiptSenderId } from "../services/receipt.service";
import { requireMembership } from "../services/conversation.service";
import { broadcastMessageNew, broadcastMessageUpdated, getSocketServer } from "./broadcast";

type ChatSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

export function registerSocketHandlers(socket: ChatSocket): void {
  socket.on("message:send", (payload) => {
    void handleMessageSend(socket, payload);
  });
  socket.on("message:delivered", (payload) => {
    void handleDelivered(socket, payload);
  });
  socket.on("conversation:read", (payload) => {
    void handleRead(socket, payload);
  });
  socket.on("typing:start", (payload) => {
    void handleTyping(socket, payload, true);
  });
  socket.on("typing:stop", (payload) => {
    void handleTyping(socket, payload, false);
  });
  socket.on("presence:heartbeat", () => {
    void refreshPresence(socket.data.userId as string);
  });
  socket.on("message:edit", (payload) => {
    void handleMessageEdit(socket, payload);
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
    await broadcastMessageNew(result.message.id);
  } catch (error) {
    emitHandlerError(socket, error, parsed.data.clientId);
  }
}

async function handleDelivered(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = messageDeliveredPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid message:delivered payload" });
    return;
  }

  try {
    const updates = await markDelivered({
      userId: socket.data.userId as string,
      conversationId: parsed.data.conversationId,
      messageIds: parsed.data.messageIds,
    });
    const io = getSocketServer();
    for (const update of updates) {
      const senderId = await receiptSenderId(update.messageId);
      if (senderId) {
        io?.to(userRoom(senderId)).emit("message:status", update);
      }
    }
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleRead(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = conversationReadPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid conversation:read payload" });
    return;
  }

  try {
    const result = await markConversationRead({
      userId: socket.data.userId as string,
      conversationId: parsed.data.conversationId,
      lastReadMessageId: parsed.data.lastReadMessageId,
    });
    const io = getSocketServer();
    for (const update of result.statuses) {
      const senderId = await receiptSenderId(update.messageId);
      if (senderId) {
        io?.to(userRoom(senderId)).emit("message:status", update);
      }
    }
    if (result.peerUserId) {
      io?.to(userRoom(result.peerUserId)).emit("conversation:read", result.broadcast);
    }
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleMessageEdit(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = messageEditPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid message:edit payload" });
    return;
  }

  try {
    const result = await editMessage({
      conversationId: parsed.data.conversationId,
      messageId: parsed.data.messageId,
      senderId: socket.data.userId as string,
      body: parsed.data.body,
    });
    await broadcastMessageUpdated(result.message.id);
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleTyping(socket: ChatSocket, payload: unknown, isTyping: boolean): Promise<void> {
  const parsed = typingPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid typing payload" });
    return;
  }

  try {
    await requireMembership(parsed.data.conversationId, socket.data.userId as string);
    const params = {
      conversationId: parsed.data.conversationId,
      userId: socket.data.userId as string,
      socketId: socket.id,
    };
    if (isTyping) {
      await startTyping(params);
    } else {
      await stopTyping(params);
    }
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

function emitHandlerError(socket: ChatSocket, error: unknown, clientId?: string): void {
  const code = error instanceof HttpError ? error.code : ApiErrorCode.INTERNAL_ERROR;
  const message = error instanceof HttpError ? error.message : "Unable to process socket event";
  socket.emit("error", { code, message, clientId });
}

export async function onSocketConnected(socket: ChatSocket): Promise<void> {
  await markOnline(socket.data.userId as string);
}
