import {
  ApiErrorCode,
  callIcePayloadSchema,
  callIdPayloadSchema,
  callInvitePayloadSchema,
  callLanguagePayloadSchema,
  callSdpPayloadSchema,
  callSpeechAudioPayloadSchema,
  callSpeechPayloadSchema,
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
import {
  acceptCall,
  callIsActive,
  hangupCall,
  inviteCall,
  rejectCall,
  relayAnswer,
  relayIce,
  relayOffer,
} from "../services/call.service";
import { languageForCallUser, setCallLanguage, translateCallSpeech } from "../services/call-translation.service";
import { getTranscriptionService } from "../services/transcription.service";
import { broadcastMessageNew, broadcastMessageUpdated, getSocketServer } from "./broadcast";

type ChatSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

let transcriptionChain: Promise<void> = Promise.resolve();

function enqueueCallTranscription<T>(task: () => Promise<T>): Promise<T> {
  const run = transcriptionChain.then(task, task);
  transcriptionChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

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
  socket.on("call:invite", (payload) => {
    void handleCallInvite(socket, payload);
  });
  socket.on("call:accept", (payload) => {
    void handleCallAccept(socket, payload);
  });
  socket.on("call:reject", (payload) => {
    void handleCallReject(socket, payload);
  });
  socket.on("call:hangup", (payload) => {
    void handleCallHangup(socket, payload);
  });
  socket.on("call:offer", (payload) => {
    void handleCallOffer(socket, payload);
  });
  socket.on("call:answer", (payload) => {
    void handleCallAnswer(socket, payload);
  });
  socket.on("call:ice", (payload) => {
    void handleCallIce(socket, payload);
  });
  socket.on("call:speech", (payload) => {
    void handleCallSpeech(socket, payload);
  });
  socket.on("call:speech-audio", (payload) => {
    void handleCallSpeechAudio(socket, payload);
  });
  socket.on("call:language", (payload) => {
    void handleCallLanguage(socket, payload);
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

async function handleCallInvite(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callInvitePayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:invite payload" });
    return;
  }
  try {
    await inviteCall(socket.data.userId as string, parsed.data);
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleCallAccept(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callIdPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:accept payload" });
    return;
  }
  try {
    await acceptCall(socket.data.userId as string, parsed.data.callId);
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleCallReject(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callIdPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:reject payload" });
    return;
  }
  try {
    await rejectCall(socket.data.userId as string, parsed.data.callId);
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleCallHangup(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callIdPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:hangup payload" });
    return;
  }
  try {
    await hangupCall(socket.data.userId as string, parsed.data.callId);
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleCallOffer(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callSdpPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:offer payload" });
    return;
  }
  try {
    await relayOffer(socket.data.userId as string, parsed.data);
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleCallAnswer(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callSdpPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:answer payload" });
    return;
  }
  try {
    await relayAnswer(socket.data.userId as string, parsed.data);
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleCallSpeech(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callSpeechPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:speech payload" });
    return;
  }
  try {
    await translateCallSpeech({
      userId: socket.data.userId as string,
      callId: parsed.data.callId,
      utteranceId: parsed.data.utteranceId,
      text: parsed.data.text,
      sourceLanguage: parsed.data.sourceLanguage,
    });
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleCallSpeechAudio(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callSpeechAudioPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:speech-audio payload" });
    return;
  }

  const userId = socket.data.userId as string;
  const callId = parsed.data.callId;
  try {
    const speakerLanguage = parsed.data.sourceLanguage ?? (await languageForCallUser(callId, userId));
    const audio = Buffer.from(parsed.data.audioBase64, "base64");
    console.log(`call speech audio speaker=${userId} call=${callId} bytes=${audio.length}`);
    if (!(await callIsActive(callId))) {
      console.log(`call speech audio speaker=${userId} call=${callId} skipped=inactive`);
      return;
    }
    const text = await enqueueCallTranscription(() => getTranscriptionService().transcribe(audio, speakerLanguage));
    if (!text) {
      console.log(`call speech audio speaker=${userId} call=${callId} transcript=empty`);
      return;
    }
    console.log(`call speech audio speaker=${userId} call=${callId} transcript=${text}`);
    if (!(await callIsActive(callId))) {
      console.log(`call speech audio speaker=${userId} call=${callId} skipped=ended`);
      return;
    }
    await translateCallSpeech({
      userId,
      callId,
      utteranceId: parsed.data.utteranceId,
      text,
      sourceLanguage: speakerLanguage,
      preferSourceLanguage: true,
    });
  } catch (error) {
    console.error(
      `call speech audio failed speaker=${userId} call=${callId}`,
      error instanceof Error ? error.message : error,
    );
    emitHandlerError(socket, error);
  }
}

async function handleCallLanguage(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callLanguagePayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:language payload" });
    return;
  }
  try {
    await setCallLanguage(socket.data.userId as string, parsed.data.callId, parsed.data.language);
  } catch (error) {
    emitHandlerError(socket, error);
  }
}

async function handleCallIce(socket: ChatSocket, payload: unknown): Promise<void> {
  const parsed = callIcePayloadSchema.safeParse(payload);
  if (!parsed.success) {
    socket.emit("error", { code: ApiErrorCode.VALIDATION_ERROR, message: "Invalid call:ice payload" });
    return;
  }
  try {
    await relayIce(socket.data.userId as string, parsed.data);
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
