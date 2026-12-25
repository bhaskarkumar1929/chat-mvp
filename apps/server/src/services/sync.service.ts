import type { SyncResponse } from "@chat-mvp/shared";
import { ApiErrorCode } from "@chat-mvp/shared";
import { prisma } from "../db";
import { HttpError } from "../http/errors";
import { listConversations } from "./conversation.service";
import { toViewerMessageDto } from "./message.service";

function parseSince(since: string | undefined): Date | null {
  if (!since) {
    return null;
  }
  const parsed = new Date(since);
  if (Number.isNaN(parsed.getTime())) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Invalid since timestamp");
  }
  return parsed;
}

export async function syncSince(userId: string, sinceRaw: string | undefined): Promise<SyncResponse> {
  const serverTime = new Date();
  const since = parseSince(sinceRaw);
  const memberships = await prisma.conversationMember.findMany({
    where: { userId },
    select: { conversationId: true },
  });
  const conversationIds = memberships.map((membership) => membership.conversationId);

  const conversationList = await listConversations(userId);
  const conversations = since
    ? conversationList.items.filter((conversation) => {
        const updatedAt = new Date(conversation.updatedAt).getTime();
        const lastMessageAt = conversation.lastMessage ? new Date(conversation.lastMessage.createdAt).getTime() : 0;
        return updatedAt >= since.getTime() || lastMessageAt >= since.getTime();
      })
    : conversationList.items;

  const rows =
    conversationIds.length === 0
      ? []
      : await prisma.message.findMany({
          where: {
            conversationId: { in: conversationIds },
            ...(since
              ? {
                  OR: [
                    { createdAt: { gte: since } },
                    { editedAt: { gte: since } },
                    { receipts: { some: { updatedAt: { gte: since } } } },
                  ],
                }
              : {}),
          },
          include: { receipts: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });

  const messages = await Promise.all(rows.map((message) => toViewerMessageDto(message, userId)));

  return {
    serverTime: serverTime.toISOString(),
    conversations,
    messages,
  };
}
