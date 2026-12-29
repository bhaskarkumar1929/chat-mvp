import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { connectRedis, redis } from "../src/redis";
import { routeCallSpeech } from "../src/services/call-translation.service";
import {
  chunkSpeechText,
  createMockSpeechService,
  createTranslateSpeechService,
  resetSpeechService,
  setSpeechService,
  speechLanguageCode,
  translateTtsLanguage,
} from "../src/services/speech.service";
import { resetTranscriptionService, setTranscriptionService } from "../src/services/transcription.service";
import { resetTranslationService, setTranslationService, translateText } from "../src/services/translation.service";
import { decodeWavPcm, whisperAudioFromWav } from "../src/services/wav-audio";
import { connectTestSocket, startTestSocketServer, waitForEvent, waitForReady, type TestSocket } from "./ws-helpers";

const app = createApp();

async function resetDb() {
  await prisma.messageReceipt.deleteMany();
  await prisma.conversationMember.deleteMany();
  await prisma.conversation.updateMany({ data: { lastMessageId: null } });
  await prisma.message.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.user.deleteMany();
}

async function register(email: string, displayName: string) {
  const response = await request(app).post("/api/v1/auth/register").send({
    email,
    password: "Password123!",
    displayName,
  });
  expect(response.status).toBe(201);
  return response.body as {
    user: { id: string };
    accessToken: string;
  };
}

async function setLanguage(token: string, language: string) {
  const response = await request(app)
    .patch("/api/v1/users/me")
    .set("Authorization", `Bearer ${token}`)
    .send({ preferredLanguages: [language], activeLanguage: language });
  expect(response.status).toBe(200);
}

async function openConversation(aliceToken: string, bobId: string) {
  const created = await request(app)
    .post("/api/v1/conversations")
    .set("Authorization", `Bearer ${aliceToken}`)
    .send({ peerUserId: bobId });
  expect(created.status).toBe(201);
  return created.body.conversation.id as string;
}

function silentWavBase64(): string {
  const samples = 1600;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(16000, 24);
  buffer.writeUInt32LE(32000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples * 2, 40);
  return buffer.toString("base64");
}

describe("call audio decoding", () => {
  it("reads 16-bit call audio and resamples it for transcription", () => {
    const wav = Buffer.from(silentWavBase64(), "base64");
    const decoded = decodeWavPcm(wav);
    expect(decoded.sampleRate).toBe(16000);
    expect(decoded.samples.length).toBe(1600);
    expect(whisperAudioFromWav(wav).length).toBe(1600);
  });
});

describe("call speech routing", () => {
  it("routes Bob Spanish speech to Alice English and Alice English speech to Bob Spanish", () => {
    expect(routeCallSpeech("es", "en")).toEqual({
      sourceLanguage: "es",
      targetLanguage: "en",
      needsTranslation: true,
    });
    expect(routeCallSpeech("en", "es")).toEqual({
      sourceLanguage: "en",
      targetLanguage: "es",
      needsTranslation: true,
    });
  });

  it("routes Alice English speech to Bob Hindi and Bob Hindi speech to Alice English", () => {
    expect(routeCallSpeech("en", "hi")).toEqual({
      sourceLanguage: "en",
      targetLanguage: "hi",
      needsTranslation: true,
    });
    expect(routeCallSpeech("hi", "en")).toEqual({
      sourceLanguage: "hi",
      targetLanguage: "en",
      needsTranslation: true,
    });
  });

  it("keeps original audio when both participants selected the same language", () => {
    expect(routeCallSpeech("en", "en").needsTranslation).toBe(false);
  });

  it("falls back to English for an unsupported language code", () => {
    expect(routeCallSpeech("xx", "es")).toEqual({
      sourceLanguage: "en",
      targetLanguage: "es",
      needsTranslation: true,
    });
  });
});

