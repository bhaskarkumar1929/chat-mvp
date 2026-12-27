import type {
  CallAcceptedPayload,
  CallEndedPayload,
  CallIceCandidate,
  CallIcePayload,
  CallIncomingPayload,
  CallSdp,
  CallSdpPayload,
  IceServer,
} from '@chat-mvp/shared';

import { getIceServers } from '@/api/calls';
import { createClientId } from '@/chat/history';
import {
  createPeerConnection,
  getLocalMediaStream,
  isWebRtcAvailable,
  stopMediaStream,
  switchCamera,
  type CallMediaStream,
  type PeerConnectionHandle,
} from '@/calls/webrtc';
import {
  emitCallAccept,
  emitCallHangup,
  emitCallIce,
  emitCallInvite,
  emitCallOffer,
  emitCallAnswer,
  emitCallReject,
} from '@/socket/client';
import {
  subscribeCallAccepted,
  subscribeCallAnswer,
  subscribeCallEnded,
  subscribeCallIce,
  subscribeCallIncoming,
  subscribeCallOffer,
  subscribeCallRinging,
} from '@/socket/handlers';

export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended';

export type CallSnapshot = {
  phase: CallPhase;
  callId: string | null;
  conversationId: string | null;
  peerName: string;
  role: 'caller' | 'callee' | null;
  muted: boolean;
  cameraOff: boolean;
  localStream: CallMediaStream | null;
  remoteStream: CallMediaStream | null;
  error: string | null;
  endedReason: CallEndedPayload['reason'] | null;
};

type Listener = (snapshot: CallSnapshot) => void;

const DEFAULT_ICE: IceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

const idleSnapshot: CallSnapshot = {
  phase: 'idle',
  callId: null,
  conversationId: null,
  peerName: '',
  role: null,
  muted: false,
  cameraOff: false,
  localStream: null,
  remoteStream: null,
  error: null,
  endedReason: null,
};

let snapshot: CallSnapshot = idleSnapshot;
const listeners = new Set<Listener>();
let peer: PeerConnectionHandle | null = null;
let peerStarting: Promise<void> | null = null;
let pendingIce: Array<CallIceCandidate | null> = [];
let remoteReady = false;
let started = false;
let unsubscribers: Array<() => void> = [];

