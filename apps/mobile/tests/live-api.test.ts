import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { listConversations, openDirectConversation } from '../src/api/conversations';
import { listMessages, sendMessage } from '../src/api/messages';
import { searchUsers } from '../src/api/users';
import { login } from '../src/auth/session';
import { mergeOlderPage, replaceWithLatestPage } from '../src/chat/history';
import { assertApiHealthy, prepareClientTests } from './helpers';

describe('live API client flows', () => {
  beforeAll(async () => {
    await assertApiHealthy();
  });

  beforeEach(async () => {
    await prepareClientTests();
  });

  it('reopens the same 1:1 conversation id for a searched peer', async () => {
    await login('alice@example.com', 'Password123!');
    const users = await searchUsers('bob');
    const bob = users.items.find((item) => item.email === 'bob@example.com');
    expect(bob).toBeTruthy();

    const first = await openDirectConversation(bob!.id);
    const second = await openDirectConversation(bob!.id);
    expect(second.conversation.id).toBe(first.conversation.id);

    await prepareClientTests();
    await login('bob@example.com', 'Password123!');
    const inbox = await listConversations();
    expect(inbox.items.some((item) => item.id === first.conversation.id)).toBe(true);
  });

  it('paginates message history without duplicate ids', async () => {
    await login('alice@example.com', 'Password123!');
    const users = await searchUsers('bob');
    const bob = users.items.find((item) => item.email === 'bob@example.com');
    expect(bob).toBeTruthy();
    const conversation = await openDirectConversation(bob!.id);

    for (let index = 1; index <= 5; index += 1) {
      await sendMessage(conversation.conversation.id, randomUUID(), `page-test ${Date.now()} ${index}`);
    }

    const firstPage = await listMessages(conversation.conversation.id, { limit: 2 });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.nextBefore).toBeTruthy();

    const secondPage = await listMessages(conversation.conversation.id, {
      limit: 2,
      before: firstPage.nextBefore ?? undefined,
    });
    expect(secondPage.items).toHaveLength(2);

    const merged = mergeOlderPage(replaceWithLatestPage(firstPage.items), secondPage.items);
    const ids = merged.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(merged).toHaveLength(4);
    expect(merged[0]?.id).toBe(firstPage.items[1]?.id);
  });
});
