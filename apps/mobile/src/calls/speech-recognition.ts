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

function recognitionLanguage(language: string): string {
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
  recognition.interimResults = false;
  let stopped = false;

  recognition.onresult = (event) => {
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
    options.onError(event.error === 'not-allowed' ? 'Microphone speech recognition was blocked.' : 'Speech recognition failed.');
  };
  recognition.onend = () => {
    if (!stopped) {
      try {
        recognition.start();
      } catch {
        options.onError('Speech recognition stopped.');
      }
    }
  };

  try {
    recognition.start();
  } catch {
    return null;
  }

  return {
    stop() {
      stopped = true;
      recognition.onend = null;
      recognition.stop();
    },
  };
}
