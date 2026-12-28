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

## Milestone 6 — reconnect, catch-up, and two-device hardening

```bash
pnpm --filter @chat-mvp/server test
pnpm --filter mobile test
pnpm --filter mobile start
```

On Socket.IO `connect`, the app calls `GET /api/v1/sync?since=<lastSyncAt>`, merges by message id and `clientId`, re-emits receipts, retries pending sends with the original `clientId`, and stores `serverTime` as `lastSyncAt`. `GET /api/v1/conversations/:id/messages?after=<messageId>` returns later messages oldest first.

### Two-device test script

1. Start Postgres, Redis, the API, and two Expo clients (two browsers, a device + simulator, or two simulators).
2. Sign in as `alice@example.com` on device A and `bob@example.com` on device B. Password: `Password123!`.
3. From A, search for Bob and open the 1:1 thread. Confirm B appears online.
4. Send a message from A and confirm B sees it in under a second, then open the thread on B and confirm A’s ticks move to delivered/read.
5. Type on B and confirm A sees the typing indicator clear on send or after ~5s idle.
6. Put B in airplane mode (or disconnect B) for about 30 seconds. From A, send 3 messages.
7. Restore B’s network. Confirm all 3 messages appear in order with no duplicates, and A’s ticks advance after B catches up.
8. Kill and reopen B’s app. Confirm history, unread/receipts, and last-sync catch-up are correct.
9. Retry a send with the same `clientId` (or let a pending send retry after reconnect) and confirm only one row exists for that `clientId`.

Phase 2 media uploads are stubbed in `apps/server/src/media/storage.ts` and currently return `NOT_IMPLEMENTED`.

## Translation

Each user can pick one language from **Languages** on the chats screen. Incoming messages are shown in that language. Tap **Translated from [Lang]** to view the original text.

The default provider is Google Translate. To use LibreTranslate or the official Google Cloud API instead:

```bash
TRANSLATION_PROVIDER=http
TRANSLATION_API_URL=https://libretranslate.com
TRANSLATION_API_KEY=your-key
```

If the provider is `none` or a translation fails, the original message is delivered unchanged. After pulling this change, stop the API on Windows, then run `pnpm --filter @chat-mvp/server prisma:migrate` and `pnpm --filter @chat-mvp/server prisma:seed`.

## 1:1 video calls

Open a chat and tap **Video**. The callee gets an incoming call screen with Accept and Decline. Signaling uses the existing Socket.IO connection (`call:invite`, `call:accept`, `call:offer`, `call:answer`, `call:ice`, `call:hangup`). Media uses WebRTC with STUN by default.

Expo Go cannot run native WebRTC. Use Expo web, or a development build:

```bash
pnpm --filter mobile start
```

On Android, create the native project and install the development build:

```bash
cd apps/mobile
npx expo prebuild
npx expo run:android
```

On iPhone, build and install the development client with EAS, then open that app instead of Expo Go:

```bash
cd apps/mobile
npx eas-cli login
npx eas-cli device:create
npx eas-cli build --platform ios --profile development
```

After the build finishes, install it from the EAS link on the iPhone, start Metro with `pnpm --filter mobile start`, and open the development build. Two browser windows can also place a call on the same machine: sign in as Alice and Bob, allow camera/microphone, and tap **Video**.

During a video call, each person hears the other speaker in their selected language. Change the language from **Languages** before the call, or from the call screen during the call. If speech recognition or translation is unavailable, the call keeps the original audio.

Expo web calls the API on port 4011, for example `http://localhost:4011`. Start the server with `PORT=4011` when ports 4000 or 4001 are already taken on loopback. Chrome on `localhost` or HTTPS is required for microphone speech recognition. By default the server translates the utterance and returns spoken audio in the listener's language, including Hindi. Set `SPEECH_PROVIDER=google` and `SPEECH_API_KEY` to use Google Cloud Text-to-Speech instead. If server audio is unavailable, the receiving browser speaks the translated text. API keys stay on the server.

Optional TURN relay, if STUN is not enough across networks:

```bash
WEBRTC_STUN_URLS=stun:stun.l.google.com:19302
WEBRTC_TURN_URL=turn:your-turn-host:3478
WEBRTC_TURN_USERNAME=your-user
WEBRTC_TURN_CREDENTIAL=your-password
```
