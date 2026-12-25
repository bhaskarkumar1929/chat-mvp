export type MessageStatus = "sent" | "delivered" | "read";

export type MessageDto = {
  id: string;
  clientId: string;
  conversationId: string;
  senderId: string;
  type: "text";
  body: string;
  originalText: string;
  sourceLanguage: string;
  translatedText: string | null;
  displayLanguage: string;
  createdAt: string;
  editedAt: string | null;
  status: MessageStatus;
};

export type EditMessageRequest = {
  body: string;
};

export type EditMessageResponse = {
  message: MessageDto;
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
