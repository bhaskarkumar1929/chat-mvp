export type SpeechCaptureHandle = {
  stop: () => void;
};

type CaptureTrack = {
  kind?: string;
  readyState?: string;
  clone?: () => CaptureTrack;
  stop?: () => void;
};

const SPEECH_RMS = 0.012;
const SILENCE_MS = 1100;
const MIN_SPEECH_MS = 900;
const MAX_SPEECH_MS = 6000;
const TARGET_SAMPLE_RATE = 16_000;

export function isSpeechCaptureAvailable(): boolean {
  return typeof AudioContext !== 'undefined' || typeof webkitAudioContext !== 'undefined';
}

export function startSpeechCapture(options: {
  track: CaptureTrack;
  onUtterance: (wavBase64: string) => void;
  onError: (message: string) => void;
}): SpeechCaptureHandle | null {
  if (!isSpeechCaptureAvailable() || options.track.readyState === 'ended') {
    return null;
  }

  const AudioContextCtor = AudioContext ?? webkitAudioContext;
  if (!AudioContextCtor) {
    return null;
  }

  let ownedTrack: CaptureTrack = options.track;
  try {
    ownedTrack = options.track.clone?.() ?? options.track;
  } catch {
    ownedTrack = options.track;
  }

  const context = new AudioContextCtor();
  const stream = new MediaStream([ownedTrack as MediaStreamTrack]);
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  const silence = context.createGain();
  silence.gain.value = 0;

  let stopped = false;
  let speaking = false;
  let speechStartedAt = 0;
  let lastVoiceAt = 0;
  let chunks: Float32Array[] = [];

  const flush = () => {
    if (!speaking || chunks.length === 0) {
      speaking = false;
      chunks = [];
      return;
    }
    const durationMs = Date.now() - speechStartedAt;
    const samples = downsample(mergeChunks(chunks), context.sampleRate);
    speaking = false;
    chunks = [];
    if (durationMs < MIN_SPEECH_MS || samples.length === 0) {
      return;
    }
    options.onUtterance(encodeWavBase64(samples, TARGET_SAMPLE_RATE));
  };

  processor.onaudioprocess = (event) => {
    if (stopped) {
      return;
    }
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    const now = Date.now();
    if (rms(copy) >= SPEECH_RMS) {
      if (!speaking) {
        speaking = true;
        speechStartedAt = now;
        chunks = [];
      }
      lastVoiceAt = now;
      chunks.push(copy);
      if (now - speechStartedAt >= MAX_SPEECH_MS) {
        flush();
      }
      return;
    }
    if (speaking) {
      chunks.push(copy);
      if (now - lastVoiceAt >= SILENCE_MS) {
        flush();
      }
    }
  };

  source.connect(processor);
  processor.connect(silence);
  silence.connect(context.destination);
  void context.resume().catch(() => {
    options.onError('Call audio capture could not start.');
  });

  return {
    stop() {
      stopped = true;
      flush();
      processor.onaudioprocess = null;
      processor.disconnect();
      source.disconnect();
      silence.disconnect();
      void context.close();
      if (ownedTrack !== options.track) {
        ownedTrack.stop?.();
      }
    },
  };
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) {
    sum += samples[index] * samples[index];
  }
  return Math.sqrt(sum / samples.length);
}

function downsample(samples: Float32Array, sampleRate: number): Float32Array {
  if (sampleRate === TARGET_SAMPLE_RATE) {
    return samples;
  }
  const ratio = sampleRate / TARGET_SAMPLE_RATE;
  const length = Math.max(1, Math.round(samples.length / ratio));
  const output = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    const sourceIndex = index * ratio;
    const left = Math.floor(sourceIndex);
    const right = Math.min(samples.length - 1, left + 1);
    const fraction = sourceIndex - left;
    output[index] = samples[left] * (1 - fraction) + samples[right] * fraction;
  }
  return output;
}

function mergeChunks(chunks: Float32Array[]): Float32Array {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const merged = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function encodeWavBase64(samples: Float32Array, sampleRate: number): string {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let index = 0; index < samples.length; index += 1) {
    const clipped = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(offset, clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff, true);
    offset += 2;
  }
  const binary = new Uint8Array(bytes);
  let encoded = '';
  for (let index = 0; index < binary.length; index += 1) {
    encoded += String.fromCharCode(binary[index]);
  }
  return btoa(encoded);
}

function writeAscii(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

declare const webkitAudioContext: typeof AudioContext | undefined;
