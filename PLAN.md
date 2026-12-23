# Chat MVP — Implementation Plan

WhatsApp-style 1:1 real-time messaging MVP. This document is the source of truth for scope, architecture, contracts, and the order of work. No application code is included here.

## Locked decisions

| Area | Choice |
| --- | --- |
| Project | `chat-mvp` at `C:\Users\bhask\Projects\chat-mvp` |
| Language | TypeScript end-to-end |
| Monorepo | pnpm workspaces + Turborepo |
| Mobile | Expo (iOS & Android) + Expo Router + React Native core components |
| Server | Node.js + Express + Socket.IO |
| ORM / DB | Prisma + PostgreSQL |
| Cache / fan-out | Redis (presence, typing TTLs, Socket.IO adapter) |
| Local infra | Docker Compose (Postgres 16, Redis 7) |
| Auth | Email + password, bcrypt hashes, JWT access + refresh tokens |
| Media | Phase 2 stub only (S3-compatible storage) |

## MVP scope

In scope:

1. Sign-up / login with email + password; JWT used for REST and the Socket.IO handshake.
2. Search registered users and start (or reopen) a 1:1 conversation.
3. Send and receive text messages over WebSockets with instant UI updates.
4. Message receipts: `sent`, `delivered`, `read`.
5. Presence (online / last seen) and typing indicators.
6. Persist messages in PostgreSQL; load paginated history on scroll.
7. Dropped-socket handling, auto-reconnect, and catch-up of missed messages since the last synced message id / timestamp.

Out of scope (do not implement in this MVP; plug-in points are noted later):

- Group chats
- Voice / video calls
- End-to-end encryption (Signal protocol)
- Push notifications
- Media uploads

---

## 1. Architecture and folder structure

### Runtime topology

```
Expo app  --HTTPS/REST-->  Express API  -->  PostgreSQL
    |                         |
    +----WSS/Socket.IO--------+---- Redis (presence, typing, pub/sub adapter)
                              |
                              +---- S3-compatible storage (Phase 2 stub)
```

- REST owns durable reads/writes that are request/response: auth, user search, conversation list, paginated history, catch-up sync.
- Socket.IO owns live fan-out: new messages, receipts, typing, presence.
- A message is persisted first, then broadcast. The sender gets `message:ack` with the server id; the peer gets `message:new`.
- Redis is the source of truth for ephemeral state (who is online, who is typing). PostgreSQL stores `last_seen_at` when a user goes offline.
- Socket.IO Redis adapter is included from the start so a second server process can be added later without changing event contracts.

### Auth model

- Access JWT: 15 minutes, payload `{ sub: userId, email }`.
- Refresh token: 30 days, random opaque string, stored as a SHA-256 hash in `refresh_tokens`.
- REST: `Authorization: Bearer <accessToken>`.
- Socket.IO handshake: `auth: { token: accessToken }`. Reject the connection if the token is missing, expired, or invalid.
- On access-token expiry the mobile client refreshes, then reconnects the socket with the new token.

### Monorepo layout

