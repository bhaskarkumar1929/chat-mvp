import { conversationRoom, userRoom } from "@chat-mvp/shared";
import type { Server, Socket } from "socket.io";
import { prisma } from "../db";

export async function joinUserRooms(socket: Socket, userId: string): Promise<void> {
  await socket.join(userRoom(userId));
  const memberships = await prisma.conversationMember.findMany({
    where: { userId },
    select: { conversationId: true },
  });
  await Promise.all(memberships.map((membership) => socket.join(conversationRoom(membership.conversationId))));
}

export async function joinConversationMembers(io: Server | null, conversationId: string): Promise<void> {
  if (!io) {
    return;
  }

  const members = await prisma.conversationMember.findMany({
    where: { conversationId },
    select: { userId: true },
  });

  for (const member of members) {
    io.in(userRoom(member.userId)).socketsJoin(conversationRoom(conversationId));
  }
}
