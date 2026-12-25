import { LANGUAGES } from "@chat-mvp/shared";
import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../auth/middleware";
import { validateBody } from "../http/validate";
import { searchUsers, updateLanguagePreferences } from "../services/user.service";

const languagePreferencesSchema = z.object({
  preferredLanguages: z.array(z.string().min(2).max(8)).length(1),
  activeLanguage: z.string().min(2).max(8),
});

export const usersRouter: ExpressRouter = Router();

usersRouter.get("/api/v1/languages", requireAuth, (_req, res) => {
  res.json({ items: LANGUAGES });
});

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

usersRouter.patch(
  "/api/v1/users/me",
  requireAuth,
  validateBody(languagePreferencesSchema),
  async (req, res, next) => {
    try {
      const result = await updateLanguagePreferences({
        userId: (req as AuthenticatedRequest).userId,
        preferredLanguages: req.body.preferredLanguages,
        activeLanguage: req.body.activeLanguage,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);