```
chat-mvp/
  PLAN.md
  package.json                 # pnpm workspaces, turbo scripts
  pnpm-workspace.yaml
  turbo.json
  tsconfig.base.json
  .gitignore
  .env.example
  docker-compose.yml
  README.md

  packages/
    shared/
      package.json
      tsconfig.json
      src/
        index.ts
        ids.ts                 # branded UUID types
        auth.ts                # Register/Login/Refresh DTOs
        users.ts
        conversations.ts
        messages.ts
        pagination.ts
        errors.ts              # ApiError codes
        ws/
          events.ts            # event name constants
          client-to-server.ts
          server-to-client.ts
          payloads.ts

  apps/
    server/
      package.json
      tsconfig.json
      prisma/
        schema.prisma
        migrations/
        seed.ts                # two demo users for two-device testing
      src/
        index.ts               # HTTP + Socket.IO boot
        config.ts
        app.ts                 # Express app
        db.ts                  # Prisma client
        redis.ts
        auth/
          passwords.ts
          tokens.ts
          middleware.ts
        routes/
          health.ts
          auth.ts
          users.ts
          conversations.ts
          messages.ts
          sync.ts
        services/
          auth.service.ts
          user.service.ts
          conversation.service.ts
          message.service.ts
          receipt.service.ts
          presence.service.ts
          sync.service.ts
        ws/
          socket.ts            # Socket.IO server, auth, Redis adapter
          handlers.ts
          rooms.ts             # user:{id}, conversation:{id}
        media/
          storage.ts           # Phase 2 stub: throws NOT_IMPLEMENTED

    mobile/
      package.json
      app.json
      tsconfig.json
      app/
        _layout.tsx
        index.tsx              # redirect based on session
        (auth)/
          login.tsx
          register.tsx
        (app)/
          _layout.tsx
          index.tsx            # conversation list
          users.tsx            # search / start chat
          chat/[conversationId].tsx
      src/
        api/
          client.ts            # fetch wrapper, token attach, refresh
          auth.ts
          users.ts
          conversations.ts
          messages.ts
          sync.ts
        socket/
          client.ts
          handlers.ts
        auth/
          session.ts           # SecureStore for tokens
        state/
          conversations.ts
          messages.ts
          presence.ts
        components/
          ConversationRow.tsx
          MessageBubble.tsx
          Composer.tsx
          TypingIndicator.tsx
          PresenceLabel.tsx
        sync/
          catchUp.ts
```

### Shared package rules

- `packages/shared` is the only place REST DTOs and Socket.IO event names/payloads are defined.
- Server and mobile import from `@chat-mvp/shared`. No duplicated payload types.
- Validate inbound REST bodies and socket payloads on the server with Zod schemas exported from `shared`.

### Environment variables

```
# apps/server
DATABASE_URL=postgresql://chat:chat@localhost:5432/chat
REDIS_URL=redis://localhost:6379
JWT_ACCESS_SECRET=change-me
JWT_REFRESH_SECRET=change-me
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_TTL=30d
PORT=4000
CORS_ORIGIN=*

# apps/mobile
EXPO_PUBLIC_API_URL=http://<LAN-IP>:4000
EXPO_PUBLIC_WS_URL=http://<LAN-IP>:4000
```

Use the machine LAN IP for physical devices. Android emulator uses `10.0.2.2`; iOS simulator can use `localhost`.

### Phase 2 plug-in points (do not build now)

| Future feature | Where it plugs in |
| --- | --- |
| Media uploads | `apps/server/src/media/storage.ts`; `messages.type` + `attachment_url`; composer attach button |
| Group chats | `conversations.type = 'group'`; extra `conversation_members` rows; same message/receipt tables |
| Push notifications | After `message:new` if the recipient has no live socket; device token table |
| E2EE | Encrypt `messages.body` on device; server stores ciphertext only |
| Voice/video | Separate signaling channel; out of this message pipeline |

---

## 2. Database schema

PostgreSQL via Prisma. All primary keys are UUIDs (`gen_random_uuid()`). Timestamps are `timestamptz`.

### `users`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid PK | |
| `email` | citext UNIQUE NOT NULL | stored lowercase |
| `password_hash` | text NOT NULL | bcrypt, cost 12 |
| `display_name` | varchar(80) NOT NULL | |
| `last_seen_at` | timestamptz NULL | written on disconnect |
| `created_at` | timestamptz NOT NULL | default now() |
| `updated_at` | timestamptz NOT NULL | |

Indexes: unique(`email`); `display_name` for search (`ILIKE` is enough for MVP).

### `refresh_tokens`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid PK | |
| `user_id` | uuid FK → users.id ON DELETE CASCADE | |
| `token_hash` | text UNIQUE NOT NULL | SHA-256 of opaque token |
| `expires_at` | timestamptz NOT NULL | |
| `revoked_at` | timestamptz NULL | |
| `created_at` | timestamptz NOT NULL | |

Indexes: (`user_id`); unique(`token_hash`).

### `conversations`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid PK | |
| `type` | text NOT NULL | MVP always `'direct'`; `'group'` reserved |
| `direct_key` | text UNIQUE NULL | sorted pair `min(userId):max(userId)` so a 1:1 chat is created once |
| `last_message_id` | uuid NULL FK → messages.id | denormalized for inbox list |
| `last_message_at` | timestamptz NULL | inbox sort key |
| `created_at` | timestamptz NOT NULL | |
| `updated_at` | timestamptz NOT NULL | |

