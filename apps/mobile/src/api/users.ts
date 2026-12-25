import type { UpdateLanguagePreferencesResponse, UserSearchResponse } from '@chat-mvp/shared';

import { apiRequest } from '@/api/client';

export function searchUsers(query: string, limit = 20): Promise<UserSearchResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (query.trim()) {
    params.set('q', query.trim());
  }
  return apiRequest<UserSearchResponse>(`/api/v1/users?${params.toString()}`);
}

export function updateLanguagePreferences(
  preferredLanguages: string[],
  activeLanguage: string,
): Promise<UpdateLanguagePreferencesResponse> {
  return apiRequest<UpdateLanguagePreferencesResponse>('/api/v1/users/me', {
    method: 'PATCH',
    body: { preferredLanguages, activeLanguage },
  });
}