describe("call translation and speech providers", () => {
  afterEach(() => {
    resetTranslationService();
    resetSpeechService();
    resetTranscriptionService();
  });

  it("translates subsequent speech after the listener language changes", async () => {
    setTranslationService({
      async translate(text, _source, target) {
        return `${target}:${text}`;
      },
    });

    await expect(translateText({ text: "hello", sourceLanguage: "en", targetLanguage: "es" })).resolves.toBe("es:hello");
    await expect(translateText({ text: "hello again", sourceLanguage: "en", targetLanguage: "fr" })).resolves.toBe(
      "fr:hello again",
    );
  });

  it("returns null when the translation provider fails so the call can fall back", async () => {
    setTranslationService({
      async translate() {
        throw new Error("provider down");
      },
    });

    await expect(translateText({ text: "hello", sourceLanguage: "en", targetLanguage: "es" })).resolves.toBeNull();
  });

  it("synthesizes translated speech with the mock provider", async () => {
    setSpeechService(createMockSpeechService());
    const speech = await createMockSpeechService().synthesize("Hola", "es");
    expect(speech?.mimeType).toBe("audio/wav");
    expect(speech?.audioBase64).toBeTruthy();
    expect(speechLanguageCode("es")).toBe("es-ES");
    expect(speechLanguageCode("hi")).toBe("hi-IN");
    expect(translateTtsLanguage("hi")).toBe("hi");
  });

  it("splits long translated speech into speakable chunks", () => {
    const chunks = chunkSpeechText(`${"hello ".repeat(40)}done`);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 180)).toBe(true);
  });

  it("returns Hindi audio from the default speech provider", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(Buffer.alloc(128, 1), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      })) as typeof fetch;
    try {
      const speech = await createTranslateSpeechService().synthesize("नमस्ते", "hi");
      expect(speech?.mimeType).toBe("audio/mpeg");
      expect(speech?.audioBase64).toBeTruthy();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("live call translation signaling", () => {
  let url = "";
  let closeServer: (() => Promise<void>) | undefined;
  const sockets: TestSocket[] = [];

  beforeAll(async () => {
    await prisma.$connect();
    await connectRedis();
    const started = await startTestSocketServer();
    url = started.url;
    closeServer = started.close;
  });

  beforeEach(async () => {
    await resetDb();
    resetTranslationService();
    resetSpeechService();
    resetTranscriptionService();
    setSpeechService(createMockSpeechService());
    setTranslationService({
      async translate(text, sourceLanguage, targetLanguage) {
        if (sourceLanguage === "es" && targetLanguage === "en") {
          return text === "Hola Alice" ? "Hello Alice" : `EN:${text}`;
        }
        if (sourceLanguage === "en" && targetLanguage === "es") {
          return text === "Hello Bob" ? "Hola Bob" : `ES:${text}`;
        }
        if (targetLanguage === "fr") {
          return `FR:${text}`;
        }
        if (sourceLanguage === "en" && targetLanguage === "hi") {
          return text === "Hello Bob" ? "नमस्ते बॉब" : `HI:${text}`;
        }
        if (sourceLanguage === "hi" && targetLanguage === "en") {
          return text === "नमस्ते Alice" || text === "namaste Alice" ? "Hello Alice" : `EN:${text}`;
        }
        if (sourceLanguage === "en" && targetLanguage === "hi" && text === "Hello Bob") {
          return "नमस्ते बॉब";
        }
        throw new Error("provider down");
      },
    });
    if (redis.isOpen) {
      const keys = [...(await redis.keys("call:*")), ...(await redis.keys("translate:*"))];
      if (keys.length > 0) {
        await redis.del(keys);
      }
    }
  });

  afterEach(() => {
    resetTranslationService();
    resetSpeechService();
    resetTranscriptionService();
  });

  afterAll(async () => {
    for (const socket of sockets) {
      socket.close();
    }
    await closeServer?.();
    await prisma.$disconnect();
    if (redis.isOpen) {
      await redis.quit();
    }
  });

  async function startActiveCall() {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    await setLanguage(alice.accessToken, "en");
    await setLanguage(bob.accessToken, "es");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);
    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const callId = randomUUID();
    const incoming = waitForEvent(bobSocket, "call:incoming");
    aliceSocket.emit("call:invite", { callId, conversationId });
    await incoming;
    const accepted = waitForEvent(aliceSocket, "call:accepted");
    bobSocket.emit("call:accept", { callId });
    await accepted;
    const aliceReady = waitForStatus(aliceSocket, "en", "es");
    const bobReady = waitForStatus(bobSocket, "es", "en");
    aliceSocket.emit("call:language", { callId, language: "en" });
    bobSocket.emit("call:language", { callId, language: "es" });
    await Promise.all([aliceReady, bobReady]);
    return { alice, bob, aliceSocket, bobSocket, callId };
  }

  function waitForStatus(socket: TestSocket, listenerLanguage: string, speakerLanguage: string) {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off("call:translation-status", onStatus);
        reject(new Error(`Timed out waiting for ${listenerLanguage}/${speakerLanguage} status`));
      }, 3000);
      function onStatus(payload: { listenerLanguage: string; speakerLanguage: string }) {
        if (payload.listenerLanguage === listenerLanguage && payload.speakerLanguage === speakerLanguage) {
          clearTimeout(timer);
          socket.off("call:translation-status", onStatus);
          resolve();
        }
      }
      socket.on("call:translation-status", onStatus);
    });
  }

  it("delivers Bob's Spanish speech to Alice in English and Alice's English speech to Bob in Spanish", async () => {
    const { aliceSocket, bobSocket, callId } = await startActiveCall();

    const aliceHeard = waitForEvent<{
      translatedText: string | null;
      targetLanguage: string;
      fallback: boolean;
      audioBase64: string | null;
    }>(aliceSocket, "call:translated");
    bobSocket.emit("call:speech", {
      callId,
      utteranceId: randomUUID(),
      text: "Hola Alice",
      sourceLanguage: "es",
    });
    const alicePayload = await aliceHeard;
    expect(alicePayload).toMatchObject({
      translatedText: "Hello Alice",
      targetLanguage: "en",
      fallback: false,
    });
    expect(alicePayload.audioBase64).toBeTruthy();

    const bobHeard = waitForEvent<{ translatedText: string | null; targetLanguage: string; fallback: boolean }>(
      bobSocket,
      "call:translated",
    );
    aliceSocket.emit("call:speech", {
      callId,
      utteranceId: randomUUID(),
      text: "Hello Bob",
      sourceLanguage: "en",
    });
    await expect(bobHeard).resolves.toMatchObject({
      translatedText: "Hola Bob",
      targetLanguage: "es",
      fallback: false,
    });
  });

  it("delivers Alice English speech to Bob in Hindi and Bob Hindi speech to Alice in English", async () => {
    const alice = await register("alice-hi@example.com", "Alice");
    const bob = await register("bob-hi@example.com", "Bob");
    await setLanguage(alice.accessToken, "en");
    await setLanguage(bob.accessToken, "hi");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);
    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const callId = randomUUID();
    const incoming = waitForEvent(bobSocket, "call:incoming");
    aliceSocket.emit("call:invite", { callId, conversationId });
    await incoming;
    const accepted = waitForEvent(aliceSocket, "call:accepted");
    bobSocket.emit("call:accept", { callId });
    await accepted;
    const aliceReady = waitForStatus(aliceSocket, "en", "hi");
    const bobReady = waitForStatus(bobSocket, "hi", "en");
    aliceSocket.emit("call:language", { callId, language: "en" });
    bobSocket.emit("call:language", { callId, language: "hi" });
    await Promise.all([aliceReady, bobReady]);

    const bobHeard = waitForEvent<{
      translatedText: string | null;
      targetLanguage: string;
      fallback: boolean;
      audioBase64: string | null;
    }>(bobSocket, "call:translated");
    aliceSocket.emit("call:speech", {
      callId,
      utteranceId: randomUUID(),
      text: "Hello Bob",
      sourceLanguage: "en",
    });
    await expect(bobHeard).resolves.toMatchObject({
      translatedText: "नमस्ते बॉब",
      targetLanguage: "hi",
      fallback: false,
    });

    const aliceHeard = waitForEvent<{ translatedText: string | null; targetLanguage: string; fallback: boolean }>(
      aliceSocket,
      "call:translated",
    );
    bobSocket.emit("call:speech", {
      callId,
      utteranceId: randomUUID(),
      text: "नमस्ते Alice",
      sourceLanguage: "hi",
    });
    await expect(aliceHeard).resolves.toMatchObject({
      translatedText: "Hello Alice",
      targetLanguage: "en",
      fallback: false,
    });
  });

  it("transcribes Bob's call audio and delivers it to Alice in English", async () => {
    const alice = await register("alice-audio@example.com", "Alice");
    const bob = await register("bob-audio@example.com", "Bob");
    await setLanguage(alice.accessToken, "en");
    await setLanguage(bob.accessToken, "hi");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);
    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const callId = randomUUID();
    const incoming = waitForEvent(bobSocket, "call:incoming");
    aliceSocket.emit("call:invite", { callId, conversationId });
    await incoming;
    const accepted = waitForEvent(aliceSocket, "call:accepted");
    bobSocket.emit("call:accept", { callId });
    await accepted;
    const aliceReady = waitForStatus(aliceSocket, "en", "hi");
    const bobReady = waitForStatus(bobSocket, "hi", "en");
    aliceSocket.emit("call:language", { callId, language: "en" });
    bobSocket.emit("call:language", { callId, language: "hi" });
    await Promise.all([aliceReady, bobReady]);

    setTranscriptionService({
      async transcribe(_audio, language) {
        expect(language).toBe("hi");
        return "नमस्ते Alice";
      },
    });

    const aliceHeard = waitForEvent<{ translatedText: string | null; targetLanguage: string; fallback: boolean }>(
      aliceSocket,
      "call:translated",
    );
    bobSocket.emit("call:speech-audio", {
      callId,
      utteranceId: randomUUID(),
      audioBase64: silentWavBase64(),
      mimeType: "audio/wav",
      sourceLanguage: "hi",
    });
    await expect(aliceHeard).resolves.toMatchObject({
      translatedText: "Hello Alice",
      targetLanguage: "en",
      fallback: false,
    });
  });

  it("translates Bob's romanized Hindi transcript into English for Alice", async () => {
    const alice = await register("alice-roman@example.com", "Alice");
    const bob = await register("bob-roman@example.com", "Bob");
    await setLanguage(alice.accessToken, "en");
    await setLanguage(bob.accessToken, "hi");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);
    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const callId = randomUUID();
    const incoming = waitForEvent(bobSocket, "call:incoming");
    aliceSocket.emit("call:invite", { callId, conversationId });
    await incoming;
    const accepted = waitForEvent(aliceSocket, "call:accepted");
    bobSocket.emit("call:accept", { callId });
    await accepted;
    const aliceReady = waitForStatus(aliceSocket, "en", "hi");
    const bobReady = waitForStatus(bobSocket, "hi", "en");
    aliceSocket.emit("call:language", { callId, language: "en" });
    bobSocket.emit("call:language", { callId, language: "hi" });
    await Promise.all([aliceReady, bobReady]);

    setTranscriptionService({
      async transcribe() {
        return "namaste Alice";
      },
    });

    const aliceHeard = waitForEvent<{ translatedText: string | null; targetLanguage: string; fallback: boolean }>(
      aliceSocket,
      "call:translated",
    );
    bobSocket.emit("call:speech-audio", {
      callId,
      utteranceId: randomUUID(),
      audioBase64: silentWavBase64(),
      mimeType: "audio/wav",
      sourceLanguage: "hi",
    });
    await expect(aliceHeard).resolves.toMatchObject({
      translatedText: "Hello Alice",
      targetLanguage: "en",
      fallback: false,
    });
  });

  it("translates English speech into Hindi even when the speaker hint is Hindi", async () => {
    const { bobSocket, aliceSocket, callId } = await startActiveCall();
    const languageUpdated = waitForStatus(bobSocket, "hi", "en");
    bobSocket.emit("call:language", { callId, language: "hi" });
    await languageUpdated;

    const bobHeard = waitForEvent<{
      translatedText: string | null;
      targetLanguage: string;
      sourceLanguage: string;
      fallback: boolean;
      audioBase64: string | null;
    }>(bobSocket, "call:translated");
    aliceSocket.emit("call:speech", {
      callId,
      utteranceId: randomUUID(),
      text: "Hello Bob",
      sourceLanguage: "hi",
    });
    await expect(bobHeard).resolves.toMatchObject({
      translatedText: "नमस्ते बॉब",
      sourceLanguage: "en",
      targetLanguage: "hi",
      fallback: false,
    });
  });

  it("uses the listener language chosen during the call for later speech", async () => {
    const { aliceSocket, bobSocket, callId } = await startActiveCall();
    const languageUpdated = waitForStatus(aliceSocket, "fr", "es");
    aliceSocket.emit("call:language", { callId, language: "fr" });
    await languageUpdated;

    const aliceHeard = waitForEvent<{ translatedText: string | null; targetLanguage: string }>(
      aliceSocket,
      "call:translated",
    );
    bobSocket.emit("call:speech", {
      callId,
      utteranceId: randomUUID(),
      text: "Hola otra vez",
      sourceLanguage: "es",
    });
    await expect(aliceHeard).resolves.toMatchObject({
      translatedText: "FR:Hola otra vez",
      targetLanguage: "fr",
    });
  });

  it("falls back to original audio when translation fails", async () => {
    const { aliceSocket, bobSocket, callId } = await startActiveCall();
    setTranslationService({
      async translate() {
        throw new Error("provider down");
      },
    });

    const aliceHeard = waitForEvent<{ fallback: boolean; reason: string | null; translatedText: string | null }>(
      aliceSocket,
      "call:translated",
    );
    bobSocket.emit("call:speech", {
      callId,
      utteranceId: randomUUID(),
      text: "Hola Alice",
      sourceLanguage: "es",
    });
    await expect(aliceHeard).resolves.toMatchObject({
      fallback: true,
      reason: "translation-failed",
      translatedText: null,
    });
  });

  it("rejects an unsupported call language without ending the call", async () => {
    const { aliceSocket, callId } = await startActiveCall();
    const error = waitForEvent<{ code: string }>(aliceSocket, "error");
    aliceSocket.emit("call:language", { callId, language: "xx" });
    await expect(error).resolves.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
