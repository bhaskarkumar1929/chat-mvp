import type {
  CallAcceptedPayload,
  CallEndedPayload,
  CallEndedReason,
  CallIcePayload,
  CallIncomingPayload,
  CallInvitePayload,
  CallRingingPayload,
  CallSdpPayload,
  IceServer,
} from "@chat-mvp/shared";
import { ApiErrorCode, userRoom } from "@chat-mvp/shared";
import { prisma } from "../db";
import { HttpError } from "../http/errors";
import { redis } from "../redis";
import { config } from "../config";
import { getSocketServer } from "../ws/broadcast";
import { requireMembership } from "./conversation.service";
import { clearCallLanguages } from "./call-translation.service";

const RING_TTL_SECONDS = 45;
const ACTIVE_TTL_SECONDS = 4 * 60 * 60;

type CallStatus = "ringing" | "active";

export type CallRecord = {
  callId: string;
  conversationId: string;
  callerId: string;
  calleeId: string;
  status: CallStatus;
};

const ringTimers = new Map<string, NodeJS.Timeout>();

function callKey(callId: string): string {
  return `call:${callId}`;
}

function userCallKey(userId: string): string {
  return `call:user:${userId}`;
}

async function readCall(callId: string): Promise<CallRecord | null> {
  const raw = await redis.get(callKey(callId));
  if (!raw) {
    return null;
  }
  return JSON.parse(raw) as CallRecord;
}

export async function callIsActive(callId: string): Promise<boolean> {
  const record = await readCall(callId);
  return record?.status === "active";
}

async function writeCall(record: CallRecord, ttlSeconds: number): Promise<void> {
  await redis.set(callKey(record.callId), JSON.stringify(record), { EX: ttlSeconds });
  await redis.set(userCallKey(record.callerId), record.callId, { EX: ttlSeconds });
  await redis.set(userCallKey(record.calleeId), record.callId, { EX: ttlSeconds });
}

async function clearCall(record: CallRecord): Promise<void> {
  const timer = ringTimers.get(record.callId);
  if (timer) {
    clearTimeout(timer);
    ringTimers.delete(record.callId);
  }
  await redis.del([callKey(record.callId), userCallKey(record.callerId), userCallKey(record.calleeId)]);
}

async function userBusyCallId(userId: string): Promise<string | null> {
  return redis.get(userCallKey(userId));
}

async function peerDisplayName(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
  return user?.displayName ?? "Unknown";
}

async function conversationPeerId(conversationId: string, userId: string): Promise<string> {
  const members = await prisma.conversationMember.findMany({
    where: { conversationId },
    select: { userId: true },
  });
  const peer = members.find((member) => member.userId !== userId);
  if (!peer) {
    throw new HttpError(403, ApiErrorCode.FORBIDDEN, "You are not a member of this conversation");
  }
  return peer.userId;
}

function emitToUser(userId: string, event: string, payload: unknown): void {
  const io = getSocketServer();
  const room = io?.to(userRoom(userId)) as { emit: (name: string, body: unknown) => void } | undefined;
  room?.emit(event, payload);
}

