import cors from "cors";
import express, { type Express } from "express";
import { config } from "./config";
import { errorHandler } from "./http/errors";
import { authRouter } from "./routes/auth";
import { callsRouter } from "./routes/calls";
import { conversationsRouter } from "./routes/conversations";
import { healthRouter } from "./routes/health";
import { syncRouter } from "./routes/sync";
import { usersRouter } from "./routes/users";

export function createApp(): Express {
  const app = express();

  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json());
  app.use(healthRouter);
  app.use(authRouter);
  app.use(usersRouter);
  app.use(conversationsRouter);
  app.use(callsRouter);
  app.use(syncRouter);

  app.get("/", (_req, res) => {
    res.json({ name: "chat-mvp-server", status: "ok" });
  });

  app.use(errorHandler);

  return app;
}
