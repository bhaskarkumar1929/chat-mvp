import type { PresenceDto, TypingUpdatePayload } from "@chat-mvp/shared";
import { conversationRoom, userRoom } from "@chat-mvp/shared";
import { prisma } from "../db";
import { redis } from "../redis";
import { getSocketServer } from "../ws/broadcast";

const PRESENCE_TTL_SECONDS = 60;
const TYPING_TTL_SECONDS = 5;

const typingTimers = new Map<string, NodeJS.Timeout>();

function presenceKey(userId: string): string {
  return `presence:user:${userId}`;
}

function typingKey(conversationId: string, userId: string): string {
  return `typing:${conversationId}:${userId}`;
}

function typingTimerKey(conversationId: string, userId: string): string {
  return `${conversationId}:${userId}`;
}

async function peerUserIds(userId: string): Promise<string[]> {
  const memberships = await prisma.conversationMember.findMany({
    where: { userId },
    select: { conversationId: true },
  });
  if (memberships.length === 0) {
    return [];
  }
  const peers = await prisma.conversationMember.findMany({
    where: {
      conversationId: { in: memberships.map((membership) => membership.conversationId) },
      userId: { not: userId },
    },
    select: { userId: true },
  });
  return [...new Set(peers.map((peer) => peer.userId))];
}

async function broadcastPresence(payload: PresenceDto, userId: string): Promise<void> {
  const io = getSocketServer();
  if (!io) {
    return;
  }
  const peers = await peerUserIds(userId);
  for (const peerId of peers) {
    io.to(userRoom(peerId)).emit("presence:update", payload);
  }
}

export async function getPresence(userId: string): Promise<PresenceDto> {
  const online = await redis.exists(presenceKey(userId));
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { lastSeenAt: true } });
  return {
    userId,
    status: online ? "online" : "offline",
    lastSeenAt: user?.lastSeenAt?.toISOString() ?? null,
  };
}

export async function markOnline(userId: string): Promise<PresenceDto> {
  const count = await redis.incr(presenceKey(userId));
  await redis.expire(presenceKey(userId), PRESENCE_TTL_SECONDS);
  const payload: PresenceDto = { userId, status: "online", lastSeenAt: null };
  if (count === 1) {
    await broadcastPresence(payload, userId);
  }
  return payload;
}

export async function refreshPresence(userId: string): Promise<void> {
  const exists = await redis.exists(presenceKey(userId));
  if (!exists) {
    await markOnline(userId);
    return;
  }
  await redis.expire(presenceKey(userId), PRESENCE_TTL_SECONDS);
}

export async function markOffline(userId: string): Promise<PresenceDto | null> {
  const remaining = await redis.decr(presenceKey(userId));
  if (remaining > 0) {
    await redis.expire(presenceKey(userId), PRESENCE_TTL_SECONDS);
    return null;
  }

  await redis.del(presenceKey(userId));
  if (remaining < 0) {
    return null;
  }
  const lastSeenAt = new Date();
  try {
    await prisma.user.update({
      where: { id: userId },
      data: { lastSeenAt },
    });
  } catch {
    return null;
  }
  const payload: PresenceDto = {
    userId,
    status: "offline",
    lastSeenAt: lastSeenAt.toISOString(),
  };
  await broadcastPresence(payload, userId);
  return payload;
}

function broadcastTyping(payload: TypingUpdatePayload, exceptSocketId?: string): void {
  const io = getSocketServer();
  if (!io) {
    return;
  }
  const room = io.to(conversationRoom(payload.conversationId));
  if (exceptSocketId) {
    room.except(exceptSocketId).emit("typing:update", payload);
    return;
  }
  room.emit("typing:update", payload);
}

export async function startTyping(params: {
  conversationId: string;
  userId: string;
  socketId: string;
}): Promise<void> {
  await redis.set(typingKey(params.conversationId, params.userId), "1", { EX: TYPING_TTL_SECONDS });
  broadcastTyping(
    { conversationId: params.conversationId, userId: params.userId, isTyping: true },
    params.socketId,
  );

  const timerKey = typingTimerKey(params.conversationId, params.userId);
  const existing = typingTimers.get(timerKey);
  if (existing) {
    clearTimeout(existing);
  }
  typingTimers.set(
    timerKey,
    setTimeout(() => {
      void expireTyping(params.conversationId, params.userId);
    }, TYPING_TTL_SECONDS * 1000),
  );
}

export async function stopTyping(params: {
  conversationId: string;
  userId: string;
  socketId: string;
}): Promise<void> {
  const timerKey = typingTimerKey(params.conversationId, params.userId);
  const existing = typingTimers.get(timerKey);
  if (existing) {
    clearTimeout(existing);
    typingTimers.delete(timerKey);
  }
  await redis.del(typingKey(params.conversationId, params.userId));
  broadcastTyping(
    { conversationId: params.conversationId, userId: params.userId, isTyping: false },
    params.socketId,
  );
}

async function expireTyping(conversationId: string, userId: string): Promise<void> {
  typingTimers.delete(typingTimerKey(conversationId, userId));
  await redis.del(typingKey(conversationId, userId));
  broadcastTyping({ conversationId, userId, isTyping: false });
}
