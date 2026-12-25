import type { MeResponse } from '@chat-mvp/shared';

import { apiRequest } from '@/api/client';

export function fetchMe(): Promise<MeResponse> {
  return apiRequest<MeResponse>('/api/v1/auth/me');
}
