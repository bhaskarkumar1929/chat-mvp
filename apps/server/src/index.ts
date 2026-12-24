import { createApp } from "./app";
import { config } from "./config";
import { pingDatabase, prisma } from "./db";
import { connectRedis, pingRedis, redis } from "./redis";

async function main() {
  await prisma.$connect();
  await pingDatabase();
  await connectRedis();
  await pingRedis();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`chat-mvp server listening on http://localhost:${config.port}`);
  });

  const shutdown = async () => {
    server.close();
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
