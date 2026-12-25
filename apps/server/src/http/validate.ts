import type { NextFunction, Request, Response } from "express";
import { ApiErrorCode } from "@chat-mvp/shared";
import { ZodError, type ZodType } from "zod";
import { HttpError } from "./errors";

export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        next(new HttpError(400, ApiErrorCode.VALIDATION_ERROR, "Invalid request body", error.flatten()));
        return;
      }
      next(error);
    }
  };
}
