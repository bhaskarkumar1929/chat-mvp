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

import { Platform } from 'react-native';

import { getSessionSnapshot } from '@/auth/session';
import { getIceServers } from '@/api/calls';
import {
  changeCallLanguage,
  handleTranslatedSpeech,
  handleTranslationStatus,
  setCallTranslationMuted,
  prepareCallTranslation,
  primeCallTranslation,
  setCallTranslationAudioTrack,
  startCallTranslation,
  stopCallTranslation,
  subscribeCallTranslation,
} from '@/calls/call-translation';
import { createClientId } from '@/chat/history';
import {
  createPeerConnection,
  getLocalAudioTrack,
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
  subscribeCallTranslated,
  subscribeCallTranslationStatus,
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
  translationState: 'idle' | 'ready' | 'translating' | 'fallback' | 'unavailable';
  translationMessage: string | null;
  translationLanguage: string;
  muteOriginalAudio: boolean;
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
  translationState: 'idle',
  translationMessage: null,
  translationLanguage: 'en',
  muteOriginalAudio: false,
};

let snapshot: CallSnapshot = idleSnapshot;
const listeners = new Set<Listener>();
let peer: PeerConnectionHandle | null = null;
let peerStarting: Promise<void> | null = null;
let pendingIce: Array<CallIceCandidate | null> = [];
let pendingAnswer: CallSdp | null = null;
let remoteReady = false;
let remoteOfferApplied = false;
let remoteAnswerApplied = false;
let sdpQueue: Promise<void> = Promise.resolve();
let started = false;
let unsubscribers: Array<() => void> = [];
let translationStartedFor: string | null = null;

function maybeStartTranslation() {
  if (!snapshot.callId || snapshot.phase !== 'active' || translationStartedFor === snapshot.callId) {
    return;
  }
  translationStartedFor = snapshot.callId;
  const language = getSessionSnapshot().user?.activeLanguage ?? 'en';
  startCallTranslation(snapshot.callId, language);
}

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
  stopCallTranslation();
  setCallTranslationAudioTrack(null);
  translationStartedFor = null;
  peer?.close();
  peer = null;
  peerStarting = null;
  pendingIce = [];
  pendingAnswer = null;
  remoteReady = false;
  remoteOfferApplied = false;
  remoteAnswerApplied = false;
  sdpQueue = Promise.resolve();
  stopMediaStream(snapshot.localStream);
}

function enqueueSdp(task: () => Promise<void>): Promise<void> {
  const run = sdpQueue.then(task, task);
  sdpQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function sdpErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to negotiate call';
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
  setCallTranslationAudioTrack(getLocalAudioTrack(localStream));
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
        maybeStartTranslation();
      },
      onConnectionState(state) {
        if (state === 'connected') {
          setSnapshot({ phase: 'active' });
          maybeStartTranslation();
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
      await applyPendingAnswer();
    }
  })();

  try {
    await peerStarting;
  } finally {
    peerStarting = null;
  }
}

async function applyPendingAnswer(): Promise<void> {
  if (!pendingAnswer) {
    return;
  }
  const answer = pendingAnswer;
  pendingAnswer = null;
  await applyRemoteSdp(answer, 'answer');
}

async function applyRemoteSdp(sdp: CallSdp, role: 'offer' | 'answer'): Promise<void> {
  if (!peer) {
    await startPeer(snapshot.role ?? (role === 'offer' ? 'callee' : 'caller'));
  } else if (peerStarting) {
    await peerStarting;
  }
  if (!peer || !snapshot.callId) {
    if (role === 'answer') {
      pendingAnswer = sdp;
    }
    return;
  }

  if (role === 'answer') {
    if (remoteAnswerApplied || peer.signalingState === 'stable') {
      if (!remoteAnswerApplied && peer.signalingState === 'stable') {
        pendingAnswer = sdp;
      }
      return;
    }
    if (peer.signalingState !== 'have-local-offer') {
      pendingAnswer = sdp;
      return;
    }
    await peer.setRemoteDescription(sdp);
    remoteAnswerApplied = true;
    remoteReady = true;
    await flushIce();
    return;
  }

  if (remoteOfferApplied || peer.signalingState !== 'stable') {
    return;
  }
  await peer.setRemoteDescription(sdp);
  remoteOfferApplied = true;
  remoteReady = true;
  await flushIce();
  const answer = await peer.createAnswer();
  await peer.setLocalDescription(answer);
  emitCallAnswer({ callId: snapshot.callId, sdp: answer });
}

async function handleRemoteSdp(sdp: CallSdp, role: 'offer' | 'answer'): Promise<void> {
  try {
    await enqueueSdp(() => applyRemoteSdp(sdp, role));
  } catch (error) {
    setSnapshot({ error: sdpErrorMessage(error) });
  }
}

export async function startOutgoingCall(conversationId: string, peerName: string): Promise<string> {
  if (snapshot.phase !== 'idle' && snapshot.phase !== 'ended') {
    throw new Error('Already in a call');
  }
  if (!isWebRtcAvailable()) {
    if (Platform.OS === 'web') {
      throw new Error(
        'Video calls on a phone need HTTPS. Open the HTTPS address https://192.168.1.172:8443/login.',
      );
    }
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
    setCallTranslationAudioTrack(getLocalAudioTrack(localStream));
    primeCallTranslation(getSessionSnapshot().user?.activeLanguage ?? 'en');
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
    primeCallTranslation(getSessionSnapshot().user?.activeLanguage ?? 'en');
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
  setCallTranslationMuted(muted);
}

export async function setCallLanguage(language: string): Promise<void> {
  await changeCallLanguage(language);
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
  setCallTranslationAudioTrack(getLocalAudioTrack(next));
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

function isActiveCallParticipant(callId: string): boolean {
  return snapshot.callId === callId && (snapshot.phase === 'connecting' || snapshot.phase === 'active');
}

async function onAccepted(payload: CallAcceptedPayload) {
  if (payload.callId !== snapshot.callId) {
    return;
  }

  if (snapshot.role === 'callee') {
    if (snapshot.phase === 'incoming') {
      resetToIdle();
      return;
    }
    if (snapshot.phase !== 'connecting' && snapshot.phase !== 'active') {
      return;
    }
  } else if (snapshot.role === 'caller') {
    if (snapshot.phase !== 'outgoing' && snapshot.phase !== 'connecting') {
      return;
    }
    setSnapshot({ phase: 'connecting' });
  } else {
    return;
  }

  try {
    await startPeer(snapshot.role);
    maybeStartTranslation();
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
  prepareCallTranslation(getSessionSnapshot().user?.activeLanguage ?? 'en');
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
      if (isActiveCallParticipant(payload.callId)) {
        void handleRemoteSdp(payload.sdp, 'offer');
      }
    }),
    subscribeCallAnswer((payload: CallSdpPayload) => {
      if (isActiveCallParticipant(payload.callId)) {
        void handleRemoteSdp(payload.sdp, 'answer');
      }
    }),
    subscribeCallIce((payload: CallIcePayload) => {
      if (!isActiveCallParticipant(payload.callId)) {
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
    subscribeCallTranslated((payload) => {
      handleTranslatedSpeech(payload);
    }),
    subscribeCallTranslationStatus((payload) => {
      handleTranslationStatus(payload);
    }),
  ];
  const unsubscribeTranslation = subscribeCallTranslation((translation) => {
    setSnapshot({
      translationState: translation.state,
      translationMessage: translation.message,
      translationLanguage: translation.language,
      muteOriginalAudio: translation.muteOriginalAudio,
    });
  });
  unsubscribers.push(unsubscribeTranslation);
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
