import { createServer, type Server as HttpServer } from "node:http";
import { io as createClient, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@chat-mvp/shared";
import { createApp } from "../src/app";
import { connectRedis } from "../src/redis";
import { attachSocketServer, closeSocketServer } from "../src/ws/socket";
import type { ChatServer } from "../src/ws/broadcast";

export type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export async function startTestSocketServer(): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  await connectRedis();
  const app = createApp();
  const httpServer: HttpServer = createServer(app);
  const io: ChatServer = await attachSocketServer(httpServer);

  await new Promise<void>((resolve) => {
    httpServer.listen(0, "127.0.0.1", () => resolve());
  });

  const address = httpServer.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind test socket server");
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await closeSocketServer(io);
      if (!httpServer.listening) {
        return;
      }
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

export function connectTestSocket(url: string, token?: string): TestSocket {
  return createClient(url, {
    transports: ["websocket"],
    auth: token ? { token } : {},
    reconnection: false,
    forceNew: true,
  });
}

export async function waitForReady(socket: TestSocket): Promise<void> {
  await waitForEvent(socket, "connect");
  await new Promise((resolve) => setTimeout(resolve, 80));
}

export function waitForEvent<T>(socket: TestSocket, event: string, timeoutMs = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);

    function onEvent(payload: T) {
      clearTimeout(timer);
      resolve(payload);
    }

    socket.once(event, onEvent as never);
  });
}
