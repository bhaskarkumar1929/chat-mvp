import type { CallTranslatedPayload, CallTranslationStatusPayload } from "@chat-mvp/shared";
import { DEFAULT_LANGUAGE, isSupportedLanguage, userRoom } from "@chat-mvp/shared";
import { prisma } from "../db";
import { HttpError } from "../http/errors";
import { redis } from "../redis";
import { ApiErrorCode } from "@chat-mvp/shared";
import { getSocketServer } from "../ws/broadcast";
import { detectSourceLanguage } from "./language-detect";
import { getSpeechService } from "./speech.service";
import { translateText } from "./translation.service";

const CALL_LANGUAGE_TTL_SECONDS = 4 * 60 * 60;

type CallRecord = {
  callId: string;
  callerId: string;
  calleeId: string;
  status: "ringing" | "active";
};

function callKey(callId: string): string {
  return `call:${callId}`;
}

function callLanguageKey(callId: string, userId: string): string {
  return `call:lang:${callId}:${userId}`;
}

async function readCall(callId: string): Promise<CallRecord | null> {
  const raw = await redis.get(callKey(callId));
  if (!raw) {
    return null;
  }
  return JSON.parse(raw) as CallRecord;
}

function otherParty(record: CallRecord, userId: string): string {
  if (record.callerId === userId) {
    return record.calleeId;
  }
  if (record.calleeId === userId) {
    return record.callerId;
  }
  throw new HttpError(403, ApiErrorCode.FORBIDDEN, "You are not a participant in this call");
}

async function requireActiveCall(callId: string, userId: string): Promise<CallRecord> {
  const record = await readCall(callId);
  if (!record) {
    throw new HttpError(404, ApiErrorCode.NOT_FOUND, "Call not found");
  }
  otherParty(record, userId);
  if (record.status !== "active") {
    throw new HttpError(409, ApiErrorCode.CONFLICT, "Call is not active");
  }
  return record;
}

async function storedLanguage(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { activeLanguage: true },
  });
  const language = user?.activeLanguage ?? DEFAULT_LANGUAGE;
  return isSupportedLanguage(language) ? language : DEFAULT_LANGUAGE;
}

export async function languageForCallUser(callId: string, userId: string): Promise<string> {
  const override = await redis.get(callLanguageKey(callId, userId));
  if (override && isSupportedLanguage(override)) {
    return override;
  }
  return storedLanguage(userId);
}

export async function setCallLanguage(userId: string, callId: string, language: string): Promise<string> {
  const normalized = language.trim().toLowerCase();
  if (!isSupportedLanguage(normalized)) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Unsupported language");
  }
  await requireActiveCall(callId, userId);
  await redis.set(callLanguageKey(callId, userId), normalized, { EX: CALL_LANGUAGE_TTL_SECONDS });
  await prisma.user.update({
    where: { id: userId },
    data: {
      activeLanguage: normalized,
      preferredLanguages: [normalized],
    },
  });
  await notifyCallLanguages(callId);
  return normalized;
}

export async function notifyCallLanguages(callId: string): Promise<void> {
  const record = await readCall(callId);
  if (!record || record.status !== "active") {
    return;
  }

  for (const listenerId of [record.callerId, record.calleeId]) {
    const speakerId = listenerId === record.callerId ? record.calleeId : record.callerId;
    const listenerLanguage = await languageForCallUser(callId, listenerId);
    const speakerLanguage = await languageForCallUser(callId, speakerId);
    const sameLanguage = listenerLanguage === speakerLanguage;
    emitStatus(listenerId, {
      callId,
      state: "ready",
      message: sameLanguage
        ? "You both selected the same language. Playing original audio."
        : "Live translation is on.",
      listenerLanguage,
      speakerLanguage,
    });
  }
}

export async function clearCallLanguages(callId: string, callerId: string, calleeId: string): Promise<void> {
  await redis.del([callLanguageKey(callId, callerId), callLanguageKey(callId, calleeId)]);
}

function emitToUser(
  userId: string,
  event: "call:translated",
  payload: CallTranslatedPayload,
): void;
function emitToUser(
  userId: string,
  event: "call:translation-status",
  payload: CallTranslationStatusPayload,
): void;
function emitToUser(
  userId: string,
  event: "call:translated" | "call:translation-status",
  payload: CallTranslatedPayload | CallTranslationStatusPayload,
): void {
  const io = getSocketServer();
  if (event === "call:translated") {
    io?.to(userRoom(userId)).emit("call:translated", payload as CallTranslatedPayload);
    return;
  }
  io?.to(userRoom(userId)).emit("call:translation-status", payload as CallTranslationStatusPayload);
}

