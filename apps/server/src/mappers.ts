import type { ConversationDto, MessageDto, MessageStatus, PresenceDto, UserDto } from "@chat-mvp/shared";
import { DEFAULT_LANGUAGE } from "@chat-mvp/shared";
import type { Conversation, Message, MessageReceipt, User } from "@prisma/client";

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
    preferredLanguages: [user.activeLanguage || DEFAULT_LANGUAGE],
    activeLanguage: user.activeLanguage || DEFAULT_LANGUAGE,
  };
}

export function parseTranslations(value: Message["translations"]): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return Object.fromEntries(entries);
}

export function toMessageDto(
  message: Message,
  status: MessageStatus,
  viewer?: { id: string; activeLanguage: string },
): MessageDto {
  const originalText = message.body;
  const sourceLanguage = message.sourceLanguage || DEFAULT_LANGUAGE;
  const translations = parseTranslations(message.translations);
  const displayLanguage = viewer?.activeLanguage || DEFAULT_LANGUAGE;
  const isSender = viewer?.id === message.senderId;
  const translatedText =
    !isSender && displayLanguage !== sourceLanguage ? translations[displayLanguage] ?? null : null;

  return {
    id: message.id,
    clientId: message.clientId,
    conversationId: message.conversationId,
    senderId: message.senderId,
    type: "text",
    body: translatedText ?? originalText,
    originalText,
    sourceLanguage,
    translatedText,
    displayLanguage: isSender ? sourceLanguage : displayLanguage,
    createdAt: message.createdAt.toISOString(),
    editedAt: message.editedAt?.toISOString() ?? null,
    status,
  };
}

export function receiptStatus(receipt: MessageReceipt | undefined, fallback: MessageStatus = "sent"): MessageStatus {
  if (receipt?.status === "delivered" || receipt?.status === "read" || receipt?.status === "sent") {
    return receipt.status;
  }
  return fallback;
}

export function toConversationDto(params: {
  conversation: Conversation;
  peer: User;
  lastMessage: Message | null;
  lastMessageStatus: MessageStatus;
  unreadCount: number;
  presence: PresenceDto;
  viewer: { id: string; activeLanguage: string };
}): ConversationDto {
  return {
    id: params.conversation.id,
    type: "direct",
    peer: toUserDto(params.peer),
    presence: params.presence,
    lastMessage: params.lastMessage
      ? toMessageDto(params.lastMessage, params.lastMessageStatus, params.viewer)
      : null,
    unreadCount: params.unreadCount,
    updatedAt: params.conversation.updatedAt.toISOString(),
  };
}