async function calleeIsReachable(calleeId: string): Promise<boolean> {
  const io = getSocketServer();
  if (!io) {
    return false;
  }
  const sockets = await io.in(userRoom(calleeId)).fetchSockets();
  return sockets.length > 0;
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

async function requireParticipant(callId: string, userId: string): Promise<CallRecord> {
  const record = await readCall(callId);
  if (!record) {
    throw new HttpError(404, ApiErrorCode.NOT_FOUND, "Call not found");
  }
  otherParty(record, userId);
  return record;
}

export async function endCall(record: CallRecord, reason: CallEndedReason): Promise<void> {
  await clearCall(record);
  await clearCallLanguages(record.callId, record.callerId, record.calleeId);
  const payload: CallEndedPayload = { callId: record.callId, reason };
  emitToUser(record.callerId, "call:ended", payload);
  emitToUser(record.calleeId, "call:ended", payload);
}

export async function inviteCall(userId: string, payload: CallInvitePayload): Promise<void> {
  await requireMembership(payload.conversationId, userId);
  const calleeId = await conversationPeerId(payload.conversationId, userId);

  const existing = await readCall(payload.callId);
  if (existing) {
    throw new HttpError(409, ApiErrorCode.CONFLICT, "Call already exists");
  }

  if ((await userBusyCallId(userId)) || (await userBusyCallId(calleeId))) {
    emitToUser(userId, "call:ended", { callId: payload.callId, reason: "busy" });
    return;
  }

  if (!(await calleeIsReachable(calleeId))) {
    emitToUser(userId, "call:ended", { callId: payload.callId, reason: "unavailable" });
    return;
  }

  const record: CallRecord = {
    callId: payload.callId,
    conversationId: payload.conversationId,
    callerId: userId,
    calleeId,
    status: "ringing",
  };
  await writeCall(record, RING_TTL_SECONDS);

  const ringing: CallRingingPayload = {
    callId: record.callId,
    conversationId: record.conversationId,
    peerUserId: calleeId,
  };
  emitToUser(userId, "call:ringing", ringing);

  const incoming: CallIncomingPayload = {
    callId: record.callId,
    conversationId: record.conversationId,
    fromUserId: userId,
    fromDisplayName: await peerDisplayName(userId),
  };
  emitToUser(calleeId, "call:incoming", incoming);

  const timer = setTimeout(() => {
    void (async () => {
      const current = await readCall(record.callId);
      if (current?.status === "ringing") {
        await endCall(current, "timeout");
      }
    })();
  }, RING_TTL_SECONDS * 1000);
  ringTimers.set(record.callId, timer);
}

export async function acceptCall(userId: string, callId: string): Promise<void> {
  const record = await requireParticipant(callId, userId);
  if (record.calleeId !== userId) {
    throw new HttpError(403, ApiErrorCode.FORBIDDEN, "Only the callee can accept this call");
  }
  if (record.status !== "ringing") {
    throw new HttpError(409, ApiErrorCode.CONFLICT, "Call is not ringing");
  }

  const timer = ringTimers.get(callId);
  if (timer) {
    clearTimeout(timer);
    ringTimers.delete(callId);
  }

  const active: CallRecord = { ...record, status: "active" };
  await writeCall(active, ACTIVE_TTL_SECONDS);
  const payload: CallAcceptedPayload = { callId, conversationId: record.conversationId };
  emitToUser(record.callerId, "call:accepted", payload);
  emitToUser(record.calleeId, "call:accepted", payload);
}

export async function rejectCall(userId: string, callId: string): Promise<void> {
  const record = await requireParticipant(callId, userId);
  if (record.calleeId !== userId) {
    throw new HttpError(403, ApiErrorCode.FORBIDDEN, "Only the callee can reject this call");
  }
  await endCall(record, "reject");
}

export async function hangupCall(userId: string, callId: string): Promise<void> {
  const record = await readCall(callId);
  if (!record) {
    emitToUser(userId, "call:ended", { callId, reason: "hangup" });
    return;
  }
  otherParty(record, userId);
  const reason: CallEndedReason = record.status === "ringing" && record.callerId === userId ? "cancel" : "hangup";
  await endCall(record, reason);
}

export async function relayOffer(userId: string, payload: CallSdpPayload): Promise<void> {
  const record = await requireParticipant(payload.callId, userId);
  if (record.status !== "active" || record.callerId !== userId) {
    throw new HttpError(409, ApiErrorCode.CONFLICT, "Only the caller can send an offer on an active call");
  }
  emitToUser(record.calleeId, "call:offer", payload);
}

export async function relayAnswer(userId: string, payload: CallSdpPayload): Promise<void> {
  const record = await requireParticipant(payload.callId, userId);
  if (record.status !== "active" || record.calleeId !== userId) {
    throw new HttpError(409, ApiErrorCode.CONFLICT, "Only the callee can send an answer on an active call");
  }
  emitToUser(record.callerId, "call:answer", payload);
}

export async function relayIce(userId: string, payload: CallIcePayload): Promise<void> {
  const record = await requireParticipant(payload.callId, userId);
  if (record.status !== "active") {
    throw new HttpError(409, ApiErrorCode.CONFLICT, "Call is not active");
  }
  emitToUser(otherParty(record, userId), "call:ice", payload);
}

export async function endCallsForDisconnectedUser(userId: string): Promise<void> {
  const io = getSocketServer();
  if (io) {
    const sockets = await io.in(userRoom(userId)).fetchSockets();
    if (sockets.length > 0) {
      return;
    }
  }

  const callId = await userBusyCallId(userId);
  if (!callId) {
    return;
  }
  const record = await readCall(callId);
  if (!record) {
    await redis.del(userCallKey(userId));
    return;
  }
  await endCall(record, "disconnect");
}

export function getIceServers(): IceServer[] {
  const servers: IceServer[] = [];
  const stunUrls = config.webrtcStunUrls;
  if (stunUrls.length > 0) {
    servers.push({ urls: stunUrls.length === 1 ? stunUrls[0]! : stunUrls });
  }
  if (config.webrtcTurnUrl) {
    servers.push({
      urls: config.webrtcTurnUrl,
      username: config.webrtcTurnUsername || undefined,
      credential: config.webrtcTurnCredential || undefined,
    });
  }
  return servers;
}
