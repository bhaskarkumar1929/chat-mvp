import type { ConversationDto, MessageDto, MessageStatus, PresenceDto, UserDto } from "@chat-mvp/shared";
import type { Conversation, Message, MessageReceipt, User } from "@prisma/client";

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
  };
}

export function toMessageDto(message: Message, status: MessageStatus): MessageDto {
  return {
    id: message.id,
    clientId: message.clientId,
    conversationId: message.conversationId,
    senderId: message.senderId,
    type: "text",
    body: message.body,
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
}): ConversationDto {
  return {
    id: params.conversation.id,
    type: "direct",
    peer: toUserDto(params.peer),
    presence: params.presence,
    lastMessage: params.lastMessage ? toMessageDto(params.lastMessage, params.lastMessageStatus) : null,
    unreadCount: params.unreadCount,
    updatedAt: params.conversation.updatedAt.toISOString(),
  };
}
