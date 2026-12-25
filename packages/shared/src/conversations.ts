import type { MessageDto } from "./messages";
import type { PresenceDto, UserDto } from "./users";

export type ConversationDto = {
  id: string;
  type: "direct";
  peer: UserDto;
  presence: PresenceDto;
  lastMessage: MessageDto | null;
  unreadCount: number;
  updatedAt: string;
};

export type ConversationListResponse = {
  items: ConversationDto[];
};

export type CreateConversationRequest = {
  peerUserId: string;
};

export type ConversationResponse = {
  conversation: ConversationDto;
};
