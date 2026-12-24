import { Router, type Router as ExpressRouter } from "express";
import type { HealthResponse } from "@chat-mvp/shared";

export const healthRouter: ExpressRouter = Router();

healthRouter.get("/health", (_req, res) => {
  const body: HealthResponse = { ok: true };
  res.json(body);
});
