import type { SyncResponse } from '@chat-mvp/shared';

import { apiRequest } from '@/api/client';

export function syncSince(since?: string | null): Promise<SyncResponse> {
  const params = new URLSearchParams();
  if (since) {
    params.set('since', since);
  }
  const query = params.toString();
  return apiRequest<SyncResponse>(`/api/v1/sync${query ? `?${query}` : ''}`);
}
