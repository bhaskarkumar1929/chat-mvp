import type { ConversationListResponse, ConversationResponse } from '@chat-mvp/shared';

import { apiRequest } from '@/api/client';

export function listConversations(): Promise<ConversationListResponse> {
  return apiRequest<ConversationListResponse>('/api/v1/conversations');
}

export function getConversation(conversationId: string): Promise<ConversationResponse> {
  return apiRequest<ConversationResponse>(`/api/v1/conversations/${conversationId}`);
}

export async function openDirectConversation(peerUserId: string): Promise<ConversationResponse> {
  return apiRequest<ConversationResponse>('/api/v1/conversations', {
    method: 'POST',
    body: { peerUserId },
  });
}
