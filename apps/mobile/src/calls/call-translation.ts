import type { CallTranslatedPayload, CallTranslationStatusPayload } from '@chat-mvp/shared';
import { DEFAULT_LANGUAGE, isSupportedLanguage } from '@chat-mvp/shared';

import { updateLanguagePreferences } from '@/api/users';
import { updateSessionUser } from '@/auth/session';
import { enqueueTranslatedSpeech, stopTranslatedSpeech, unlockCallAudio } from '@/calls/speech-playback';
import {
  isSpeechRecognitionAvailable,
  startSpeechRecognition,
  type SpeechAudioTrack,
  type SpeechRecognitionHandle,
} from '@/calls/speech-recognition';
import { isSpeechCaptureAvailable, startSpeechCapture, type SpeechCaptureHandle } from '@/calls/speech-capture';
import { createClientId } from '@/chat/history';
import { emitCallLanguage, emitCallSpeech, emitCallSpeechAudio } from '@/socket/client';

export type CallTranslationState = 'idle' | 'ready' | 'translating' | 'fallback' | 'unavailable';

export type CallTranslationSnapshot = {
  state: CallTranslationState;
  message: string | null;
  language: string;
  muteOriginalAudio: boolean;
};

type Listener = (snapshot: CallTranslationSnapshot) => void;

const listeners = new Set<Listener>();

let snapshot: CallTranslationSnapshot = {
  state: 'idle',
  message: null,
  language: DEFAULT_LANGUAGE,
  muteOriginalAudio: false,
};

let activeCallId: string | null = null;
let recognition: SpeechRecognitionHandle | null = null;
let recognitionLanguage: string | null = null;
let recognitionTrackId: string | null = null;
let capture: SpeechCaptureHandle | null = null;
let captureTrackId: string | null = null;
let localAudioTrack: SpeechAudioTrack | null = null;
let muted = false;
const pendingSpeech: string[] = [];
const pendingAudio: string[] = [];

