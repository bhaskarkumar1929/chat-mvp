import type { NextFunction, Request, Response } from "express";
import { ApiErrorCode } from "@chat-mvp/shared";
import { HttpError } from "../http/errors";
import { verifyAccessToken } from "./tokens";

export type AuthenticatedRequest = Request & {
  userId: string;
  userEmail: string;
};

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.header("authorization");
  if (!header?.startsWith("Bearer ")) {
    next(new HttpError(401, ApiErrorCode.UNAUTHORIZED, "Missing access token"));
    return;
  }

  try {
    const payload = verifyAccessToken(header.slice("Bearer ".length));
    (req as AuthenticatedRequest).userId = payload.sub;
    (req as AuthenticatedRequest).userEmail = payload.email;
    next();
  } catch {
    next(new HttpError(401, ApiErrorCode.UNAUTHORIZED, "Invalid or expired access token"));
  }
}