Indexes: unique(`direct_key`); (`last_message_at` DESC).

### `conversation_members`

| Column | Type | Notes |
| --- | --- | --- |
| `conversation_id` | uuid FK → conversations.id ON DELETE CASCADE | |
| `user_id` | uuid FK → users.id ON DELETE CASCADE | |
| `last_read_message_id` | uuid NULL FK → messages.id | |
| `last_read_at` | timestamptz NULL | |
| `joined_at` | timestamptz NOT NULL | |

Primary key: (`conversation_id`, `user_id`).  
Indexes: (`user_id`); (`conversation_id`).  
MVP invariant: a `direct` conversation has exactly two members.

### `messages`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid PK | server-assigned; also the pagination cursor |
| `conversation_id` | uuid FK → conversations.id ON DELETE CASCADE | |
| `sender_id` | uuid FK → users.id | |
| `client_id` | uuid NOT NULL | generated on device; idempotency key |
| `type` | text NOT NULL | MVP always `'text'`; `'image'` reserved |
| `body` | text NOT NULL | max 4000 chars |
| `created_at` | timestamptz NOT NULL | |

Constraints: unique(`sender_id`, `client_id`) so retries do not duplicate.  
Indexes: (`conversation_id`, `created_at` DESC, `id` DESC) for history pages; (`conversation_id`, `id`) for catch-up `WHERE id > lastSyncedId` is not valid for UUIDv4, so catch-up uses (`created_at`, `id`) as a composite cursor (see §3).

Use UUID v7 (time-ordered) for `messages.id` so “messages after this id” is well-defined. Generate v7 in the server (`uuid` package or equivalent).

### `message_receipts`

One row per recipient per message. For 1:1 that is a single recipient row.

| Column | Type | Notes |
| --- | --- | --- |
| `message_id` | uuid FK → messages.id ON DELETE CASCADE | |
| `user_id` | uuid FK → users.id ON DELETE CASCADE | recipient, never the sender |
| `status` | text NOT NULL | `sent` \| `delivered` \| `read` |
| `delivered_at` | timestamptz NULL | |
| `read_at` | timestamptz NULL | |
| `updated_at` | timestamptz NOT NULL | |

Primary key: (`message_id`, `user_id`).  
Indexes: (`user_id`, `status`); (`message_id`).

Status transitions are monotonic: `sent` → `delivered` → `read`. A `read` receipt implies `delivered`.

### Relationships

```
users 1───* refresh_tokens
users 1───* conversation_members *───1 conversations
users 1───* messages
conversations 1───* messages
messages 1───* message_receipts *───1 users
conversations.last_message_id ──► messages.id
conversation_members.last_read_message_id ──► messages.id
```

### Redis keys (ephemeral)

| Key | Value | TTL |
| --- | --- | --- |
| `presence:user:{userId}` | socket count / `online` | refreshed every 25s while connected; deleted on last disconnect |
| `typing:{conversationId}:{userId}` | `1` | 5s; client re-emits while composing |
| Socket.IO adapter | internal | managed by `@socket.io/redis-adapter` |

---

## 3. API and WebSocket contract

Base URL: `/api/v1`. JSON request/response. Errors:

```ts
type ApiError = {
  error: {
    code: string;          // e.g. "UNAUTHORIZED", "VALIDATION_ERROR", "NOT_FOUND"
    message: string;
    details?: unknown;
  };
};
```

Authenticated routes require `Authorization: Bearer <accessToken>`.

### REST endpoints

#### Health

- `GET /health` → `{ ok: true }`

#### Auth

- `POST /api/v1/auth/register`  
  Body: `{ email: string; password: string; displayName: string }`  
  `201`: `{ user: UserDto; accessToken: string; refreshToken: string }`

- `POST /api/v1/auth/login`  
  Body: `{ email: string; password: string }`  
  `200`: `{ user: UserDto; accessToken: string; refreshToken: string }`

- `POST /api/v1/auth/refresh`  
  Body: `{ refreshToken: string }`  
  `200`: `{ accessToken: string; refreshToken: string }`  
  Rotates the refresh token (old hash revoked).

