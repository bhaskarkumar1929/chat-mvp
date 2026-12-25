import type { UpdateLanguagePreferencesResponse, UserSearchResponse } from "@chat-mvp/shared";
import {
  ApiErrorCode,
  DEFAULT_LANGUAGE,
  MAX_PREFERRED_LANGUAGES,
  isSupportedLanguage,
} from "@chat-mvp/shared";
import { prisma } from "../db";
import { HttpError } from "../http/errors";
import { toUserDto } from "../mappers";

export async function searchUsers(params: {
  callerId: string;
  query: string;
  limit: number;
  cursor?: string;
}): Promise<UserSearchResponse> {
  const take = Math.min(Math.max(params.limit, 1), 50);
  const users = await prisma.user.findMany({
    where: {
      id: {
        not: params.callerId,
        ...(params.cursor ? { gt: params.cursor } : {}),
      },
      OR: params.query
        ? [
            { email: { contains: params.query, mode: "insensitive" } },
            { displayName: { contains: params.query, mode: "insensitive" } },
          ]
        : undefined,
    },
    orderBy: { id: "asc" },
    take: take + 1,
  });

  const page = users.slice(0, take);
  return {
    items: page.map(toUserDto),
    nextCursor: users.length > take ? page[page.length - 1]?.id ?? null : null,
  };
}

export async function updateLanguagePreferences(params: {
  userId: string;
  preferredLanguages: string[];
  activeLanguage: string;
}): Promise<UpdateLanguagePreferencesResponse> {
  const preferredLanguages = [...new Set(params.preferredLanguages.map((code) => code.trim().toLowerCase()))];
  if (preferredLanguages.length !== MAX_PREFERRED_LANGUAGES) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Choose only one language");
  }
  if (preferredLanguages.some((code) => !isSupportedLanguage(code))) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Preferred languages must be from the supported list");
  }

  const activeLanguage = params.activeLanguage.trim().toLowerCase() || DEFAULT_LANGUAGE;
  if (!preferredLanguages.includes(activeLanguage)) {
    throw new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Active language must be one of the preferred languages");
  }

  const user = await prisma.user.update({
    where: { id: params.userId },
    data: { preferredLanguages, activeLanguage },
  });
  return { user: toUserDto(user) };
}
