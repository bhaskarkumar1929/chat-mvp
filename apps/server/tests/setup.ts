import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://chat:chat@localhost:5432/chat_test";
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET ?? "test-access-secret";
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? "test-refresh-secret";
process.env.REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
process.env.TRANSLATION_PROVIDER = "none";
