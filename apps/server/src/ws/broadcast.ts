import { userRoom } from "@chat-mvp/shared";
import type { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "@chat-mvp/shared";
import { viewerMessagePayloads } from "../services/message.service";

export type ChatServer = Server<ClientToServerEvents, ServerToClientEvents>;

let io: ChatServer | null = null;

export function setSocketServer(server: ChatServer | null): void {
  io = server;
}

export function getSocketServer(): ChatServer | null {
  return io;
}

export async function broadcastMessageNew(messageId: string): Promise<void> {
  const payloads = await viewerMessagePayloads(messageId);
  for (const payload of payloads) {
    io?.to(userRoom(payload.userId)).emit("message:new", { message: payload.message });
  }
}

export async function broadcastMessageUpdated(messageId: string): Promise<void> {
  const payloads = await viewerMessagePayloads(messageId);
  for (const payload of payloads) {
    io?.to(userRoom(payload.userId)).emit("message:updated", { message: payload.message });
  }
}
