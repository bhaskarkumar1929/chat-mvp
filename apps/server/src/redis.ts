import { createClient, type RedisClientType } from "redis";
import { config } from "./config";

export const redis: RedisClientType = createClient({ url: config.redisUrl });

export async function connectRedis(): Promise<void> {
  if (!redis.isOpen) {
    await redis.connect();
  }
}

export async function pingRedis(): Promise<void> {
  const reply = await redis.ping();
  if (reply !== "PONG") {
    throw new Error(`Unexpected Redis ping reply: ${reply}`);
  }
}
