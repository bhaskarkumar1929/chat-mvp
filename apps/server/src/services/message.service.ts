import type { MessageHistoryResponse, SendMessageResponse } from "@chat-mvp/shared";
import { ApiErrorCode } from "@chat-mvp/shared";
import { prisma } from "../db";
import { HttpError } from "../http/errors";
import { createMessageId } from "../ids";
import { receiptStatus, toMessageDto } from "../mappers";
import { requireMembership } from "./conversation.service";

async function statusForViewer(messageId: string, senderId: string, viewerId: string) {
  const receipts = await prisma.messageReceipt.findMany({ where: { messageId } });
  if (senderId === viewerId) {
    return receiptStatus(receipts[0], "sent");
  }
  return receiptStatus(receipts.find((receipt) => receipt.userId === viewerId), "sent");
}

export async function listMessages(params: {
  conversationId: string;
  userId: string;
  limit: number;
  before?: string;
}): Promise<MessageHistoryResponse> {
  await requireMembership(params.conversationId, params.userId);
  const take = Math.min(Math.max(params.limit, 1), 100);

  let beforeCreatedAt: Date | undefined;
  let beforeId: string | undefined;
  if (params.before) {
    const cursor = await prisma.message.findUnique({ where: { id: params.before } });
    if (!cursor || cursor.conversationId !== params.conversationId) {
      throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Invalid before cursor");
    }
    beforeCreatedAt = cursor.createdAt;
    beforeId = cursor.id;
  }

  const rows = await prisma.message.findMany({
    where: {
      conversationId: params.conversationId,
      ...(beforeCreatedAt && beforeId
        ? {
            OR: [
              { createdAt: { lt: beforeCreatedAt } },
              { createdAt: beforeCreatedAt, id: { lt: beforeId } },
            ],
          }
        : {}),
    },
    include: { receipts: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
  });

  const page = rows.slice(0, take);
  const items = await Promise.all(
    page
      .slice()
      .reverse()
      .map(async (message) => toMessageDto(message, await statusForViewer(message.id, message.senderId, params.userId))),
  );

  return {
    items,
    nextBefore: rows.length > take ? page[page.length - 1]?.id ?? null : null,
  };
}

export async function sendMessage(params: {
  conversationId: string;
  senderId: string;
  clientId: string;
  body: string;
}): Promise<SendMessageResponse> {
  await requireMembership(params.conversationId, params.senderId);

  const existing = await prisma.message.findUnique({
    where: { senderId_clientId: { senderId: params.senderId, clientId: params.clientId } },
    include: { receipts: true },
  });
  if (existing) {
    return { message: toMessageDto(existing, receiptStatus(existing.receipts[0], "sent")) };
  }

  const members = await prisma.conversationMember.findMany({
    where: { conversationId: params.conversationId },
  });
  const recipients = members.filter((member) => member.userId !== params.senderId);
  if (recipients.length === 0) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Conversation has no recipient");
  }

  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: {
        id: createMessageId(),
        conversationId: params.conversationId,
        senderId: params.senderId,
        clientId: params.clientId,
        type: "text",
        body: params.body.trim(),
      },
    });

    await tx.messageReceipt.createMany({
      data: recipients.map((recipient) => ({
        messageId: created.id,
        userId: recipient.userId,
        status: "sent",
      })),
    });

    await tx.conversation.update({
      where: { id: params.conversationId },
      data: {
        lastMessageId: created.id,
        lastMessageAt: created.createdAt,
      },
    });

    return created;
  });

  return { message: toMessageDto(message, "sent") };
}
