import type { IceServersResponse } from '@chat-mvp/shared';

import { apiRequest } from '@/api/client';

export function getIceServers(): Promise<IceServersResponse> {
  return apiRequest<IceServersResponse>('/api/v1/calls/ice');
}
