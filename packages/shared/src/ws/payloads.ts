import { z } from "zod";

export const messageStatusSchema = z.enum(["sent", "delivered", "read"]);

export const messageDtoSchema = z.object({
  id: z.string().uuid(),
  clientId: z.string().uuid(),
  conversationId: z.string().uuid(),
  senderId: z.string().uuid(),
  type: z.literal("text"),
  body: z.string(),
  createdAt: z.string(),
  status: messageStatusSchema,
});

export const messageSendPayloadSchema = z.object({
  clientId: z.string().uuid(),
  conversationId: z.string().uuid(),
  body: z.string().min(1).max(4000),
});

export const messageAckPayloadSchema = z.object({
  clientId: z.string().uuid(),
  message: messageDtoSchema,
});

export const messageNewPayloadSchema = z.object({
  message: messageDtoSchema,
});

export const socketErrorPayloadSchema = z.object({
  code: z.string(),
  message: z.string(),
  clientId: z.string().uuid().optional(),
});

export const socketHandshakeAuthSchema = z.object({
  token: z.string().min(1),
});

export type MessageSendPayload = z.infer<typeof messageSendPayloadSchema>;
export type MessageAckPayload = z.infer<typeof messageAckPayloadSchema>;
export type MessageNewPayload = z.infer<typeof messageNewPayloadSchema>;
export type SocketErrorPayload = z.infer<typeof socketErrorPayloadSchema>;
export type SocketHandshakeAuth = z.infer<typeof socketHandshakeAuthSchema>;

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function conversationRoom(conversationId: string): string {
  return `conversation:${conversationId}`;
}
