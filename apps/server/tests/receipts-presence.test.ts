import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { redis } from "../src/redis";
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

async function openConversation(aliceToken: string, bobId: string) {
  const created = await request(app)
    .post("/api/v1/conversations")
    .set("Authorization", `Bearer ${aliceToken}`)
    .send({ peerUserId: bobId });
  expect(created.status).toBe(201);
  return created.body.conversation.id as string;
}

describe("receipts, presence, and typing", () => {
  let url = "";
  let closeServer: (() => Promise<void>) | undefined;
  const sockets: TestSocket[] = [];

  beforeAll(async () => {
    await prisma.$connect();
    const started = await startTestSocketServer();
    url = started.url;
    closeServer = started.close;
  });

  beforeEach(async () => {
    await resetDb();
    if (redis.isOpen) {
      const keys = [...(await redis.keys("presence:*")), ...(await redis.keys("typing:*"))];
      if (keys.length > 0) {
        await redis.del(keys);
      }
    }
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

  it("keeps a message sent while the peer is offline, then advances delivered and read", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    sockets.push(aliceSocket);
    await waitForReady(aliceSocket);

    const clientId = randomUUID();
    const aliceAck = waitForEvent<{ message: { id: string; status: string } }>(aliceSocket, "message:ack");
    aliceSocket.emit("message:send", { clientId, conversationId, body: "offline then receipts" });
    const ack = await aliceAck;
    expect(ack.message.status).toBe("sent");

    const historyWhileOffline = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`);
    expect(historyWhileOffline.body.items[0].status).toBe("sent");

    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(bobSocket);
    await waitForReady(bobSocket);

    const delivered = waitForEvent<{ messageId: string; status: string }>(aliceSocket, "message:status");
    bobSocket.emit("message:delivered", { conversationId, messageIds: [ack.message.id] });
    const deliveredStatus = await delivered;
    expect(deliveredStatus).toMatchObject({ messageId: ack.message.id, status: "delivered" });

    const readStatus = waitForEvent<{ messageId: string; status: string }>(aliceSocket, "message:status");
    const readBroadcast = waitForEvent<{ readerId: string; lastReadMessageId: string }>(
      aliceSocket,
      "conversation:read",
    );
    bobSocket.emit("conversation:read", { conversationId, lastReadMessageId: ack.message.id });
    await expect(readStatus).resolves.toMatchObject({ messageId: ack.message.id, status: "read" });
    await expect(readBroadcast).resolves.toMatchObject({
      readerId: bob.user.id,
      lastReadMessageId: ack.message.id,
    });

    const historyAfterRead = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`);
    expect(historyAfterRead.body.items[0].status).toBe("read");
  });

  it("does not move a receipt backwards from read to delivered", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const aliceAck = waitForEvent<{ message: { id: string } }>(aliceSocket, "message:ack");
    aliceSocket.emit("message:send", {
      clientId: randomUUID(),
      conversationId,
      body: "monotonic",
    });
    const ack = await aliceAck;

    bobSocket.emit("conversation:read", { conversationId, lastReadMessageId: ack.message.id });
    await waitForEvent(aliceSocket, "message:status");

    bobSocket.emit("message:delivered", { conversationId, messageIds: [ack.message.id] });
    await new Promise((resolve) => setTimeout(resolve, 150));

    const receipt = await prisma.messageReceipt.findFirst({
      where: { messageId: ack.message.id, userId: bob.user.id },
    });
    expect(receipt?.status).toBe("read");
  });

  it("broadcasts online presence and last seen after the peer disconnects", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    await openConversation(alice.accessToken, bob.user.id);

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    sockets.push(aliceSocket);
    await waitForReady(aliceSocket);

    const online = waitForEvent<{ userId: string; status: string }>(aliceSocket, "presence:update");
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(bobSocket);
    await waitForReady(bobSocket);
    await expect(online).resolves.toMatchObject({ userId: bob.user.id, status: "online" });

    const offline = waitForEvent<{ userId: string; status: string; lastSeenAt: string | null }>(
      aliceSocket,
      "presence:update",
    );
    bobSocket.close();
    const payload = await offline;
    expect(payload.userId).toBe(bob.user.id);
    expect(payload.status).toBe("offline");
    expect(payload.lastSeenAt).toBeTruthy();

    const bobUser = await prisma.user.findUnique({ where: { id: bob.user.id } });
    expect(bobUser?.lastSeenAt).toBeTruthy();
  });

  it("shows typing on start and clears it on stop", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const typingOn = waitForEvent<{ userId: string; isTyping: boolean }>(aliceSocket, "typing:update");
    bobSocket.emit("typing:start", { conversationId });
    await expect(typingOn).resolves.toMatchObject({ userId: bob.user.id, isTyping: true });

    const typingOff = waitForEvent<{ userId: string; isTyping: boolean }>(aliceSocket, "typing:update");
    bobSocket.emit("typing:stop", { conversationId });
    await expect(typingOff).resolves.toMatchObject({ userId: bob.user.id, isTyping: false });
  });

  it("clears typing after the Redis TTL expires", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const typingOn = waitForEvent<{ isTyping: boolean }>(aliceSocket, "typing:update");
    bobSocket.emit("typing:start", { conversationId });
    await typingOn;

    const typingOff = waitForEvent<{ userId: string; isTyping: boolean }>(aliceSocket, "typing:update", 7000);
    await expect(typingOff).resolves.toMatchObject({ userId: bob.user.id, isTyping: false });
  });
});
