import { createServer } from "node:http";
import { createApp } from "./app";
import { config } from "./config";
import { pingDatabase, prisma } from "./db";
import { connectRedis, pingRedis, redis } from "./redis";
import { attachSocketServer, closeSocketServer } from "./ws/socket";
import type { ChatServer } from "./ws/broadcast";
import { warmTranscriptionService } from "./services/transcription.service";

async function main() {
  await prisma.$connect();
  await pingDatabase();
  await connectRedis();
  await pingRedis();

  const app = createApp();
  const httpServer = createServer(app);
  const io: ChatServer = await attachSocketServer(httpServer);

  httpServer.listen(config.port, () => {
    console.log(`chat-mvp server listening on http://localhost:${config.port}`);
    void warmTranscriptionService()
      .then(() => {
        console.log("call transcription model ready");
      })
      .catch((error: unknown) => {
        console.error("call transcription model failed to load", error instanceof Error ? error.message : error);
      });
  });

  const shutdown = async () => {
    await closeSocketServer(io);
    httpServer.close();
    await prisma.$disconnect();
    if (redis.isOpen) {
      await redis.quit();
    }
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown();
  });
  process.on("SIGTERM", () => {
    void shutdown();
  });
}

main().catch(async (error) => {
  console.error("Failed to start server", error);
  await prisma.$disconnect();
  if (redis.isOpen) {
    await redis.quit();
  }
  process.exit(1);
});
