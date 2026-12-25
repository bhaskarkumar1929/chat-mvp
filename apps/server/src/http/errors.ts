import type { NextFunction, Request, Response } from "express";
import { ApiErrorCode, type ApiError } from "@chat-mvp/shared";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export function sendError(res: Response, status: number, code: string, message: string, details?: unknown) {
  const body: ApiError = { error: { code, message, details } };
  res.status(status).json(body);
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    sendError(res, err.status, err.code, err.message, err.details);
    return;
  }

  console.error(err);
  sendError(res, 500, ApiErrorCode.INTERNAL_ERROR, "Internal server error");
}
