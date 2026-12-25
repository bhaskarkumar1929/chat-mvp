import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { redis } from "../src/redis";
import { connectRedis } from "../src/redis";
import { detectSourceLanguage, shouldSkipTranslation } from "../src/services/language-detect";
import { resetTranslationService, setTranslationService, translationCacheKey } from "../src/services/translation.service";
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

describe("language detection", () => {
  it("skips emoji-only and URL-only text and detects Hindi", () => {
    expect(shouldSkipTranslation("🌷🌹")).toBe(true);
    expect(shouldSkipTranslation("https://example.com/hello")).toBe(true);
    expect(shouldSkipTranslation("hello")).toBe(false);
    expect(detectSourceLanguage("नमस्ते", "hi")).toBe("hi");
    expect(detectSourceLanguage("hola", "es")).toBe("es");
  });
});

describe("translation preferences and fan-out", () => {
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
    setTranslationService({
      async translate(text, sourceLanguage, targetLanguage) {
        if (sourceLanguage === "hi" && targetLanguage === "en") {
          return text === "नमस्ते" ? "Hello" : `EN:${text}`;
        }
        if (sourceLanguage === "hi" && targetLanguage === "es") {
          return text === "नमस्ते" ? "Hola" : `ES:${text}`;
        }
        throw new Error("provider failed");
      },
    });
    if (redis.isOpen) {
      const keys = await redis.keys("translate:*");
      if (keys.length > 0) {
        await redis.del(keys);
      }
    }
  });

  afterEach(() => {
    resetTranslationService();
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

  it("rejects more than one language and codes outside the catalog", async () => {
    const bob = await register("bob@example.com", "Bob");

    const tooMany = await request(app)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ preferredLanguages: ["hi", "en"], activeLanguage: "hi" });
    expect(tooMany.status).toBe(400);

    const unknown = await request(app)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ preferredLanguages: ["xx"], activeLanguage: "xx" });
    expect(unknown.status).toBe(400);

    const saved = await request(app)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ preferredLanguages: ["hi"], activeLanguage: "hi" });
    expect(saved.status).toBe(200);
    expect(saved.body.user.activeLanguage).toBe("hi");
    expect(saved.body.user.preferredLanguages).toEqual(["hi"]);
  });

  it("translates Bob's Hindi message into Alice's English and keeps the original", async () => {
    const bob = await register("bob@example.com", "Bob");
    const alice = await register("alice@example.com", "Alice");
    await request(app)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ preferredLanguages: ["hi"], activeLanguage: "hi" });
    await request(app)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ preferredLanguages: ["en"], activeLanguage: "en" });

    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ peerUserId: alice.user.id });
    const conversationId = created.body.conversation.id as string;

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    sockets.push(aliceSocket);
    await waitForReady(aliceSocket);
    const inboundPromise = waitForEvent<{ message: { body: string; originalText: string; translatedText: string | null; sourceLanguage: string } }>(
      aliceSocket,
      "message:new",
    );

    const sent = await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ clientId: randomUUID(), body: "नमस्ते" });
    expect(sent.status).toBe(201);
    expect(sent.body.message.body).toBe("नमस्ते");
    expect(sent.body.message.translatedText).toBeNull();

    const inbound = await inboundPromise;
    expect(inbound.message.body).toBe("Hello");
    expect(inbound.message.originalText).toBe("नमस्ते");
    expect(inbound.message.translatedText).toBe("Hello");
    expect(inbound.message.sourceLanguage).toBe("hi");

    const history = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`);
    expect(history.body.items[0].body).toBe("Hello");
    expect(history.body.items[0].originalText).toBe("नमस्ते");

    await request(app)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ preferredLanguages: ["hi"], activeLanguage: "hi" });
    const same = await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ clientId: randomUUID(), body: "नमस्ते" });
    const aliceHistory = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`);
    const sameLanguage = aliceHistory.body.items.find((item: { id: string }) => item.id === same.body.message.id);
    expect(sameLanguage.translatedText).toBeNull();
    expect(sameLanguage.body).toBe("नमस्ते");
  });

  it("delivers the original when the provider fails", async () => {
    const bob = await register("bob@example.com", "Bob");
    const alice = await register("alice@example.com", "Alice");
    await request(app)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ preferredLanguages: ["hi"], activeLanguage: "hi" });
    await request(app)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ preferredLanguages: ["es"], activeLanguage: "es" });

    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ peerUserId: alice.user.id });

    const sent = await request(app)
      .post(`/api/v1/conversations/${created.body.conversation.id}/messages`)
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ clientId: randomUUID(), body: "fail please" });
    expect(sent.status).toBe(201);

    const history = await request(app)
      .get(`/api/v1/conversations/${created.body.conversation.id}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`);
    expect(history.body.items[0].body).toBe("fail please");
    expect(history.body.items[0].translatedText).toBeNull();
  });

  it("deduplicates concurrent translations for the same text", async () => {
    let calls = 0;
    setTranslationService({
      async translate(text) {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return `ES:${text}`;
      },
    });

    const { translateText } = await import("../src/services/translation.service");
    const [first, second] = await Promise.all([
      translateText({ text: "नमस्ते", sourceLanguage: "hi", targetLanguage: "es" }),
      translateText({ text: "नमस्ते", sourceLanguage: "hi", targetLanguage: "es" }),
    ]);
    expect(first).toBe("ES:नमस्ते");
    expect(second).toBe("ES:नमस्ते");
    expect(calls).toBe(1);
    expect(await redis.get(translationCacheKey("नमस्ते", "hi", "es"))).toBe("ES:नमस्ते");
  });
});
