export type MessageStatus = "sent" | "delivered" | "read";

export type MessageDto = {
  id: string;
  clientId: string;
  conversationId: string;
  senderId: string;
  type: "text";
  body: string;
  createdAt: string;
  status: MessageStatus;
};

export type SendMessageRequest = {
  clientId: string;
  body: string;
};

export type MessageHistoryResponse = {
  items: MessageDto[];
  nextBefore: string | null;
  nextAfter?: string | null;
};

export type SendMessageResponse = {
  message: MessageDto;
};
