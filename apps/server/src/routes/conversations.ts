import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../auth/middleware";
import { validateBody } from "../http/validate";
import {
  getConversation,
  getOrCreateDirectConversation,
  listConversations,
} from "../services/conversation.service";
import { editMessage, listMessages, sendMessage } from "../services/message.service";
import { broadcastMessageNew, broadcastMessageUpdated, getSocketServer } from "../ws/broadcast";
import { joinConversationMembers } from "../ws/rooms";

const createConversationSchema = z.object({
  peerUserId: z.string().uuid(),
});

const sendMessageSchema = z.object({
  clientId: z.string().uuid(),
  body: z.string().min(1).max(4000),
});

const editMessageSchema = z.object({
  body: z.string().min(1).max(4000),
});

function routeParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export const conversationsRouter: ExpressRouter = Router();

conversationsRouter.get("/api/v1/conversations", requireAuth, async (req, res, next) => {
  try {
    const result = await listConversations((req as AuthenticatedRequest).userId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

conversationsRouter.post(
  "/api/v1/conversations",
  requireAuth,
  validateBody(createConversationSchema),
  async (req, res, next) => {
    try {
      const result = await getOrCreateDirectConversation(
        (req as AuthenticatedRequest).userId,
        req.body.peerUserId,
      );
      if (result.created) {
        await joinConversationMembers(getSocketServer(), result.response.conversation.id);
      }
      res.status(result.created ? 201 : 200).json(result.response);
    } catch (error) {
      next(error);
    }
  },
);

conversationsRouter.get("/api/v1/conversations/:conversationId", requireAuth, async (req, res, next) => {
  try {
    const result = await getConversation(routeParam(req.params.conversationId), (req as AuthenticatedRequest).userId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

conversationsRouter.get("/api/v1/conversations/:conversationId/messages", requireAuth, async (req, res, next) => {
  try {
    const after = typeof req.query.after === "string" ? req.query.after : undefined;
    const defaultLimit = after ? 100 : 30;
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : defaultLimit;
    const before = typeof req.query.before === "string" ? req.query.before : undefined;
    const result = await listMessages({
      conversationId: routeParam(req.params.conversationId),
      userId: (req as AuthenticatedRequest).userId,
      limit: Number.isFinite(limit) ? limit : defaultLimit,
      before,
      after,
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

conversationsRouter.post(
  "/api/v1/conversations/:conversationId/messages",
  requireAuth,
  validateBody(sendMessageSchema),
  async (req, res, next) => {
    try {
      const result = await sendMessage({
        conversationId: routeParam(req.params.conversationId),
        senderId: (req as AuthenticatedRequest).userId,
        clientId: req.body.clientId,
        body: req.body.body,
      });
      await broadcastMessageNew(result.message.id);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

conversationsRouter.patch(
  "/api/v1/conversations/:conversationId/messages/:messageId",
  requireAuth,
  validateBody(editMessageSchema),
  async (req, res, next) => {
    try {
      const result = await editMessage({
        conversationId: routeParam(req.params.conversationId),
        messageId: routeParam(req.params.messageId),
        senderId: (req as AuthenticatedRequest).userId,
        body: req.body.body,
      });
      await broadcastMessageUpdated(result.message.id);
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);
