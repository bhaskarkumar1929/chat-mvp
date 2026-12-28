let queue: Promise<void> = Promise.resolve();
let currentAudio: HTMLAudioElement | null = null;

function speechLanguage(language: string): string {
  switch (language) {
    case 'en':
      return 'en-US';
    case 'es':
      return 'es-ES';
    case 'zh':
      return 'zh-CN';
    case 'pt':
      return 'pt-BR';
    default:
      return language;
  }
}

function playAudio(audioBase64: string, mimeType: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
    currentAudio = audio;
    audio.onended = () => resolve();
    audio.onerror = () => reject(new Error('Unable to play translated audio'));
    void audio.play().catch(reject);
  });
}

function speakText(text: string, language: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!globalThis.speechSynthesis) {
      reject(new Error('Speech playback is unavailable'));
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = speechLanguage(language);
    utterance.onend = () => resolve();
    utterance.onerror = () => reject(new Error('Unable to speak translated text'));
    globalThis.speechSynthesis.speak(utterance);
  });
}

export function enqueueTranslatedSpeech(input: {
  text: string;
  language: string;
  audioBase64: string | null;
  audioMimeType: string | null;
}): Promise<void> {
  const run = queue.then(async () => {
    if (input.audioBase64 && input.audioMimeType) {
      await playAudio(input.audioBase64, input.audioMimeType);
      return;
    }
    await speakText(input.text, input.language);
  });
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function stopTranslatedSpeech(): void {
  currentAudio?.pause();
  currentAudio = null;
  globalThis.speechSynthesis?.cancel();
  queue = Promise.resolve();
}
