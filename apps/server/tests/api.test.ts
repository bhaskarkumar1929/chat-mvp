import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { connectRedis, redis } from "../src/redis";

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
    user: { id: string; email: string };
    accessToken: string;
    refreshToken: string;
  };
}

beforeAll(async () => {
  await prisma.$connect();
  await connectRedis();
});

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await prisma.$disconnect();
  if (redis.isOpen) {
    await redis.quit();
  }
});

describe("auth", () => {
  it("registers, logs in, and returns the current user", async () => {
    const registered = await register("alice@example.com", "Alice");

    const me = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${registered.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("alice@example.com");

    const login = await request(app).post("/api/v1/auth/login").send({
      email: "alice@example.com",
      password: "Password123!",
    });
    expect(login.status).toBe(200);
    expect(login.body.accessToken).toBeTruthy();
  });

  it("rejects /auth/me without a token", async () => {
    const response = await request(app).get("/api/v1/auth/me");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it("rotates refresh tokens and rejects reuse", async () => {
    const registered = await register("alice@example.com", "Alice");

    const refreshed = await request(app).post("/api/v1/auth/refresh").send({
      refreshToken: registered.refreshToken,
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.refreshToken).not.toBe(registered.refreshToken);

    const reused = await request(app).post("/api/v1/auth/refresh").send({
      refreshToken: registered.refreshToken,
    });
    expect(reused.status).toBe(401);
  });
});

describe("conversations and messages", () => {
  it("creates one direct conversation, lists it, and paginates history", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");

    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    expect(created.status).toBe(201);
    const conversationId = created.body.conversation.id as string;

    const again = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    expect(again.status).toBe(200);
    expect(again.body.conversation.id).toBe(conversationId);

    for (let i = 1; i <= 5; i += 1) {
      const sent = await request(app)
        .post(`/api/v1/conversations/${conversationId}/messages`)
        .set("Authorization", `Bearer ${alice.accessToken}`)
        .send({ clientId: randomUUID(), body: `hello ${i}` });
      expect(sent.status).toBe(201);
    }

    const inbox = await request(app)
      .get("/api/v1/conversations")
      .set("Authorization", `Bearer ${bob.accessToken}`);
    expect(inbox.status).toBe(200);
    expect(inbox.body.items).toHaveLength(1);
    expect(inbox.body.items[0].lastMessage.body).toBe("hello 5");

    const firstPage = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages?limit=2`)
      .set("Authorization", `Bearer ${bob.accessToken}`);
    expect(firstPage.status).toBe(200);
    expect(firstPage.body.items.map((item: { body: string }) => item.body)).toEqual(["hello 4", "hello 5"]);
    expect(firstPage.body.nextBefore).toBeTruthy();

    const secondPage = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages?limit=2&before=${firstPage.body.nextBefore}`)
      .set("Authorization", `Bearer ${bob.accessToken}`);
    expect(secondPage.status).toBe(200);
    expect(secondPage.body.items.map((item: { body: string }) => item.body)).toEqual(["hello 2", "hello 3"]);
  });

  it("returns catch-up messages after a cursor and via /sync", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    const conversationId = created.body.conversation.id as string;

    const sent: { id: string; body: string }[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const response = await request(app)
        .post(`/api/v1/conversations/${conversationId}/messages`)
        .set("Authorization", `Bearer ${alice.accessToken}`)
        .send({ clientId: randomUUID(), body: `catch ${i}` });
      expect(response.status).toBe(201);
      sent.push(response.body.message);
    }

    const after = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages?after=${sent[0].id}&limit=100`)
      .set("Authorization", `Bearer ${bob.accessToken}`);
    expect(after.status).toBe(200);
    expect(after.body.items.map((item: { body: string }) => item.body)).toEqual(["catch 2", "catch 3"]);

    const since = new Date(Date.now() - 60_000).toISOString();
    const sync = await request(app)
      .get(`/api/v1/sync?since=${encodeURIComponent(since)}`)
      .set("Authorization", `Bearer ${bob.accessToken}`);
    expect(sync.status).toBe(200);
    expect(sync.body.serverTime).toBeTruthy();
    expect(sync.body.messages.map((item: { body: string }) => item.body)).toEqual(["catch 1", "catch 2", "catch 3"]);
    expect(sync.body.conversations).toHaveLength(1);
  });

  it("includes receipt updates in /sync after the original send", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    const conversationId = created.body.conversation.id as string;

    const sent = await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ clientId: randomUUID(), body: "receipt catch-up" });
    expect(sent.status).toBe(201);

    await new Promise((resolve) => setTimeout(resolve, 20));
    const since = new Date().toISOString();
    await new Promise((resolve) => setTimeout(resolve, 20));

    await prisma.messageReceipt.updateMany({
      where: { messageId: sent.body.message.id, userId: bob.user.id },
      data: { status: "read", deliveredAt: new Date(), readAt: new Date() },
    });

    const sync = await request(app)
      .get(`/api/v1/sync?since=${encodeURIComponent(since)}`)
      .set("Authorization", `Bearer ${alice.accessToken}`);
    expect(sync.status).toBe(200);
    expect(sync.body.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: sent.body.message.id, status: "read" }),
      ]),
    );
  });

  it("retries a send with the same clientId without inserting a second row", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    const conversationId = created.body.conversation.id as string;
    const clientId = randomUUID();

    const first = await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ clientId, body: "once" });
    const second = await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ clientId, body: "once" });
    expect(first.status).toBe(201);
    expect(second.body.message.id).toBe(first.body.message.id);

    const history = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`);
    expect(history.body.items.filter((item: { clientId: string }) => item.clientId === clientId)).toHaveLength(1);
  });

  it("lets the sender edit a message and rejects edits from the peer", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });
    const conversationId = created.body.conversation.id as string;

    const sent = await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ clientId: randomUUID(), body: "original" });
    expect(sent.status).toBe(201);
    const messageId = sent.body.message.id as string;

    const forbidden = await request(app)
      .patch(`/api/v1/conversations/${conversationId}/messages/${messageId}`)
      .set("Authorization", `Bearer ${bob.accessToken}`)
      .send({ body: "hijacked" });
    expect(forbidden.status).toBe(403);

    const edited = await request(app)
      .patch(`/api/v1/conversations/${conversationId}/messages/${messageId}`)
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ body: "updated" });
    expect(edited.status).toBe(200);
    expect(edited.body.message.body).toBe("updated");
    expect(edited.body.message.editedAt).toBeTruthy();

    const history = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .set("Authorization", `Bearer ${bob.accessToken}`);
    expect(history.body.items[0].body).toBe("updated");
    expect(history.body.items[0].editedAt).toBeTruthy();

    const since = new Date(Date.now() - 60_000).toISOString();
    const sync = await request(app)
      .get(`/api/v1/sync?since=${encodeURIComponent(since)}`)
      .set("Authorization", `Bearer ${bob.accessToken}`);
    expect(sync.body.messages.some((item: { id: string; body: string }) => item.id === messageId && item.body === "updated")).toBe(
      true,
    );
  });

  it("forbids non-members from reading a conversation", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const eve = await register("eve@example.com", "Eve");

    const created = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${alice.accessToken}`)
      .send({ peerUserId: bob.user.id });

    const forbidden = await request(app)
      .get(`/api/v1/conversations/${created.body.conversation.id}/messages`)
      .set("Authorization", `Bearer ${eve.accessToken}`);
    expect(forbidden.status).toBe(403);
  });
});
