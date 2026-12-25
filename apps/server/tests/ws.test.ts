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

describe("socket.io messaging", () => {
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

  it("rejects an unauthenticated handshake", async () => {
    const socket = connectTestSocket(url);
    sockets.push(socket);
    const error = await waitForEvent<Error>(socket, "connect_error");
    expect(error.message).toMatch(/UNAUTHORIZED/i);
  });

  it("lets Alice and Bob exchange a live message in under a second", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    const conversationId = created.body.conversation.id as string;

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForEvent(aliceSocket, "connect"), waitForEvent(bobSocket, "connect")]);
    await new Promise((resolve) => setTimeout(resolve, 50));

    const clientId = randomUUID();
    const started = Date.now();
    const bobNew = waitForEvent<{ message: { body: string; clientId: string } }>(bobSocket, "message:new");
    const aliceAck = waitForEvent<{ clientId: string; message: { id: string } }>(aliceSocket, "message:ack");

    aliceSocket.emit("message:send", {
      clientId,
      conversationId,
      body: "hello live",
    });

    const [ack, inbound] = await Promise.all([aliceAck, bobNew]);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(ack.clientId).toBe(clientId);
    expect(ack.message.id).toBeTruthy();
    expect(inbound.message.body).toBe("hello live");
    expect(inbound.message.clientId).toBe(clientId);
  });

  it("fans REST sends out over Socket.IO", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    const conversationId = created.body.conversation.id as string;

    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(bobSocket);
    await waitForEvent(bobSocket, "connect");
    await new Promise((resolve) => setTimeout(resolve, 50));

    const inbound = waitForEvent<{ message: { body: string } }>(bobSocket, "message:new");
    const sent = await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ clientId: randomUUID(), body: "hello rest fanout" });
    expect(sent.status).toBe(201);

    const payload = await inbound;
    expect(payload.message.body).toBe("hello rest fanout");
  });

  it("fills a gap after Bob disconnects and retries one clientId once", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    const conversationId = created.body.conversation.id as string;

    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(bobSocket);
    await waitForReady(bobSocket);
    bobSocket.close();

    const since = new Date().toISOString();
    const aliceSocket = connectTestSocket(url, alice.accessToken);
    sockets.push(aliceSocket);
    await waitForReady(aliceSocket);

    for (const body of ["gap 1", "gap 2", "gap 3"]) {
      const ack = waitForEvent<{ message: { body: string } }>(aliceSocket, "message:ack");
      aliceSocket.emit("message:send", { clientId: randomUUID(), conversationId, body });
      await expect(ack).resolves.toMatchObject({ message: { body } });
    }

    const sync = await request(app)
      .get(`/api/v1/sync?since=${encodeURIComponent(since)}`)
      .set("Authorization", `Bearer ${bob.accessToken}`);
    expect(sync.status).toBe(200);
    expect(sync.body.messages.map((item: { body: string }) => item.body)).toEqual(["gap 1", "gap 2", "gap 3"]);

    const clientId = randomUUID();
    const first = waitForEvent<{ message: { id: string } }>(aliceSocket, "message:ack");
    aliceSocket.emit("message:send", { clientId, conversationId, body: "retry once" });
    const firstAck = await first;
    const second = waitForEvent<{ message: { id: string } }>(aliceSocket, "message:ack");
    aliceSocket.emit("message:send", { clientId, conversationId, body: "retry once" });
    const secondAck = await second;
    expect(secondAck.message.id).toBe(firstAck.message.id);

    const rows = await prisma.message.count({ where: { senderId: alice.user.id, clientId } });
    expect(rows).toBe(1);
  });

  it("broadcasts sender edits and rejects edits from the peer", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    const conversationId = created.body.conversation.id as string;

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const aliceAck = waitForEvent<{ message: { id: string } }>(aliceSocket, "message:ack");
    aliceSocket.emit("message:send", { clientId: randomUUID(), conversationId, body: "editable" });
    const ack = await aliceAck;

    const bobUpdated = waitForEvent<{ message: { id: string; body: string; editedAt: string | null } }>(
      bobSocket,
      "message:updated",
    );
    aliceSocket.emit("message:edit", { conversationId, messageId: ack.message.id, body: "edited live" });
    await expect(bobUpdated).resolves.toMatchObject({
      message: { id: ack.message.id, body: "edited live" },
    });

    const peerError = waitForEvent<{ code: string }>(bobSocket, "error");
    bobSocket.emit("message:edit", { conversationId, messageId: ack.message.id, body: "nope" });
    await expect(peerError).resolves.toMatchObject({ code: "FORBIDDEN" });
  });
});
