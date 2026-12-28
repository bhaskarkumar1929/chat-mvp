export type SpeechRecognitionHandle = {
  stop: () => void;
};

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function recognitionLanguage(language: string): string {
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
    case 'kn':
      return 'kn-IN';
    case 'ml':
      return 'ml-IN';
    case 'pa':
      return 'pa-Guru-IN';
    case 'ur':
      return 'ur-IN';
    default:
      return language;
  }
}

export function isSpeechRecognitionAvailable(): boolean {
  const scope = globalThis as typeof globalThis & {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return Boolean(scope.SpeechRecognition || scope.webkitSpeechRecognition);
}

export function startSpeechRecognition(options: {
  language: string;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
}): SpeechRecognitionHandle | null {
  const scope = globalThis as typeof globalThis & {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  const Recognition = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  if (!Recognition) {
    return null;
  }

  const recognition = new Recognition();
  recognition.lang = recognitionLanguage(options.language);
  recognition.continuous = true;
  recognition.interimResults = true;
  let stopped = false;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;

  const restart = () => {
    if (stopped) {
      return;
    }
    if (restartTimer) {
      clearTimeout(restartTimer);
    }
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (stopped) {
        return;
      }
      try {
        recognition.start();
      } catch {
        failures += 1;
        if (failures >= 4) {
          options.onError('Speech recognition stopped.');
          return;
        }
        restart();
      }
    }, 250);
  };

  recognition.onresult = (event) => {
    failures = 0;
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      const text = result?.[0]?.transcript?.trim();
      if (result?.isFinal && text) {
        options.onFinal(text);
      }
    }
  };
  recognition.onerror = (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') {
      return;
    }
    if (event.error === 'audio-capture' || event.error === 'network') {
      failures += 1;
      if (failures < 4) {
        return;
      }
    }
    options.onError(
      event.error === 'not-allowed' ? 'Microphone speech recognition was blocked.' : 'Speech recognition failed.',
    );
  };
  recognition.onend = () => {
    restart();
  };

  try {
    recognition.start();
  } catch {
    return null;
  }

  return {
    stop() {
      stopped = true;
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      recognition.onend = null;
      recognition.stop();
    },
  };
}
