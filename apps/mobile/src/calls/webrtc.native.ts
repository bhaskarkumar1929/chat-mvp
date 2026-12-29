import { NativeModules } from 'react-native';
import type { CallIceCandidate, CallSdp, IceServer } from '@chat-mvp/shared';

import type {
  CallMediaStream,
  CreatePeerConnection,
  PeerConnectionHandle,
} from '@/calls/webrtc-types';

export type { CallMediaStream, CallTrack, PeerConnectionHandle } from '@/calls/webrtc-types';

export function getLocalAudioTrack(_stream: CallMediaStream | null): null {
  return null;
}

type NativeWebRtc = typeof import('react-native-webrtc');

let nativeModule: NativeWebRtc | null = null;

function loadNativeWebRtc(): NativeWebRtc | null {
  if (nativeModule) {
    return nativeModule;
  }
  if (!NativeModules.WebRTCModule) {
    return null;
  }
  try {
    // Native WebRTC is unavailable in Expo Go.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loaded = require('react-native-webrtc') as NativeWebRtc;
    loaded.registerGlobals();
    nativeModule = loaded;
    return loaded;
  } catch {
    return null;
  }
}

export function isWebRtcAvailable(): boolean {
  return loadNativeWebRtc() !== null;
}

export async function getLocalMediaStream(): Promise<CallMediaStream> {
  const webrtc = loadNativeWebRtc();
  if (!webrtc) {
    throw new Error(
      'Expo Go cannot start video calls. Use Chrome on this computer, or install a development build on the phone.',
    );
  }
  try {
    return (await webrtc.mediaDevices.getUserMedia({
      audio: true,
      video: { facingMode: 'user' },
    })) as unknown as CallMediaStream;
  } catch {
    return (await webrtc.mediaDevices.getUserMedia({
      audio: true,
      video: true,
    })) as unknown as CallMediaStream;
  }
}

export function stopMediaStream(stream: CallMediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

export async function switchCamera(stream: CallMediaStream | null): Promise<CallMediaStream | null> {
  stream?.getVideoTracks()[0]?._switchCamera?.();
  return stream;
}

function toCallSdp(description: { type?: string | null; sdp?: string | null } | null): CallSdp {
  if (!description?.sdp || !description.type) {
    throw new Error('Missing session description');
  }
  return { type: description.type as CallSdp['type'], sdp: description.sdp };
}

export const createPeerConnection: CreatePeerConnection = (iceServers: IceServer[], handlers) => {
  const webrtc = loadNativeWebRtc();
  if (!webrtc) {
    throw new Error(
      'Expo Go cannot start video calls. Use Chrome on this computer, or install a development build on the phone.',
    );
  }

  const pc = new webrtc.RTCPeerConnection({ iceServers });
  const remote = new webrtc.MediaStream();

  pc.addEventListener('icecandidate', (event) => {
    const candidate = event.candidate;
    if (!candidate) {
      handlers.onIceCandidate(null);
      return;
    }
    handlers.onIceCandidate({
      candidate: candidate.candidate,
      sdpMid: candidate.sdpMid,
      sdpMLineIndex: candidate.sdpMLineIndex,
    });
  });

  pc.addEventListener('track', (event) => {
    const incoming = event.streams[0];
    if (incoming) {
      handlers.onRemoteStream(incoming as unknown as CallMediaStream);
      return;
    }
    if (event.track) {
      remote.addTrack(event.track);
    }
    handlers.onRemoteStream(remote as unknown as CallMediaStream);
  });

  pc.addEventListener('connectionstatechange', () => {
    handlers.onConnectionState(pc.connectionState);
  });

  const handle: PeerConnectionHandle = {
    get signalingState() {
      return pc.signalingState;
    },
    addStream(stream) {
      stream.getTracks().forEach((track) => {
        pc.addTrack(track as never, stream as never);
      });
    },
    async createOffer() {
      return toCallSdp(await pc.createOffer());
    },
    async createAnswer() {
      return toCallSdp(await pc.createAnswer());
    },
    async setLocalDescription(sdp) {
      await pc.setLocalDescription(sdp as never);
    },
    async setRemoteDescription(sdp) {
      await pc.setRemoteDescription(sdp as never);
    },
    async addIceCandidate(candidate: CallIceCandidate) {
      await pc.addIceCandidate(candidate as never);
    },
    close() {
      pc.close();
    },
  };

  return handle;
};
