import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../auth/middleware";
import { validateBody } from "../http/validate";
import { getMe, loginUser, logoutSession, refreshSession, registerUser } from "../services/auth.service";

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  displayName: z.string().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export const authRouter: ExpressRouter = Router();

authRouter.post("/api/v1/auth/register", validateBody(registerSchema), async (req, res, next) => {
  try {
    const result = await registerUser(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post("/api/v1/auth/login", validateBody(loginSchema), async (req, res, next) => {
  try {
    const result = await loginUser(req.body);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post("/api/v1/auth/refresh", validateBody(refreshSchema), async (req, res, next) => {
  try {
    const result = await refreshSession(req.body.refreshToken);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post("/api/v1/auth/logout", validateBody(refreshSchema), async (req, res, next) => {
  try {
    await logoutSession(req.body.refreshToken);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

authRouter.get("/api/v1/auth/me", requireAuth, async (req, res, next) => {
  try {
    const result = await getMe((req as AuthenticatedRequest).userId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});
