import { createAdapter } from "@socket.io/redis-adapter";
import {
  socketHandshakeAuthSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from "@chat-mvp/shared";
import type { Server as HttpServer } from "node:http";
import { createClient } from "redis";
import { Server } from "socket.io";
import { verifyAccessToken } from "../auth/tokens";
import { config } from "../config";
import { setSocketServer, type ChatServer } from "./broadcast";
import { endCallsForDisconnectedUser } from "../services/call.service";
import { markOffline } from "../services/presence.service";
import { onSocketConnected, registerSocketHandlers } from "./handlers";
import { joinUserRooms } from "./rooms";

let pubClient: ReturnType<typeof createClient> | null = null;
let subClient: ReturnType<typeof createClient> | null = null;

export async function attachSocketServer(httpServer: HttpServer): Promise<ChatServer> {
  const io: ChatServer = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: config.corsOrigin },
    maxHttpBufferSize: 2_000_000,
  });

  pubClient = createClient({ url: config.redisUrl });
  subClient = pubClient.duplicate();
  await Promise.all([pubClient.connect(), subClient.connect()]);
  io.adapter(createAdapter(pubClient, subClient));

  io.use((socket, next) => {
    const parsed = socketHandshakeAuthSchema.safeParse(socket.handshake.auth);
    if (!parsed.success) {
      next(new Error("UNAUTHORIZED"));
      return;
    }

    try {
      const payload = verifyAccessToken(parsed.data.token);
      socket.data.userId = payload.sub;
      socket.data.email = payload.email;
      next();
    } catch {
      next(new Error("UNAUTHORIZED"));
    }
  });

  io.on("connection", (socket) => {
    const userId = socket.data.userId as string;
    void joinUserRooms(socket, userId)
      .then(() => onSocketConnected(socket))
      .then(() => {
        registerSocketHandlers(socket);
      });
    socket.on("disconnect", () => {
      void markOffline(userId);
      void endCallsForDisconnectedUser(userId);
    });
  });

  setSocketServer(io);
  return io;
}

export async function closeSocketServer(io: ChatServer | null): Promise<void> {
  if (io) {
    await io.close();
  }
  setSocketServer(null);
  if (pubClient?.isOpen) {
    await pubClient.quit();
  }
  if (subClient?.isOpen) {
    await subClient.quit();
  }
  pubClient = null;
  subClient = null;
}
