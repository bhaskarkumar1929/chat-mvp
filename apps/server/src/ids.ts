import { v7 as uuidv7 } from "uuid";

export function createMessageId(): string {
  return uuidv7();
}

export function directConversationKey(userA: string, userB: string): string {
  return [userA, userB].sort().join(":");
}
