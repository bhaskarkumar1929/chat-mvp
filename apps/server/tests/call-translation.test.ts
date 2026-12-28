import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { connectRedis, redis } from "../src/redis";
import { routeCallSpeech } from "../src/services/call-translation.service";
import { createMockSpeechService, resetSpeechService, setSpeechService, speechLanguageCode } from "../src/services/speech.service";
import { resetTranslationService, setTranslationService, translateText } from "../src/services/translation.service";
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
