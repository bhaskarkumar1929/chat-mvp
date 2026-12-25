import { ApiErrorCode } from "@chat-mvp/shared";
import { HttpError } from "../http/errors";

export async function storeMedia(_input: {
  ownerId: string;
  mimeType: string;
  bytes: Buffer;
}): Promise<{ url: string }> {
  throw new HttpError(501, ApiErrorCode.NOT_IMPLEMENTED, "Media storage is not implemented");
}
