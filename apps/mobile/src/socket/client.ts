import { io, type Socket } from 'socket.io-client';
import type {
  CallIcePayload,
  CallIdPayload,
  CallInvitePayload,
  CallLanguagePayload,
  CallSdpPayload,
  CallSpeechAudioPayload,
  CallSpeechPayload,
  ClientToServerEvents,
  ConversationReadPayload,
  MessageAckPayload,
  MessageDeliveredPayload,
  MessageEditPayload,
  MessageSendPayload,
  ServerToClientEvents,
  TypingPayload,
} from '@chat-mvp/shared';

import { resolveWsBaseUrl } from '@/api/base-url';
import { getAccessToken, refreshSessionSingleFlight } from '@/auth/session';

export type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const HEARTBEAT_MS = 25_000;

let socket: ChatSocket | null = null;
let refreshing = false;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

export function getChatSocket(): ChatSocket | null {
  return socket;
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function startHeartbeat(active: ChatSocket) {
  stopHeartbeat();
  heartbeatTimer = setInterval(() => {
    if (active.connected) {
      active.emit('presence:heartbeat', {});
    }
  }, HEARTBEAT_MS);
}

export function connectChatSocket(): ChatSocket | null {
  const token = getAccessToken();
  if (!token) {
    disconnectChatSocket();
    return null;
  }

  if (socket) {
    socket.auth = { token };
    if (!socket.connected) {
      socket.connect();
    }
    return socket;
  }

  socket = io(resolveWsBaseUrl(), {
    autoConnect: true,
    reconnection: true,
    transports: ['websocket'],
    auth: { token },
  });

  socket.on('connect', () => {
    if (socket) {
      startHeartbeat(socket);
    }
  });

  socket.on('disconnect', () => {
    stopHeartbeat();
  });

  socket.on('connect_error', () => {
    void recoverSocketAuth();
  });

  return socket;
}

async function recoverSocketAuth() {
  if (!socket || refreshing) {
    return;
  }
  refreshing = true;
  try {
    const token = await refreshSessionSingleFlight();
    socket.auth = { token };
    socket.connect();
  } catch {
    disconnectChatSocket();
  } finally {
    refreshing = false;
  }
}

export function disconnectChatSocket() {
  stopHeartbeat();
  if (!socket) {
    return;
  }
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}

export function emitDelivered(payload: MessageDeliveredPayload) {
  connectChatSocket()?.emit('message:delivered', payload);
}

export function emitConversationRead(payload: ConversationReadPayload) {
  connectChatSocket()?.emit('conversation:read', payload);
}

export function emitTypingStart(payload: TypingPayload) {
  connectChatSocket()?.emit('typing:start', payload);
}

export function emitTypingStop(payload: TypingPayload) {
  connectChatSocket()?.emit('typing:stop', payload);
}

export function emitMessageEdit(payload: MessageEditPayload) {
  connectChatSocket()?.emit('message:edit', payload);
}

export function emitCallInvite(payload: CallInvitePayload) {
  connectChatSocket()?.emit('call:invite', payload);
}

export function emitCallAccept(payload: CallIdPayload) {
  connectChatSocket()?.emit('call:accept', payload);
}

export function emitCallReject(payload: CallIdPayload) {
  connectChatSocket()?.emit('call:reject', payload);
}

export function emitCallHangup(payload: CallIdPayload) {
  connectChatSocket()?.emit('call:hangup', payload);
}

export function emitCallOffer(payload: CallSdpPayload) {
  connectChatSocket()?.emit('call:offer', payload);
}

export function emitCallAnswer(payload: CallSdpPayload) {
  connectChatSocket()?.emit('call:answer', payload);
}

export function emitCallIce(payload: CallIcePayload) {
  connectChatSocket()?.emit('call:ice', payload);
}

export function emitCallSpeech(payload: CallSpeechPayload) {
  connectChatSocket()?.emit('call:speech', payload);
}

export function emitCallSpeechAudio(payload: CallSpeechAudioPayload) {
  connectChatSocket()?.emit('call:speech-audio', payload);
}

export function emitCallLanguage(payload: CallLanguagePayload) {
  connectChatSocket()?.emit('call:language', payload);
}

export function sendSocketMessage(payload: MessageSendPayload, timeoutMs = 4000): Promise<MessageAckPayload> {
  const active = connectChatSocket();
  if (!active) {
    return Promise.reject(new Error('Socket is not connected'));
  }
  const socket = active;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for message:ack'));
    }, timeoutMs);

    const onAck = (ack: MessageAckPayload) => {
      if (ack.clientId !== payload.clientId) {
        return;
      }
      cleanup();
      resolve(ack);
    };

    const onError = (error: { clientId?: string; message: string }) => {
      if (error.clientId && error.clientId !== payload.clientId) {
        return;
      }
      cleanup();
      reject(new Error(error.message));
    };

    function cleanup() {
      clearTimeout(timer);
      socket.off('message:ack', onAck);
      socket.off('error', onError);
    }

    socket.on('message:ack', onAck);
    socket.on('error', onError);

    const emitSend = () => {
      socket.emit('message:send', payload);
    };

    if (socket.connected) {
      emitSend();
    } else {
      socket.once('connect', emitSend);
    }
  });
}
