import type { ConversationReadBroadcastPayload, MessageStatus, MessageStatusPayload } from "@chat-mvp/shared";
import { ApiErrorCode } from "@chat-mvp/shared";
import { prisma } from "../db";
import { HttpError } from "../http/errors";
import { requireMembership } from "./conversation.service";

const STATUS_RANK: Record<MessageStatus, number> = {
  sent: 0,
  delivered: 1,
  read: 2,
};

function canAdvance(current: string, next: MessageStatus): boolean {
  const currentRank = STATUS_RANK[current as MessageStatus] ?? -1;
  return STATUS_RANK[next] > currentRank;
}

export async function markDelivered(params: {
  userId: string;
  conversationId: string;
  messageIds: string[];
}): Promise<MessageStatusPayload[]> {
  await requireMembership(params.conversationId, params.userId);

  const receipts = await prisma.messageReceipt.findMany({
    where: {
      userId: params.userId,
      messageId: { in: params.messageIds },
      message: { conversationId: params.conversationId, senderId: { not: params.userId } },
    },
    include: { message: true },
  });

  const updates: MessageStatusPayload[] = [];
  const now = new Date();

  for (const receipt of receipts) {
    if (!canAdvance(receipt.status, "delivered")) {
      continue;
    }
    await prisma.messageReceipt.update({
      where: { messageId_userId: { messageId: receipt.messageId, userId: params.userId } },
      data: { status: "delivered", deliveredAt: receipt.deliveredAt ?? now },
    });
    updates.push({
      conversationId: params.conversationId,
      messageId: receipt.messageId,
      clientId: receipt.message.clientId,
      status: "delivered",
      at: now.toISOString(),
    });
  }

  return updates;
}

export async function markConversationRead(params: {
  userId: string;
  conversationId: string;
  lastReadMessageId: string;
}): Promise<{
  statuses: MessageStatusPayload[];
  broadcast: ConversationReadBroadcastPayload;
  senderIds: string[];
  peerUserId: string | null;
}> {
  await requireMembership(params.conversationId, params.userId);

  const cursor = await prisma.message.findUnique({ where: { id: params.lastReadMessageId } });
  if (!cursor || cursor.conversationId !== params.conversationId) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Invalid lastReadMessageId");
  }

  const unread = await prisma.message.findMany({
    where: {
      conversationId: params.conversationId,
      senderId: { not: params.userId },
      OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lte: cursor.id } }],
      receipts: { some: { userId: params.userId, status: { not: "read" } } },
    },
    include: { receipts: { where: { userId: params.userId } } },
  });

  const now = new Date();
  const statuses: MessageStatusPayload[] = [];
  const senderIds = new Set<string>();

  for (const message of unread) {
    const receipt = message.receipts[0];
    if (!receipt || !canAdvance(receipt.status, "read")) {
      continue;
    }
    await prisma.messageReceipt.update({
      where: { messageId_userId: { messageId: message.id, userId: params.userId } },
      data: {
        status: "read",
        deliveredAt: receipt.deliveredAt ?? now,
        readAt: now,
      },
    });
    statuses.push({
      conversationId: params.conversationId,
      messageId: message.id,
      clientId: message.clientId,
      status: "read",
      at: now.toISOString(),
    });
    senderIds.add(message.senderId);
  }

  await prisma.conversationMember.update({
    where: { conversationId_userId: { conversationId: params.conversationId, userId: params.userId } },
    data: { lastReadMessageId: cursor.id, lastReadAt: now },
  });

  const peer = await prisma.conversationMember.findFirst({
    where: { conversationId: params.conversationId, userId: { not: params.userId } },
    select: { userId: true },
  });

  return {
    statuses,
    senderIds: [...senderIds],
    peerUserId: peer?.userId ?? null,
    broadcast: {
      conversationId: params.conversationId,
      readerId: params.userId,
      lastReadMessageId: cursor.id,
      lastReadAt: now.toISOString(),
    },
  };
}

export async function receiptSenderId(messageId: string): Promise<string | null> {
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { senderId: true },
  });
  return message?.senderId ?? null;
}
