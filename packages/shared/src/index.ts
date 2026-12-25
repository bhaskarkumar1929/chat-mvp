export const SHARED_PACKAGE_NAME = "@chat-mvp/shared";

export type HealthResponse = {
  ok: true;
};

export * from "./auth";
export * from "./conversations";
export * from "./errors";
export * from "./languages";
export * from "./messages";
export * from "./pagination";
export * from "./users";
export * from "./ws";
