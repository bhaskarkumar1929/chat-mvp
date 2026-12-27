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

describe("1:1 video call signaling", () => {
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
      const keys = [
        ...(await redis.keys("presence:*")),
        ...(await redis.keys("typing:*")),
        ...(await redis.keys("call:*")),
      ];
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

  it("returns ICE servers for an authenticated user", async () => {
    const alice = await register("alice@example.com", "Alice");
    const response = await request(app)
      .get("/api/v1/calls/ice")
      .set("Authorization", `Bearer ${alice.accessToken}`);
    expect(response.status).toBe(200);
    expect(response.body.iceServers.length).toBeGreaterThan(0);
  });

  it("rings Bob, accepts, and relays offer, answer, and ICE", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const callId = randomUUID();
    const incoming = waitForEvent<{ callId: string; fromDisplayName: string }>(bobSocket, "call:incoming");
    const ringing = waitForEvent<{ callId: string }>(aliceSocket, "call:ringing");
    aliceSocket.emit("call:invite", { callId, conversationId });
    await expect(incoming).resolves.toMatchObject({ callId, fromDisplayName: "Alice" });
    await expect(ringing).resolves.toMatchObject({ callId });

    const aliceAccepted = waitForEvent<{ callId: string }>(aliceSocket, "call:accepted");
    const bobAccepted = waitForEvent<{ callId: string }>(bobSocket, "call:accepted");
    bobSocket.emit("call:accept", { callId });
    await Promise.all([aliceAccepted, bobAccepted]);

    const offer = { type: "offer" as const, sdp: "v=0 offer" };
    const bobOffer = waitForEvent<{ callId: string; sdp: { sdp: string } }>(bobSocket, "call:offer");
    aliceSocket.emit("call:offer", { callId, sdp: offer });
    await expect(bobOffer).resolves.toMatchObject({ callId, sdp: offer });

    const answer = { type: "answer" as const, sdp: "v=0 answer" };
    const aliceAnswer = waitForEvent<{ callId: string; sdp: { sdp: string } }>(aliceSocket, "call:answer");
    bobSocket.emit("call:answer", { callId, sdp: answer });
    await expect(aliceAnswer).resolves.toMatchObject({ callId, sdp: answer });

    const candidate = { candidate: "candidate:1 1 UDP 1 127.0.0.1 9 typ host", sdpMid: "0", sdpMLineIndex: 0 };
    const bobIce = waitForEvent<{ callId: string }>(bobSocket, "call:ice");
    aliceSocket.emit("call:ice", { callId, candidate });
    await expect(bobIce).resolves.toMatchObject({ callId, candidate });
  });

  it("lets Bob reject and Alice cancel", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    sockets.push(aliceSocket, bobSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket)]);

    const rejectedId = randomUUID();
    const incoming = waitForEvent(bobSocket, "call:incoming");
    aliceSocket.emit("call:invite", { callId: rejectedId, conversationId });
    await incoming;
    const aliceRejected = waitForEvent<{ reason: string }>(aliceSocket, "call:ended");
    bobSocket.emit("call:reject", { callId: rejectedId });
    await expect(aliceRejected).resolves.toMatchObject({ callId: rejectedId, reason: "reject" });

    const cancelledId = randomUUID();
    const incomingAgain = waitForEvent(bobSocket, "call:incoming");
    aliceSocket.emit("call:invite", { callId: cancelledId, conversationId });
    await incomingAgain;
    const bobCancelled = waitForEvent<{ reason: string }>(bobSocket, "call:ended");
    aliceSocket.emit("call:hangup", { callId: cancelledId });
    await expect(bobCancelled).resolves.toMatchObject({ callId: cancelledId, reason: "cancel" });
  });

  it("returns busy when Bob is already in a call", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const cara = await register("cara@example.com", "Cara");
    const aliceBob = await openConversation(alice.accessToken, bob.user.id);
    const caraBob = await openConversation(cara.accessToken, bob.user.id);

    const aliceSocket = connectTestSocket(url, alice.accessToken);
    const bobSocket = connectTestSocket(url, bob.accessToken);
    const caraSocket = connectTestSocket(url, cara.accessToken);
    sockets.push(aliceSocket, bobSocket, caraSocket);
    await Promise.all([waitForReady(aliceSocket), waitForReady(bobSocket), waitForReady(caraSocket)]);

    const firstCall = randomUUID();
    const incoming = waitForEvent(bobSocket, "call:incoming");
    aliceSocket.emit("call:invite", { callId: firstCall, conversationId: aliceBob });
    await incoming;

    const busy = waitForEvent<{ reason: string }>(caraSocket, "call:ended");
    caraSocket.emit("call:invite", { callId: randomUUID(), conversationId: caraBob });
    await expect(busy).resolves.toMatchObject({ reason: "busy" });
  });

  it("rejects signaling from a user outside the conversation", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const cara = await register("cara@example.com", "Cara");
    const conversationId = await openConversation(alice.accessToken, bob.user.id);

    const caraSocket = connectTestSocket(url, cara.accessToken);
    sockets.push(caraSocket);
    await waitForReady(caraSocket);

    const error = waitForEvent<{ code: string }>(caraSocket, "error");
    caraSocket.emit("call:invite", { callId: randomUUID(), conversationId });
    await expect(error).resolves.toMatchObject({ code: "FORBIDDEN" });
  });
});
