import { Router, type Router as ExpressRouter } from "express";
import { requireAuth, type AuthenticatedRequest } from "../auth/middleware";
import { searchUsers } from "../services/user.service";

export const usersRouter: ExpressRouter = Router();

usersRouter.get("/api/v1/users", requireAuth, async (req, res, next) => {
  try {
    const query = typeof req.query.q === "string" ? req.query.q : "";
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : 20;
    const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
    const result = await searchUsers({
      callerId: (req as AuthenticatedRequest).userId,
      query,
      limit: Number.isFinite(limit) ? limit : 20,
      cursor,
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
});
