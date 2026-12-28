let queue: Promise<void> = Promise.resolve();
let currentAudio: HTMLAudioElement | null = null;
let unlocked = false;

export function speechLanguage(language: string): string {
  switch (language) {
    case 'en':
      return 'en-US';
    case 'es':
      return 'es-ES';
    case 'zh':
      return 'zh-CN';
    case 'pt':
      return 'pt-BR';
    case 'hi':
      return 'hi-IN';
    case 'fr':
      return 'fr-FR';
    case 'ar':
      return 'ar-SA';
    case 'bn':
      return 'bn-IN';
    case 'ja':
      return 'ja-JP';
    case 'ko':
      return 'ko-KR';
    case 'de':
      return 'de-DE';
    case 'ta':
      return 'ta-IN';
    case 'te':
      return 'te-IN';
    case 'mr':
      return 'mr-IN';
    case 'gu':
      return 'gu-IN';
    case 'ur':
      return 'ur-IN';
    default:
      return language;
  }
}

export function unlockCallAudio(): void {
  if (unlocked || typeof Audio === 'undefined') {
    return;
  }
  unlocked = true;
  const silent = new Audio(
    'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=',
  );
  silent.volume = 0;
  void silent.play().catch(() => {
    unlocked = false;
  });
  globalThis.speechSynthesis?.getVoices();
}

function playAudio(audioBase64: string, mimeType: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
    currentAudio = audio;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      if (currentAudio === audio) {
        currentAudio = null;
      }
      if (error) {
        reject(error);
        return;
      }
      resolve();
    };
    audio.onended = () => finish();
    audio.onerror = () => finish(new Error('Unable to play translated audio'));
    void audio.play().catch((error: unknown) => {
      finish(error instanceof Error ? error : new Error('Unable to play translated audio'));
    });
  });
}

function pickVoice(language: string): SpeechSynthesisVoice | undefined {
  const voices = globalThis.speechSynthesis?.getVoices() ?? [];
  const wanted = speechLanguage(language).toLowerCase();
  const prefix = language.toLowerCase();
  return (
    voices.find((voice) => voice.lang.toLowerCase() === wanted) ??
    voices.find((voice) => voice.lang.toLowerCase().startsWith(`${prefix}-`) || voice.lang.toLowerCase() === prefix)
  );
}

function waitForVoices(): Promise<void> {
  if (!globalThis.speechSynthesis) {
    return Promise.resolve();
  }
  if (globalThis.speechSynthesis.getVoices().length > 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(), 400);
    globalThis.speechSynthesis.addEventListener(
      'voiceschanged',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

async function speakText(text: string, language: string): Promise<void> {
  if (!globalThis.speechSynthesis) {
    throw new Error('Speech playback is unavailable');
  }
  await waitForVoices();
  await new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = speechLanguage(language);
    const voice = pickVoice(language);
    if (voice) {
      utterance.voice = voice;
    }
    const timer = setTimeout(() => {
      globalThis.speechSynthesis?.cancel();
      reject(new Error('Translated speech timed out'));
    }, Math.min(20000, Math.max(4000, text.length * 120)));
    utterance.onend = () => {
      clearTimeout(timer);
      resolve();
    };
    utterance.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Unable to speak translated text'));
    };
    globalThis.speechSynthesis?.speak(utterance);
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
