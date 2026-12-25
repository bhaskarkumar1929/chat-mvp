import type { EditMessageResponse, MessageHistoryResponse, SendMessageResponse } from "@chat-mvp/shared";
import { ApiErrorCode, DEFAULT_LANGUAGE } from "@chat-mvp/shared";
import type { Message, User } from "@prisma/client";

import { prisma } from "../db";
import { HttpError } from "../http/errors";
import { createMessageId } from "../ids";
import { receiptStatus, toMessageDto } from "../mappers";
import { requireMembership } from "./conversation.service";
import { detectSourceLanguage } from "./language-detect";
import { ensureMessageTranslations } from "./message-translation";

async function statusForViewer(messageId: string, senderId: string, viewerId: string) {
  const receipts = await prisma.messageReceipt.findMany({ where: { messageId } });
  if (senderId === viewerId) {
    return receiptStatus(receipts[0], "sent");
  }
  return receiptStatus(receipts.find((receipt) => receipt.userId === viewerId), "sent");
}

async function viewerProfile(userId: string): Promise<Pick<User, "id" | "activeLanguage">> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, activeLanguage: true },
  });
  return user ?? { id: userId, activeLanguage: DEFAULT_LANGUAGE };
}

export async function toViewerMessageDto(
  message: Message,
  viewerId: string,
  status?: Parameters<typeof toMessageDto>[1],
) {
  const viewer = await viewerProfile(viewerId);
  const resolved =
    viewer.id === message.senderId
      ? message
      : await ensureMessageTranslations(message, [viewer.activeLanguage || DEFAULT_LANGUAGE]);
  return toMessageDto(
    resolved,
    status ?? (await statusForViewer(resolved.id, resolved.senderId, viewerId)),
    viewer,
  );
}

export async function listMessages(params: {
  conversationId: string;
  userId: string;
  limit: number;
  before?: string;
  after?: string;
}): Promise<MessageHistoryResponse> {
  await requireMembership(params.conversationId, params.userId);
  const take = Math.min(Math.max(params.limit, 1), 100);

  if (params.before && params.after) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Use either before or after, not both");
  }

  if (params.after) {
    const cursor = await prisma.message.findUnique({ where: { id: params.after } });
    if (!cursor || cursor.conversationId !== params.conversationId) {
      throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Invalid after cursor");
    }

    const rows = await prisma.message.findMany({
      where: {
        conversationId: params.conversationId,
        OR: [{ createdAt: { gt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { gt: cursor.id } }],
      },
      include: { receipts: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: take + 1,
    });

    const page = rows.slice(0, take);
    const items = await Promise.all(page.map((message) => toViewerMessageDto(message, params.userId)));
    return {
      items,
      nextBefore: null,
      nextAfter: rows.length > take ? page[page.length - 1]?.id ?? null : null,
    };
  }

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
  const items = await Promise.all(page.slice().reverse().map((message) => toViewerMessageDto(message, params.userId)));

  return {
    items,
    nextBefore: rows.length > take ? page[page.length - 1]?.id ?? null : null,
  };
}

async function recipientTargetLanguages(conversationId: string, senderId: string): Promise<string[]> {
  const members = await prisma.conversationMember.findMany({
    where: { conversationId, userId: { not: senderId } },
    include: { user: { select: { activeLanguage: true } } },
  });
  return members.map((member) => member.user.activeLanguage || DEFAULT_LANGUAGE);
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
    return { message: await toViewerMessageDto(existing, params.senderId, receiptStatus(existing.receipts[0], "sent")) };
  }

  const members = await prisma.conversationMember.findMany({
    where: { conversationId: params.conversationId },
  });
  const recipients = members.filter((member) => member.userId !== params.senderId);
  if (recipients.length === 0) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Conversation has no recipient");
  }

  const sender = await viewerProfile(params.senderId);
  const body = params.body.trim();
  const sourceLanguage = detectSourceLanguage(body, sender.activeLanguage);

  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: {
        id: createMessageId(),
        conversationId: params.conversationId,
        senderId: params.senderId,
        clientId: params.clientId,
        type: "text",
        body,
        sourceLanguage,
        translations: {},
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

  const translated = await ensureMessageTranslations(
    message,
    await recipientTargetLanguages(params.conversationId, params.senderId),
  );
  const receipts = await prisma.messageReceipt.findMany({ where: { messageId: translated.id } });
  return { message: await toViewerMessageDto(translated, params.senderId, receiptStatus(receipts[0], "sent")) };
}

export async function editMessage(params: {
  conversationId: string;
  messageId: string;
  senderId: string;
  body: string;
}): Promise<EditMessageResponse> {
  await requireMembership(params.conversationId, params.senderId);

  const existing = await prisma.message.findUnique({
    where: { id: params.messageId },
    include: { receipts: true },
  });
  if (!existing || existing.conversationId !== params.conversationId) {
    throw new HttpError(404, ApiErrorCode.NOT_FOUND, "Message not found");
  }
  if (existing.senderId !== params.senderId) {
    throw new HttpError(403, ApiErrorCode.FORBIDDEN, "You can only edit your own messages");
  }

  const body = params.body.trim();
  if (!body) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Message body is required");
  }

  const sender = await viewerProfile(params.senderId);
  const updated = await prisma.message.update({
    where: { id: existing.id },
    data: {
      body,
      sourceLanguage: detectSourceLanguage(body, sender.activeLanguage),
      translations: {},
      editedAt: new Date(),
    },
  });

  await prisma.conversation.update({
    where: { id: params.conversationId },
    data: { updatedAt: new Date() },
  });

  const translated = await ensureMessageTranslations(
    updated,
    await recipientTargetLanguages(params.conversationId, params.senderId),
  );

  return {
    message: await toViewerMessageDto(translated, params.senderId, receiptStatus(existing.receipts[0], "sent")),
  };
}

export async function viewerMessagePayloads(messageId: string): Promise<Array<{ userId: string; message: SendMessageResponse["message"] }>> {
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { receipts: true, conversation: { include: { members: true } } },
  });
  if (!message) {
    return [];
  }

  return Promise.all(
    message.conversation.members.map(async (member) => ({
      userId: member.userId,
      message: await toViewerMessageDto(message, member.userId),
    })),
  );
}