- `POST /api/v1/auth/logout`  
  Body: `{ refreshToken: string }`  
  `204`

- `GET /api/v1/auth/me`  
  `200`: `{ user: UserDto }`

#### Users

- `GET /api/v1/users?q=&limit=20&cursor=`  
  Search by email or display name. Excludes the caller.  
  `200`: `{ items: UserDto[]; nextCursor: string | null }`

- `GET /api/v1/users/:userId`  
  `200`: `{ user: UserDto; presence: PresenceDto }`

#### Conversations

- `GET /api/v1/conversations`  
  Inbox for the caller, newest `lastMessageAt` first.  
  `200`: `{ items: ConversationListItemDto[] }`

- `POST /api/v1/conversations`  
  Body: `{ peerUserId: string }`  
  Get-or-create the direct conversation.  
  `200` or `201`: `{ conversation: ConversationDto }`

- `GET /api/v1/conversations/:conversationId`  
  `200`: `{ conversation: ConversationDto }`  
  `403` if the caller is not a member.

#### Messages / history

- `GET /api/v1/conversations/:conversationId/messages?limit=30&before=`  
  `before` is a message id. Returns older messages, newest-first page reversed to chronological order for the client.  
  `200`: `{ items: MessageDto[]; nextBefore: string | null }`

- `POST /api/v1/conversations/:conversationId/messages`  
  REST fallback for send (same persistence path as the socket).  
  Body: `{ clientId: string; body: string }`  
  `201`: `{ message: MessageDto }`  
  Idempotent on (`senderId`, `clientId`).

#### Receipts and sync

- `POST /api/v1/conversations/:conversationId/read`  
  Body: `{ lastReadMessageId: string }`  
  Marks that message and all earlier unread messages from the peer as `read`.  
  `200`: `{ lastReadMessageId: string; lastReadAt: string }`

- `GET /api/v1/sync?since=`  
  `since` is an ISO timestamp of the last successful sync (client stores this).  
  Returns conversations updated since then plus messages created since then that the caller is allowed to see.  
  `200`: `{ serverTime: string; conversations: ConversationListItemDto[]; messages: MessageDto[] }`

Catch-up can also be done per conversation:

- `GET /api/v1/conversations/:conversationId/messages?after=<messageId>&limit=100`  
  Messages strictly after that UUID v7 id, oldest first.

### Shared DTOs

```ts
type UserDto = {
  id: string;
  email: string;
  displayName: string;
  lastSeenAt: string | null;
};

type PresenceDto = {
  userId: string;
  status: "online" | "offline";
  lastSeenAt: string | null;
};

type ConversationDto = {
  id: string;
  type: "direct";
  peer: UserDto;
  lastMessage: MessageDto | null;
  unreadCount: number;
  updatedAt: string;
};

type ConversationListItemDto = ConversationDto;

type MessageStatus = "sent" | "delivered" | "read";

type MessageDto = {
  id: string;
  clientId: string;
  conversationId: string;
  senderId: string;
  type: "text";
  body: string;
  createdAt: string;
  status: MessageStatus; // recipient receipt status; sender sees this
};
```

### Socket.IO connection

- URL: same host as the API, path `/socket.io`.
- Handshake: `{ auth: { token: "<accessToken>" } }`.
- On connect the server joins the socket to `user:{userId}` and to `conversation:{id}` for every conversation the user belongs to.
- Client reconnect: Socket.IO built-in reconnection with backoff; on `connect` the client runs catch-up (`GET /sync` or per-conversation `after=`).

### Event names

Defined once in `packages/shared/src/ws/events.ts`.

Client → server:

| Event | Payload |
| --- | --- |
| `message:send` | `MessageSendPayload` |
| `message:delivered` | `MessageDeliveredPayload` |
| `conversation:read` | `ConversationReadPayload` |
| `typing:start` | `TypingPayload` |
| `typing:stop` | `TypingPayload` |
| `presence:heartbeat` | `{}` |

Server → client:

| Event | Payload |
| --- | --- |
| `message:ack` | `MessageAckPayload` |
| `message:new` | `MessageNewPayload` |
| `message:status` | `MessageStatusPayload` |
| `conversation:read` | `ConversationReadBroadcastPayload` |
| `typing:update` | `TypingUpdatePayload` |
| `presence:update` | `PresenceDto` |
| `error` | `{ code: string; message: string; clientId?: string }` |

