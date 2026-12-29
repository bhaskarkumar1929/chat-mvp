export type SpeechCaptureHandle = {
  stop: () => void;
};

export function isSpeechCaptureAvailable(): boolean {
  return false;
}

export function startSpeechCapture(_options: {
  track: { id?: string };
  onUtterance: (wavBase64: string) => void;
  onError: (message: string) => void;
}): SpeechCaptureHandle | null {
  return null;
}