function emit() {
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function setSnapshot(patch: Partial<CallSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

export function getCallSnapshot(): CallSnapshot {
  return snapshot;
}

export function subscribeCallSession(listener: Listener): () => void {
  listeners.add(listener);
  listener(snapshot);
  return () => {
    listeners.delete(listener);
  };
}

async function loadIceServers(): Promise<IceServer[]> {
  try {
    const result = await getIceServers();
    return result.iceServers.length > 0 ? result.iceServers : DEFAULT_ICE;
  } catch {
    return DEFAULT_ICE;
  }
}

function cleanupMedia() {
  peer?.close();
  peer = null;
  peerStarting = null;
  pendingIce = [];
  remoteReady = false;
  stopMediaStream(snapshot.localStream);
}

function resetToIdle() {
  cleanupMedia();
  snapshot = idleSnapshot;
  emit();
}

async function ensureLocalStream(): Promise<CallMediaStream> {
  if (snapshot.localStream) {
    return snapshot.localStream;
  }
  const localStream = await getLocalMediaStream();
  setSnapshot({ localStream });
  return localStream;
}

async function flushIce() {
  if (!peer || !remoteReady) {
    return;
  }
  const queued = pendingIce;
  pendingIce = [];
  for (const candidate of queued) {
    if (candidate) {
      await peer.addIceCandidate(candidate);
    }
  }
}

async function startPeer(role: 'caller' | 'callee') {
  if (peer) {
    return;
  }
  if (peerStarting) {
    await peerStarting;
    return;
  }

  peerStarting = (async () => {
    const localStream = await ensureLocalStream();
    const iceServers = await loadIceServers();
    peer = createPeerConnection(iceServers, {
      onIceCandidate(candidate) {
        if (!snapshot.callId) {
          return;
        }
        emitCallIce({ callId: snapshot.callId, candidate });
      },
      onRemoteStream(stream) {
        setSnapshot({ remoteStream: stream, phase: 'active' });
      },
      onConnectionState(state) {
        if (state === 'connected') {
          setSnapshot({ phase: 'active' });
        }
        if (state === 'failed') {
          setSnapshot({ error: 'Call connection failed' });
        }
      },
    });
    peer.addStream(localStream);

    if (role === 'caller' && snapshot.callId) {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      emitCallOffer({ callId: snapshot.callId, sdp: offer });
    }
  })();

  try {
    await peerStarting;
  } finally {
    peerStarting = null;
  }
}

async function handleRemoteSdp(sdp: CallSdp, role: 'offer' | 'answer') {
  if (!peer) {
    await startPeer(snapshot.role ?? 'callee');
  }
  if (!peer || !snapshot.callId) {
    return;
  }
  await peer.setRemoteDescription(sdp);
  remoteReady = true;
  await flushIce();
  if (role === 'offer') {
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    emitCallAnswer({ callId: snapshot.callId, sdp: answer });
  }
}

export async function startOutgoingCall(conversationId: string, peerName: string): Promise<string> {
  if (snapshot.phase !== 'idle' && snapshot.phase !== 'ended') {
    throw new Error('Already in a call');
  }
  if (!isWebRtcAvailable()) {
    throw new Error(
      'Expo Go cannot start video calls. Use Chrome on this computer, or install a development build on the phone.',
    );
  }

  const callId = createClientId();
  try {
    const localStream = await getLocalMediaStream();
    setSnapshot({
      ...idleSnapshot,
      phase: 'outgoing',
      callId,
      conversationId,
      peerName,
      role: 'caller',
      localStream,
    });
    emitCallInvite({ callId, conversationId });
  } catch (error) {
    cleanupMedia();
    setSnapshot(idleSnapshot);
    throw error instanceof Error ? error : new Error('Unable to start call');
  }

  return callId;
}

export async function acceptIncomingCall(): Promise<void> {
  if (snapshot.phase !== 'incoming' || !snapshot.callId) {
    return;
  }
  setSnapshot({ phase: 'connecting' });
  try {
    await ensureLocalStream();
    emitCallAccept({ callId: snapshot.callId });
  } catch (error) {
    emitCallReject({ callId: snapshot.callId });
    const message = error instanceof Error ? error.message : 'Unable to answer call';
    cleanupMedia();
    setSnapshot({ phase: 'ended', error: message, localStream: null });
  }
}

export function rejectIncomingCall(): void {
  if (!snapshot.callId) {
    return;
  }
  emitCallReject({ callId: snapshot.callId });
  resetToIdle();
}

export function hangupCall(): void {
  if (snapshot.callId && snapshot.phase !== 'idle' && snapshot.phase !== 'ended') {
    emitCallHangup({ callId: snapshot.callId });
  }
  resetToIdle();
}

export function dismissEndedCall(): void {
  resetToIdle();
}

export function toggleMute(): void {
  const muted = !snapshot.muted;
  snapshot.localStream?.getAudioTracks().forEach((track) => {
    track.enabled = !muted;
  });
  setSnapshot({ muted });
}

export function toggleCamera(): void {
  const cameraOff = !snapshot.cameraOff;
  snapshot.localStream?.getVideoTracks().forEach((track) => {
    track.enabled = !cameraOff;
  });
  setSnapshot({ cameraOff });
}

export async function flipCamera(): Promise<void> {
  const next = await switchCamera(snapshot.localStream);
  if (next && next !== snapshot.localStream) {
    setSnapshot({ localStream: next });
  } else {
    setSnapshot({ localStream: next });
  }
}

function onIncoming(payload: CallIncomingPayload) {
  if (snapshot.phase !== 'idle' && snapshot.phase !== 'ended') {
    emitCallReject({ callId: payload.callId });
    return;
  }
  setSnapshot({
    ...idleSnapshot,
    phase: 'incoming',
    callId: payload.callId,
    conversationId: payload.conversationId,
    peerName: payload.fromDisplayName,
    role: 'callee',
  });
}

async function onAccepted(payload: CallAcceptedPayload) {
  if (payload.callId !== snapshot.callId) {
    return;
  }
  setSnapshot({ phase: 'connecting' });
  try {
    await startPeer(snapshot.role ?? 'caller');
  } catch (error) {
    setSnapshot({ error: error instanceof Error ? error.message : 'Unable to connect call' });
    hangupCall();
  }
}

function onEnded(payload: CallEndedPayload) {
  if (snapshot.phase === 'idle' || (snapshot.callId && payload.callId !== snapshot.callId)) {
    return;
  }
  cleanupMedia();
  setSnapshot({
    phase: 'ended',
    localStream: null,
    remoteStream: null,
    endedReason: payload.reason,
  });
}

export function startCallSignaling(): () => void {
  if (started) {
    return stopCallSignaling;
  }
  started = true;
  unsubscribers = [
    subscribeCallIncoming(onIncoming),
    subscribeCallRinging((payload) => {
      if (payload.callId === snapshot.callId) {
        setSnapshot({ phase: 'outgoing' });
      }
    }),
    subscribeCallAccepted((payload) => {
      void onAccepted(payload);
    }),
    subscribeCallEnded(onEnded),
    subscribeCallOffer((payload: CallSdpPayload) => {
      if (payload.callId === snapshot.callId) {
        void handleRemoteSdp(payload.sdp, 'offer');
      }
    }),
    subscribeCallAnswer((payload: CallSdpPayload) => {
      if (payload.callId === snapshot.callId) {
        void handleRemoteSdp(payload.sdp, 'answer');
      }
    }),
    subscribeCallIce((payload: CallIcePayload) => {
      if (payload.callId !== snapshot.callId) {
        return;
      }
      if (!remoteReady || !peer) {
        pendingIce.push(payload.candidate);
        return;
      }
      if (payload.candidate) {
        void peer.addIceCandidate(payload.candidate);
      }
    }),
  ];
  return stopCallSignaling;
}

export function stopCallSignaling(): void {
  unsubscribers.forEach((unsubscribe) => unsubscribe());
  unsubscribers = [];
  started = false;
  if (snapshot.phase !== 'idle') {
    hangupCall();
    resetToIdle();
  }
}
