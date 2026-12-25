# chat-mvp

WhatsApp-style 1:1 real-time messaging MVP. See [PLAN.md](./PLAN.md) for architecture, contracts, and milestones.

## Milestone 1 — local bootstrap

### Prerequisites

- Node.js 22.13+
- pnpm 12+
- Docker Desktop

### Setup

```bash
pnpm install
copy .env.example .env
docker compose up -d
pnpm turbo build
```

Start the API:

```bash
pnpm --filter @chat-mvp/server dev
```

Check health:

```bash
curl http://localhost:4000/health
```

Expected response: `{ "ok": true }`

Start the Expo app:

```bash
copy apps/mobile/.env.example apps/mobile/.env
pnpm --filter mobile start
```

The home screen calls `GET /health` and shows `{ "ok": true }` when the API is reachable.

On a physical device, set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env` to your machine LAN IP. Android emulator uses `http://10.0.2.2:4000`. iOS simulator and Expo web can use `http://localhost:4000`.

## Milestone 2 — auth, conversations, history

Stop the API server before `prisma generate` on Windows so the query engine DLL is not locked.

```bash
pnpm --filter @chat-mvp/server prisma:migrate
pnpm --filter @chat-mvp/server prisma:seed
pnpm --filter @chat-mvp/server test
```

Seeded local users: `alice@example.com` / `bob@example.com`, password `Password123!`.

## Milestone 3 — mobile auth, inbox, and history

```bash
pnpm --filter mobile test
pnpm --filter mobile start
```

The Expo app signs in against `http://localhost:4000`, stores the refresh token in SecureStore, and loads conversation history with cursor pagination. On Expo web, the refresh token is kept in `localStorage` because SecureStore is native-only.

## Milestone 4 — real-time 1:1 messaging

```bash
pnpm --filter @chat-mvp/server test
pnpm --filter mobile start
```

Socket.IO authenticates with `auth: { token }`, persists each message, then emits `message:ack` to the sender and `message:new` to the conversation room. REST sends fan out on the same socket path.

## Milestone 5 — receipts, presence, and typing

```bash
pnpm --filter @chat-mvp/server test
pnpm --filter mobile test
pnpm --filter mobile start
```

Receipts advance `sent` → `delivered` → `read`. Redis tracks `presence:user:{userId}` and `typing:{conversationId}:{userId}` (5s TTL). The chat header shows online/last seen, bubbles show ticks, and the composer emits throttled `typing:start` events.
