export function unlockCallAudio(): void {}

export function enqueueTranslatedSpeech(_input: {
  text: string;
  language: string;
  audioBase64: string | null;
  audioMimeType: string | null;
}): Promise<void> {
  return Promise.reject(new Error('Translated speech playback is unavailable on this device.'));
}

export function stopTranslatedSpeech(): void {}
