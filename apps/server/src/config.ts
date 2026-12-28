import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config();

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? "*",
  databaseUrl: required("DATABASE_URL", "postgresql://chat:chat@localhost:5432/chat"),
  redisUrl: required("REDIS_URL", "redis://localhost:6379"),
  jwtAccessSecret: required("JWT_ACCESS_SECRET", "change-me"),
  jwtRefreshSecret: required("JWT_REFRESH_SECRET", "change-me"),
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL ?? "15m",
  refreshTokenTtlDays: 30,
  translationProvider: process.env.TRANSLATION_PROVIDER ?? "google",
  translationApiUrl: process.env.TRANSLATION_API_URL ?? "",
  translationApiKey: process.env.TRANSLATION_API_KEY ?? "",
  speechProvider: process.env.SPEECH_PROVIDER ?? "translate",
  speechApiKey: process.env.SPEECH_API_KEY ?? process.env.TRANSLATION_API_KEY ?? "",
  speechTtsUrl: process.env.SPEECH_TTS_URL ?? "https://texttospeech.googleapis.com/v1/text:synthesize",
  webrtcStunUrls: (process.env.WEBRTC_STUN_URLS ?? "stun:stun.l.google.com:19302")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
  webrtcTurnUrl: process.env.WEBRTC_TURN_URL ?? "",
  webrtcTurnUsername: process.env.WEBRTC_TURN_USERNAME ?? "",
  webrtcTurnCredential: process.env.WEBRTC_TURN_CREDENTIAL ?? "",
};
