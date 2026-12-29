export type SpeechRecognitionHandle = {
  stop: () => void;
};

export function recognitionLanguage(language: string): string {
  return language;
}

export function isSpeechRecognitionAvailable(): boolean {
  return false;
}

export function startSpeechRecognition(_options: {
  language: string;
  audioTrack?: { id?: string } | null;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
}): SpeechRecognitionHandle | null {
  return null;
}
