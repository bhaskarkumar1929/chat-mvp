import cors from "cors";
import express from "express";
import { config } from "./config";
import { healthRouter } from "./routes/health";

export function createApp() {
  const app = express();

  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json());
  app.use(healthRouter);

  app.get("/", (_req, res) => {
    res.json({ name: "chat-mvp-server", status: "ok" });
  });

  return app;
}