### Socket payloads

```ts
type MessageSendPayload = {
  clientId: string;          // UUID generated on device
  conversationId: string;
  body: string;
};

type MessageAckPayload = {
  clientId: string;
  message: MessageDto;       // status = "sent"
};

type MessageNewPayload = {
  message: MessageDto;
};

type MessageDeliveredPayload = {
  conversationId: string;
  messageIds: string[];
};

type MessageStatusPayload = {
  conversationId: string;
  messageId: string;
  status: MessageStatus;
  at: string;
};

type ConversationReadPayload = {
  conversationId: string;
  lastReadMessageId: string;
};

type ConversationReadBroadcastPayload = {
  conversationId: string;
  readerId: string;
  lastReadMessageId: string;
  lastReadAt: string;
};

type TypingPayload = {
  conversationId: string;
};

type TypingUpdatePayload = {
  conversationId: string;
  userId: string;
  isTyping: boolean;
};
```

### Receipt flow

1. Sender emits `message:send`. Server persists message + receipt `sent`, emits `message:ack` to sender and `message:new` to `conversation:{id}` (excluding sender socket optional; sender already has the ack).
2. Recipient client, on receiving `message:new` (or loading history that includes undelivered messages), emits `message:delivered` with those ids. Server sets `delivered` and emits `message:status` to the sender.
3. Recipient opens the thread (or the thread is already focused) and emits `conversation:read`. Server sets receipts to `read`, updates `conversation_members.last_read_*`, emits `message:status` (`read`) and `conversation:read` to the sender.
4. If the recipient is offline, receipts stay `sent` until they reconnect, fetch missed messages, and emit `message:delivered`.

### Presence and typing

- Connect / heartbeat → Redis presence key; broadcast `presence:update` `{ status: "online" }` to peers who share a conversation.
- Last socket disconnect → delete presence, set `users.last_seen_at = now()`, broadcast `{ status: "offline", lastSeenAt }`.
- `typing:start` sets Redis TTL 5s and broadcasts `typing:update` `{ isTyping: true }` to the conversation room except sender.
- `typing:stop` or TTL expiry → `{ isTyping: false }`. Client sends `typing:start` at most every 2s while the composer is non-empty.

### Offline / reconnect

1. Socket.IO reconnects automatically.
2. On `connect`, mobile calls `GET /api/v1/sync?since=<lastSyncAt>` (and/or `messages?after=<lastMessageId>` for the open thread).
3. Client merges by `message.id` and `clientId` (replace optimistic rows).
4. Client re-emits `message:delivered` for newly fetched inbound messages and `conversation:read` if the thread is open.
5. Outbound messages still in `pending` with a `clientId` are retried via `message:send`; unique (`sender_id`, `client_id`) makes retries safe.
6. Update `lastSyncAt` to `serverTime` from the sync response.

Optimistic UI: the sender inserts a local row keyed by `clientId` with status `pending`, then upgrades it on `message:ack`.

---

## 4. Milestone breakdown

Six vertical slices. Each slice is demoable. Do not start a later slice until the verification steps pass.

### Milestone 1 — Repo bootstrap and local infra

**Goal:** Empty monorepo boots; Postgres and Redis are reachable; shared package compiles.

**Create / modify:**

- Root: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`, `docker-compose.yml`, `README.md`
- `packages/shared`: package scaffold, `src/index.ts`
- `apps/server`: Express hello + `GET /health`, Prisma init, Redis ping
- `apps/mobile`: Expo app with a single screen that calls `GET /health`

**Verification:**

- `docker compose up -d` → Postgres and Redis healthy
- `pnpm install && pnpm turbo build` succeeds
- `GET http://localhost:4000/health` returns `{ ok: true }`
- Expo app shows API health on simulator

### Milestone 2 — Auth (email + password + JWT)

**Goal:** Register, login, refresh, logout; mobile stores tokens and can call `GET /auth/me`.

**Create / modify:**

