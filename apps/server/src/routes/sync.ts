import { Router, type Router as ExpressRouter } from "express";
import { requireAuth, type AuthenticatedRequest } from "../auth/middleware";
import { syncSince } from "../services/sync.service";

export const syncRouter: ExpressRouter = Router();

syncRouter.get("/api/v1/sync", requireAuth, async (req, res, next) => {
  try {
    const since = typeof req.query.since === "string" ? req.query.since : undefined;
    const result = await syncSince((req as AuthenticatedRequest).userId, since);
    res.json(result);
  } catch (error) {
    next(error);
  }
});
