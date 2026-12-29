import type { CallIceCandidate, CallSdp, IceServer } from '@chat-mvp/shared';

import { rankCameras } from '@/calls/camera-devices';
import type { CallMediaStream, CreatePeerConnection, PeerConnectionHandle } from '@/calls/webrtc-types';

export type { CallMediaStream, CallTrack, PeerConnectionHandle } from '@/calls/webrtc-types';

export function isWebRtcAvailable(): boolean {
  return typeof RTCPeerConnection !== 'undefined' && Boolean(globalThis.navigator?.mediaDevices?.getUserMedia);
}

function mediaError(error: unknown): Error {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return new Error('Camera and microphone permission is required for video calls.');
    }
    if (error.name === 'NotReadableError' || error.name === 'AbortError') {
      return new Error('Could not start the camera. Close other apps using it, then try Video again.');
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return new Error('No camera or microphone was found on this device.');
    }
    if (error.name === 'OverconstrainedError') {
      return new Error('This camera does not support the requested video settings.');
    }
  }
  if (error instanceof Error) {
    return error;
  }
  return new Error('Unable to access the camera and microphone.');
}

async function openMedia(constraints: MediaStreamConstraints): Promise<CallMediaStream> {
  return (await navigator.mediaDevices.getUserMedia(constraints)) as unknown as CallMediaStream;
}

async function openFallbackCamera(): Promise<CallMediaStream> {
  const devices = rankCameras(await navigator.mediaDevices.enumerateDevices());
  let lastError: unknown;
  for (const camera of devices) {
    try {
      return await openMedia({
        audio: true,
        video: { deviceId: { exact: camera.deviceId } },
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('Unable to access the camera and microphone.');
}

export async function getLocalMediaStream(): Promise<CallMediaStream> {
  if (!isWebRtcAvailable()) {
    throw new Error('This browser cannot start a video call.');
  }

  try {
    return await openMedia({ audio: true, video: true });
  } catch (error) {
    const retryable =
      error instanceof DOMException &&
      (error.name === 'NotReadableError' ||
        error.name === 'OverconstrainedError' ||
        error.name === 'NotFoundError' ||
        error.name === 'AbortError');
    if (!retryable) {
      throw mediaError(error);
    }
    try {
      return await openFallbackCamera();
    } catch (fallbackError) {
      throw mediaError(fallbackError);
    }
  }
}

export function stopMediaStream(stream: CallMediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

export function getLocalAudioTrack(stream: CallMediaStream | null): MediaStreamTrack | null {
  const track = stream?.getAudioTracks()[0];
  return track ? (track as unknown as MediaStreamTrack) : null;
}

let webFacingMode: 'user' | 'environment' = 'user';

export async function switchCamera(stream: CallMediaStream | null): Promise<CallMediaStream | null> {
  if (!stream) {
    return stream;
  }
  webFacingMode = webFacingMode === 'user' ? 'environment' : 'user';
  const audioEnabled = stream.getAudioTracks()[0]?.enabled ?? true;
  const videoEnabled = stream.getVideoTracks()[0]?.enabled ?? true;
  stopMediaStream(stream);
  let next: CallMediaStream;
  try {
    next = await openMedia({
      audio: true,
      video: { facingMode: { ideal: webFacingMode } },
    });
  } catch {
    next = await getLocalMediaStream();
  }
  next.getAudioTracks().forEach((track) => {
    track.enabled = audioEnabled;
  });
  next.getVideoTracks().forEach((track) => {
    track.enabled = videoEnabled;
  });
  return next;
}

function toCallSdp(description: RTCSessionDescriptionInit | RTCSessionDescription | null): CallSdp {
  if (!description?.sdp || !description.type) {
    throw new Error('Missing session description');
  }
  return { type: description.type, sdp: description.sdp };
}

export const createPeerConnection: CreatePeerConnection = (iceServers, handlers) => {
  const pc = new RTCPeerConnection({ iceServers: iceServers as RTCIceServer[] });
  const remote = new MediaStream();

  pc.onicecandidate = (event) => {
    if (!event.candidate) {
      handlers.onIceCandidate(null);
      return;
    }
    handlers.onIceCandidate({
      candidate: event.candidate.candidate,
      sdpMid: event.candidate.sdpMid,
      sdpMLineIndex: event.candidate.sdpMLineIndex,
      usernameFragment: event.candidate.usernameFragment,
    });
  };

  pc.ontrack = (event) => {
    event.streams[0]?.getTracks().forEach((track) => remote.addTrack(track));
    if (event.track && !remote.getTracks().includes(event.track)) {
      remote.addTrack(event.track);
    }
    handlers.onRemoteStream(remote as unknown as CallMediaStream);
  };

  pc.onconnectionstatechange = () => {
    handlers.onConnectionState(pc.connectionState);
  };

  const handle: PeerConnectionHandle = {
    get signalingState() {
      return pc.signalingState;
    },
    addStream(stream) {
      (stream as unknown as MediaStream).getTracks().forEach((track) => {
        pc.addTrack(track, stream as unknown as MediaStream);
      });
    },
    async createOffer() {
      return toCallSdp(await pc.createOffer());
    },
    async createAnswer() {
      return toCallSdp(await pc.createAnswer());
    },
    async setLocalDescription(sdp) {
      await pc.setLocalDescription(sdp);
    },
    async setRemoteDescription(sdp) {
      await pc.setRemoteDescription(sdp);
    },
    async addIceCandidate(candidate: CallIceCandidate) {
      await pc.addIceCandidate(candidate);
    },
    close() {
      pc.close();
    },
  };

  return handle;
};