- `packages/shared/src/auth.ts`, `errors.ts`
- `apps/server/prisma/schema.prisma` (`users`, `refresh_tokens`)
- `apps/server/src/auth/*`, `routes/auth.ts`, `services/auth.service.ts`
- `apps/mobile/app/(auth)/*`, `src/api/client.ts`, `src/auth/session.ts`

**Verification:**

- Register two users via REST (or seed)
- Login returns JWTs; `GET /auth/me` works with the access token and fails without it
- Refresh rotates the refresh token; reused old refresh token is rejected
- Mobile: register → land on placeholder home; kill app → still logged in; logout clears session

### Milestone 3 — Users, conversations, persisted history (REST only)

**Goal:** Search users, start a 1:1 chat, send a message over REST, reload paginated history.

**Create / modify:**

- Shared: `users.ts`, `conversations.ts`, `messages.ts`, `pagination.ts`
- Prisma: `conversations`, `conversation_members`, `messages`, `message_receipts`
- Server routes/services for users, conversations, messages
- Mobile: conversation list, user search, chat screen with composer and inverted history list
- `prisma/seed.ts` with two demo accounts

**Verification:**

- User A searches User B, starts a conversation, sends “hello” via REST
- User B lists conversations, opens the thread, sees “hello”
- Insert 50 messages; scrolling up loads older pages without duplicates
- Starting the same 1:1 chat twice returns the same `conversation.id`

### Milestone 4 — Real-time 1:1 messaging over Socket.IO

**Goal:** Two devices exchange text instantly without pull-to-refresh.

**Create / modify:**

- Shared WS event names and payloads
- `apps/server/src/ws/*`, Redis adapter
- Mobile `src/socket/*`, optimistic send, `message:ack` / `message:new` handlers
- JWT handshake auth

**Verification:**

- Two simulators/devices logged in as A and B, same thread open
- A sends; B sees the bubble in < 1s; A sees ack and server id
- Unauthenticated socket handshake is rejected
- REST send still works and also fans out on the socket

### Milestone 5 — Receipts, presence, typing

**Goal:** Ticks, online/last seen, and typing indicators match the contract.

**Create / modify:**

- `receipt.service.ts`, `presence.service.ts`
- Socket handlers for `message:delivered`, `conversation:read`, `typing:*`, `presence:heartbeat`
- Mobile ticks on bubbles, header presence label, typing indicator

**Verification:**

- B offline: A’s message stays `sent`
- B comes online and receives the message: A sees `delivered`
- B opens the thread: A sees `read`
- A sees B as online while B’s app is foregrounded; after B disconnects, A sees last seen
- B typing shows on A’s screen and clears on stop or after ~5s idle

### Milestone 6 — Reconnect, catch-up, two-device hardening

**Goal:** Dropped sockets recover without lost or duplicated messages.

**Create / modify:**

- `GET /api/v1/sync`, `messages?after=`
- Mobile `src/sync/catchUp.ts`, pending-send retry, `lastSyncAt` persistence
- README: two-device test script
- Phase 2 stub file `apps/server/src/media/storage.ts` (not implemented)

**Verification:**

- Airplane-mode B for 30s while A sends 3 messages; B restores network; all 3 appear in order, no duplicates
- Kill and reopen B’s app; history and receipts are correct
- Retry a send with the same `clientId`; only one row exists in `messages`
- Two physical devices (or one device + one simulator) complete a full chat: auth, search, realtime text, ticks, typing, presence, reconnect

---

## 5. Jira-ready backlog

Atlassian MCP is not connected in this workspace, so these items are written here only. No Jira tickets will be created unless you explicitly approve that later.

### Epic

**Summary:** Chat MVP — 1:1 real-time messaging  

**Description:** Deliver a TypeScript monorepo with an Expo mobile client and a Node/Socket.IO server. Users sign up with email and password, find each other, and exchange persisted 1:1 text messages with receipts, presence, typing, pagination, and reconnect catch-up. Groups, calls, E2EE, push, and media are out of scope.

**Acceptance criteria:**

- Two users on separate devices can register, start a chat, and exchange messages in real time.
- Messages survive refresh and app restart.
- Receipts progress `sent` → `delivered` → `read`.
- Presence and typing are visible to the peer.
- After a disconnect, missed messages appear without duplicates.

