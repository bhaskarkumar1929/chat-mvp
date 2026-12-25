export type UserDto = {
  id: string;
  email: string;
  displayName: string;
  lastSeenAt: string | null;
  preferredLanguages: string[];
  activeLanguage: string;
};

export type UpdateLanguagePreferencesRequest = {
  preferredLanguages: string[];
  activeLanguage: string;
};

export type UpdateLanguagePreferencesResponse = {
  user: UserDto;
};

export type PresenceDto = {
  userId: string;
  status: "online" | "offline";
  lastSeenAt: string | null;
};

export type UserSearchResponse = {
  items: UserDto[];
  nextCursor: string | null;
};
