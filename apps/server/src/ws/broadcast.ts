import type { MessageDto } from "@chat-mvp/shared";
import { conversationRoom } from "@chat-mvp/shared";
import type { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "@chat-mvp/shared";

export type ChatServer = Server<ClientToServerEvents, ServerToClientEvents>;

let io: ChatServer | null = null;

export function setSocketServer(server: ChatServer | null): void {
  io = server;
}

export function getSocketServer(): ChatServer | null {
  return io;
}

export function broadcastMessageNew(message: MessageDto): void {
  io?.to(conversationRoom(message.conversationId)).emit("message:new", { message });
}

export function broadcastMessageUpdated(message: MessageDto): void {
  io?.to(conversationRoom(message.conversationId)).emit("message:updated", { message });
}
