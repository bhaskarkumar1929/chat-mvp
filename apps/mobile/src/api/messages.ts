import type { EditMessageResponse, MessageHistoryResponse, SendMessageResponse } from '@chat-mvp/shared';

import { apiRequest } from '@/api/client';

export function listMessages(
  conversationId: string,
  options: { limit?: number; before?: string; after?: string } = {},
): Promise<MessageHistoryResponse> {
  const params = new URLSearchParams({
    limit: String(options.limit ?? (options.after ? 100 : 30)),
  });
  if (options.before) {
    params.set('before', options.before);
  }
  if (options.after) {
    params.set('after', options.after);
  }
  return apiRequest<MessageHistoryResponse>(`/api/v1/conversations/${conversationId}/messages?${params.toString()}`);
}

export function sendMessage(
  conversationId: string,
  clientId: string,
  body: string,
): Promise<SendMessageResponse> {
  return apiRequest<SendMessageResponse>(`/api/v1/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: { clientId, body },
  });
}

export function editMessage(conversationId: string, messageId: string, body: string): Promise<EditMessageResponse> {
  return apiRequest<EditMessageResponse>(`/api/v1/conversations/${conversationId}/messages/${messageId}`, {
    method: 'PATCH',
    body: { body },
  });
}
