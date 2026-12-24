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
pnpm --filter @chat-mvp/mobile start
```

On a physical device, set `EXPO_PUBLIC_API_URL` to your machine LAN IP. Android emulator uses `http://10.0.2.2:4000`. iOS simulator can use `http://localhost:4000`.