export function routeCallSpeech(speakerLanguage: string, listenerLanguage: string): {
  sourceLanguage: string;
  targetLanguage: string;
  needsTranslation: boolean;
} {
  const sourceLanguage = isSupportedLanguage(speakerLanguage) ? speakerLanguage : DEFAULT_LANGUAGE;
  const targetLanguage = isSupportedLanguage(listenerLanguage) ? listenerLanguage : DEFAULT_LANGUAGE;
  return {
    sourceLanguage,
    targetLanguage,
    needsTranslation: sourceLanguage !== targetLanguage,
  };
}

export async function translateCallSpeech(params: {
  userId: string;
  callId: string;
  utteranceId: string;
  text: string;
  sourceLanguage?: string;
  preferSourceLanguage?: boolean;
}): Promise<CallTranslatedPayload> {
  const record = await requireActiveCall(params.callId, params.userId);
  const listenerId = otherParty(record, params.userId);
  const speakerLanguage = await languageForCallUser(params.callId, params.userId);
  const listenerLanguage = await languageForCallUser(params.callId, listenerId);
  const hint = params.sourceLanguage && isSupportedLanguage(params.sourceLanguage)
    ? params.sourceLanguage
    : speakerLanguage;
  const detected = params.preferSourceLanguage ? hint : detectSourceLanguage(params.text, hint);
  const route = routeCallSpeech(detected, listenerLanguage);

  const base = {
    callId: params.callId,
    utteranceId: params.utteranceId,
    fromUserId: params.userId,
    sourceLanguage: route.sourceLanguage,
    targetLanguage: route.targetLanguage,
    originalText: params.text,
  };

  if (!route.needsTranslation) {
    const payload: CallTranslatedPayload = {
      ...base,
      translatedText: params.text,
      audioBase64: null,
      audioMimeType: null,
      fallback: true,
      reason: "same-language",
    };
    emitToUser(listenerId, "call:translated", payload);
    console.log(
      `call translation speaker=${params.userId} ${route.sourceLanguage}->${route.targetLanguage} fallback same-language`,
    );
    return payload;
  }

  emitStatus(listenerId, {
    callId: params.callId,
    state: "translating",
    message: "Translating speech…",
    listenerLanguage: route.targetLanguage,
    speakerLanguage: route.sourceLanguage,
  });

  try {
    const translatedText = await translateText({
      text: params.text,
      sourceLanguage: route.sourceLanguage,
      targetLanguage: route.targetLanguage,
    });
    if (!translatedText) {
      throw new Error("Translation unavailable");
    }

    let audioBase64: string | null = null;
    let audioMimeType: string | null = null;
    try {
      const speech = await getSpeechService().synthesize(translatedText, route.targetLanguage);
      audioBase64 = speech?.audioBase64 ?? null;
      audioMimeType = speech?.mimeType ?? null;
    } catch (error) {
      console.error("call speech synthesis failed", error instanceof Error ? error.message : error);
      audioBase64 = null;
      audioMimeType = null;
    }

    const payload: CallTranslatedPayload = {
      ...base,
      translatedText,
      audioBase64,
      audioMimeType,
      fallback: false,
      reason: audioBase64 ? null : "browser-speech",
    };
    emitToUser(listenerId, "call:translated", payload);
    console.log(
      `call translation speaker=${params.userId} ${route.sourceLanguage}->${route.targetLanguage} audio=${audioBase64 ? "yes" : "no"}`,
    );
    emitStatus(listenerId, {
      callId: params.callId,
      state: "ready",
      message: `Hearing translated speech in ${route.targetLanguage}`,
      listenerLanguage: route.targetLanguage,
      speakerLanguage: route.sourceLanguage,
    });
    return payload;
  } catch (error) {
    console.error(
      `call speech translation failed speaker=${params.userId}`,
      error instanceof Error ? error.message : error,
    );
    const payload: CallTranslatedPayload = {
      ...base,
      translatedText: null,
      audioBase64: null,
      audioMimeType: null,
      fallback: true,
      reason: "translation-failed",
    };
    emitToUser(listenerId, "call:translated", payload);
    emitStatus(listenerId, {
      callId: params.callId,
      state: "fallback",
      message: "Translation unavailable. Playing original audio.",
      listenerLanguage: route.targetLanguage,
      speakerLanguage: route.sourceLanguage,
    });
    return payload;
  }
}

function emitStatus(userId: string, payload: CallTranslationStatusPayload): void {
  emitToUser(userId, "call:translation-status", payload);
}
