import type { ConversationDto, ConversationListResponse, ConversationResponse } from "@chat-mvp/shared";
import { ApiErrorCode } from "@chat-mvp/shared";
import { prisma } from "../db";
import { HttpError } from "../http/errors";
import { directConversationKey } from "../ids";
import { receiptStatus, toConversationDto } from "../mappers";
import { getPresence } from "./presence.service";

async function requireMembership(conversationId: string, userId: string) {
  const membership = await prisma.conversationMember.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
  });
  if (!membership) {
    throw new HttpError(403, ApiErrorCode.FORBIDDEN, "You are not a member of this conversation");
  }
  return membership;
}

async function toDtoForUser(conversationId: string, userId: string): Promise<ConversationDto> {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      members: { include: { user: true } },
      lastMessage: { include: { receipts: true } },
    },
  });

  if (!conversation) {
    throw new HttpError(404, ApiErrorCode.NOT_FOUND, "Conversation not found");
  }

  const peerMember = conversation.members.find((member) => member.userId !== userId);
  if (!peerMember) {
    throw new HttpError(403, ApiErrorCode.FORBIDDEN, "You are not a member of this conversation");
  }

  const lastMessage = conversation.lastMessage;
  const lastMessageStatus = lastMessage
    ? receiptStatus(
        lastMessage.receipts.find((receipt) => receipt.userId !== lastMessage.senderId),
        lastMessage.senderId === userId ? "sent" : "delivered",
      )
    : "sent";

  const unreadCount = await prisma.message.count({
    where: {
      conversationId,
      senderId: { not: userId },
      receipts: { some: { userId, status: { not: "read" } } },
    },
  });

  return toConversationDto({
    conversation,
    peer: peerMember.user,
    lastMessage,
    lastMessageStatus,
    unreadCount,
    presence: await getPresence(peerMember.user.id),
  });
}

export async function listConversations(userId: string): Promise<ConversationListResponse> {
  const memberships = await prisma.conversationMember.findMany({
    where: { userId },
    include: { conversation: true },
  });

  const sorted = memberships
    .map((membership) => membership.conversation)
    .sort((a, b) => (b.lastMessageAt?.getTime() ?? b.createdAt.getTime()) - (a.lastMessageAt?.getTime() ?? a.createdAt.getTime()));

  const items = await Promise.all(sorted.map((conversation) => toDtoForUser(conversation.id, userId)));
  return { items };
}

export async function getConversation(conversationId: string, userId: string): Promise<ConversationResponse> {
  await requireMembership(conversationId, userId);
  return { conversation: await toDtoForUser(conversationId, userId) };
}

export async function getOrCreateDirectConversation(
  userId: string,
  peerUserId: string,
): Promise<{ response: ConversationResponse; created: boolean }> {
  if (userId === peerUserId) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Cannot start a conversation with yourself");
  }

  const peer = await prisma.user.findUnique({ where: { id: peerUserId } });
  if (!peer) {
    throw new HttpError(404, ApiErrorCode.NOT_FOUND, "Peer user not found");
  }

  const directKey = directConversationKey(userId, peerUserId);
  const existing = await prisma.conversation.findUnique({ where: { directKey } });
  if (existing) {
    return { response: { conversation: await toDtoForUser(existing.id, userId) }, created: false };
  }

  const conversation = await prisma.conversation.create({
    data: {
      type: "direct",
      directKey,
      members: {
        create: [{ userId }, { userId: peerUserId }],
      },
    },
  });

  return { response: { conversation: await toDtoForUser(conversation.id, userId) }, created: true };
}

export { requireMembership };