function emit() {
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function setSnapshot(patch: Partial<CallTranslationSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

export function getCallTranslationSnapshot(): CallTranslationSnapshot {
  return snapshot;
}

export function subscribeCallTranslation(listener: Listener): () => void {
  listeners.add(listener);
  listener(snapshot);
  return () => {
    listeners.delete(listener);
  };
}

function stopRecognition() {
  recognition?.stop();
  recognition = null;
  recognitionLanguage = null;
  recognitionTrackId = null;
  capture?.stop();
  capture = null;
  captureTrackId = null;
}

function currentTrackId(): string | null {
  return localAudioTrack?.id ?? null;
}

function sendSpeech(text: string) {
  if (!activeCallId || muted) {
    pendingSpeech.push(text);
    return;
  }
  emitCallSpeech({
    callId: activeCallId,
    utteranceId: createClientId(),
    text,
    sourceLanguage: snapshot.language,
  });
}

function sendSpeechAudio(audioBase64: string) {
  if (!activeCallId || muted) {
    pendingAudio.push(audioBase64);
    return;
  }
  emitCallSpeechAudio({
    callId: activeCallId,
    utteranceId: createClientId(),
    audioBase64,
    mimeType: 'audio/wav',
    sourceLanguage: snapshot.language,
  });
}

function flushPendingSpeech() {
  if (!activeCallId || muted) {
    return;
  }
  const queued = pendingSpeech.splice(0, pendingSpeech.length);
  for (const text of queued) {
    sendSpeech(text);
  }
  const queuedAudio = pendingAudio.splice(0, pendingAudio.length);
  for (const audioBase64 of queuedAudio) {
    sendSpeechAudio(audioBase64);
  }
}

function startCapture(): boolean {
  if (!localAudioTrack || !isSpeechCaptureAvailable()) {
    return false;
  }
  if (capture && captureTrackId === currentTrackId()) {
    return true;
  }
  capture?.stop();
  capture = startSpeechCapture({
    track: localAudioTrack,
    onUtterance(audioBase64) {
      if (muted) {
        return;
      }
      sendSpeechAudio(audioBase64);
    },
    onError(message) {
      setSnapshot({
        state: 'fallback',
        message: `${message} Playing original audio.`,
        muteOriginalAudio: false,
      });
    },
  });
  captureTrackId = capture ? currentTrackId() : null;
  return Boolean(capture);
}

function startRecognition() {
  if (muted) {
    return;
  }
  if (startCapture()) {
    recognition?.stop();
    recognition = null;
    recognitionLanguage = null;
    recognitionTrackId = null;
    setSnapshot({
      state: 'ready',
      message: 'Live translation is on.',
      muteOriginalAudio: snapshot.muteOriginalAudio,
    });
    return;
  }
  if (recognition && recognitionLanguage === snapshot.language && recognitionTrackId === currentTrackId()) {
    return;
  }
  stopRecognition();
  if (!isSpeechRecognitionAvailable()) {
    setSnapshot({
      state: 'unavailable',
      message: 'Speech recognition is unavailable. Playing original audio.',
      muteOriginalAudio: false,
    });
    return;
  }

  recognition = startSpeechRecognition({
    language: snapshot.language,
    audioTrack: localAudioTrack,
    onFinal(text) {
      if (muted) {
        return;
      }
      sendSpeech(text);
    },
    onError(message) {
      setSnapshot({
        state: 'fallback',
        message: `${message} Playing original audio.`,
        muteOriginalAudio: false,
      });
    },
  });
  recognitionLanguage = recognition ? snapshot.language : null;
  recognitionTrackId = recognition ? currentTrackId() : null;

  if (!recognition) {
    setSnapshot({
      state: 'unavailable',
      message: 'Speech recognition is unavailable. Playing original audio.',
      muteOriginalAudio: false,
    });
    return;
  }

  setSnapshot({
    state: 'ready',
    message: 'Live translation is on.',
    muteOriginalAudio: snapshot.muteOriginalAudio,
  });
}

export function prepareCallTranslation(language: string): void {
  setSnapshot({
    language: isSupportedLanguage(language) ? language : DEFAULT_LANGUAGE,
  });
}

export function setCallTranslationAudioTrack(track: SpeechAudioTrack | null): void {
  const nextId = track?.id ?? null;
  if (localAudioTrack === track || (localAudioTrack?.id && localAudioTrack.id === nextId)) {
    localAudioTrack = track;
    return;
  }
  localAudioTrack = track;
  if ((recognition || capture) && !muted) {
    startRecognition();
  }
}

export function primeCallTranslation(language: string): void {
  unlockCallAudio();
  muted = false;
  setSnapshot({
    language: isSupportedLanguage(language) ? language : DEFAULT_LANGUAGE,
  });
  startRecognition();
}

export function startCallTranslation(callId: string, language: string): void {
  activeCallId = callId;
  muted = false;
  unlockCallAudio();
  setSnapshot({
    language: isSupportedLanguage(language) ? language : snapshot.language,
    state: 'ready',
    message: 'Live translation is on.',
    muteOriginalAudio: false,
  });
  emitCallLanguage({ callId, language: snapshot.language });
  startRecognition();
  flushPendingSpeech();
}

export function stopCallTranslation(): void {
  stopRecognition();
  stopTranslatedSpeech();
  localAudioTrack = null;
  activeCallId = null;
  pendingSpeech.length = 0;
  pendingAudio.length = 0;
  muted = false;
  snapshot = {
    state: 'idle',
    message: null,
    language: snapshot.language,
    muteOriginalAudio: false,
  };
  emit();
}

export function setCallTranslationMuted(nextMuted: boolean): void {
  muted = nextMuted;
  if (muted) {
    stopRecognition();
    return;
  }
  if (activeCallId) {
    startRecognition();
  }
}

export async function changeCallLanguage(language: string): Promise<void> {
  if (!isSupportedLanguage(language)) {
    throw new Error('Unsupported language');
  }
  const result = await updateLanguagePreferences([language], language);
  updateSessionUser(result.user);
  setSnapshot({ language });
  if (activeCallId) {
    emitCallLanguage({ callId: activeCallId, language });
    startRecognition();
  }
}

export function handleTranslatedSpeech(payload: CallTranslatedPayload): void {
  if (!activeCallId || payload.callId !== activeCallId) {
    return;
  }
  if (payload.fallback || !payload.translatedText) {
    stopTranslatedSpeech();
    setSnapshot({
      state: payload.reason === 'same-language' ? 'ready' : 'fallback',
      message:
        payload.reason === 'same-language'
          ? 'You both selected the same language. Playing original audio.'
          : 'Translation unavailable. Playing original audio.',
      muteOriginalAudio: false,
    });
    return;
  }

  setSnapshot({
    state: 'translating',
    message: 'Playing translated speech…',
    muteOriginalAudio: true,
  });
  void enqueueTranslatedSpeech({
    text: payload.translatedText,
    language: payload.targetLanguage,
    audioBase64: payload.audioBase64,
    audioMimeType: payload.audioMimeType,
  })
    .then(() => {
      if (snapshot.state === 'translating') {
        setSnapshot({ state: 'ready', message: 'Live translation is on.' });
      }
    })
    .catch(() => {
      setSnapshot({
        state: 'fallback',
        message: 'Translated audio could not play. Playing original audio.',
        muteOriginalAudio: false,
      });
    });
}

export function handleTranslationStatus(payload: CallTranslationStatusPayload): void {
  if (!activeCallId || payload.callId !== activeCallId) {
    return;
  }
  if (payload.state === 'fallback' || payload.state === 'unavailable') {
    setSnapshot({
      state: payload.state,
      message: payload.message,
      muteOriginalAudio: false,
    });
    return;
  }
  if (payload.state === 'ready') {
    const sameLanguage = payload.listenerLanguage === payload.speakerLanguage;
    setSnapshot({
      state: 'ready',
      message: payload.message,
      muteOriginalAudio: sameLanguage ? false : snapshot.muteOriginalAudio,
    });
    return;
  }
  if (payload.state === 'translating') {
    setSnapshot({ state: 'translating', message: payload.message });
  }
}
