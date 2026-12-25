import type { UserSearchResponse } from "@chat-mvp/shared";
import { prisma } from "../db";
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
