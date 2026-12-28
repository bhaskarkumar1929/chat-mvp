export type SpeechRecognitionHandle = {
  stop: () => void;
};

export function isSpeechRecognitionAvailable(): boolean {
  return false;
}

export function startSpeechRecognition(_options: {
  language: string;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
}): SpeechRecognitionHandle | null {
  return null;
}
