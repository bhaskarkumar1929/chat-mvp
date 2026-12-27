import { Router, type Router as ExpressRouter } from "express";
import { requireAuth } from "../auth/middleware";
import { getIceServers } from "../services/call.service";

export const callsRouter: ExpressRouter = Router();

callsRouter.get("/api/v1/calls/ice", requireAuth, (_req, res) => {
  res.json({ iceServers: getIceServers() });
});