### Stories

#### Story 1 — Bootstrap monorepo and local infrastructure

**Summary:** Scaffold pnpm/Turborepo apps and Docker Compose for Postgres and Redis  

**Description:** Create `apps/mobile`, `apps/server`, and `packages/shared`. Add Docker Compose, health checks, and a mobile screen that can reach the API.

**Acceptance criteria:**

- `docker compose up -d` starts Postgres 16 and Redis 7.
- `GET /health` returns success.
- Shared package builds and is importable from server and mobile.
- Expo app launches on iOS simulator or Android emulator.

#### Story 2 — Email/password authentication with JWT

**Summary:** Implement register, login, refresh, logout, and session persistence  

**Description:** Hash passwords with bcrypt, issue short-lived access JWTs and rotating refresh tokens, protect REST routes, and store tokens in Expo SecureStore.

**Acceptance criteria:**

- Register and login return user + tokens.
- Protected routes reject missing/invalid access tokens.
- Refresh rotates tokens; logout revokes the refresh token.
- Mobile session survives app restart until logout.

#### Story 3 — User search and 1:1 conversation creation

**Summary:** Let a signed-in user find another user and open a direct conversation  

**Description:** Search by email or display name, get-or-create a direct conversation keyed by the sorted user pair, and show an inbox list.

**Acceptance criteria:**

- Search excludes the current user and returns matching accounts.
- Starting a chat with the same peer twice returns one conversation.
- Inbox lists conversations with peer name and last message preview.

#### Story 4 — Persist messages and paginate history

**Summary:** Store text messages in PostgreSQL and load older pages on scroll  

**Description:** Persist messages with UUID v7 ids and client idempotency keys. Expose cursor pagination and a REST send fallback.

**Acceptance criteria:**

- Sent messages remain after reload.
- History pages of 30 load older messages without duplicates or gaps.
- Duplicate `clientId` from the same sender does not create a second row.

#### Story 5 — Socket.IO real-time send and receive

**Summary:** Deliver live 1:1 text messages over authenticated WebSockets  

**Description:** Authenticate the Socket.IO handshake with the access JWT, join user and conversation rooms, persist then broadcast, and update the mobile UI optimistically.

**Acceptance criteria:**

- Handshake without a valid JWT is rejected.
- A message sent on device A appears on device B without manual refresh.
- Sender receives `message:ack` with the server message id.
- Redis adapter is wired even for a single server process.

#### Story 6 — Delivery and read receipts

**Summary:** Track and broadcast sent, delivered, and read states  

**Description:** Create a receipt row per recipient, advance status monotonically, and show ticks on the sender’s bubbles.

**Acceptance criteria:**

- New messages start as `sent`.
- Recipient device receiving the message moves it to `delivered`.
- Opening the thread moves visible inbound messages to `read`.
- Status never moves backwards.

#### Story 7 — Presence and typing indicators

**Summary:** Show online/last seen and typing state to the conversation peer  

**Description:** Keep online state in Redis with heartbeat TTLs, persist last seen on disconnect, and broadcast typing with a short TTL.

**Acceptance criteria:**

- Peer sees online while the other app has a live socket.
- After disconnect, peer sees last seen timestamp.
- Typing appears while the peer is composing and clears on stop or timeout.

#### Story 8 — Reconnect resilience and missed-message sync

**Summary:** Recover from dropped sockets and fetch messages missed while offline  

**Description:** Use Socket.IO reconnection, then sync from last message id / timestamp, merge by id and clientId, and retry pending sends idempotently.

**Acceptance criteria:**

- Messages sent while a client is offline appear after reconnect in order.
- Catch-up does not duplicate messages already on device.
- Retried pending sends with the same `clientId` remain a single server message.
- Two-device test script in README passes.

---

## Implementation notes

- Prefer correctness of ordering and idempotency over UI polish in the MVP.
- Keep the chat screen usable with the keyboard open; use an inverted `FlatList` for history.
- Log socket auth failures and receipt transitions on the server during development.
- Seed script credentials (local only): `alice@example.com` / `bob@example.com`, password `Password123!`.
- After this plan is accepted, implementation starts at Milestone 1. No Jira tickets until you approve creating them.
