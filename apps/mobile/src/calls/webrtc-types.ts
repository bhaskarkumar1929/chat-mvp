import type { CallIceCandidate, CallSdp, IceServer } from '@chat-mvp/shared';

export type CallTrack = {
  kind: string;
  enabled: boolean;
  stop: () => void;
  _switchCamera?: () => void;
};

export type CallMediaStream = {
  id: string;
  toURL?: () => string;
  getTracks: () => CallTrack[];
  getAudioTracks: () => CallTrack[];
  getVideoTracks: () => CallTrack[];
};

export type PeerConnectionHandle = {
  readonly signalingState: string;
  addStream: (stream: CallMediaStream) => void;
  createOffer: () => Promise<CallSdp>;
  createAnswer: () => Promise<CallSdp>;
  setLocalDescription: (sdp: CallSdp) => Promise<void>;
  setRemoteDescription: (sdp: CallSdp) => Promise<void>;
  addIceCandidate: (candidate: CallIceCandidate) => Promise<void>;
  close: () => void;
};

export type PeerConnectionHandlers = {
  onIceCandidate: (candidate: CallIceCandidate | null) => void;
  onRemoteStream: (stream: CallMediaStream) => void;
  onConnectionState: (state: string) => void;
};

export type CreatePeerConnection = (
  iceServers: IceServer[],
  handlers: PeerConnectionHandlers,
) => PeerConnectionHandle;
