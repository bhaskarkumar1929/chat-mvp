export type SpeechRecognitionHandle = {
  stop: () => void;
};

export type SpeechAudioTrack = {
  id?: string;
  kind?: string;
  readyState?: string;
  clone?: () => SpeechAudioTrack;
  stop?: () => void;
};

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: (audioTrack?: SpeechAudioTrack) => void;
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

export function liveSpeechTrack(track: SpeechAudioTrack | null | undefined): SpeechAudioTrack | null {
  if (!track || track.kind === 'video' || track.readyState === 'ended') {
    return null;
  }
  return track;
}

export function speechTranscript(result: { 0?: { transcript?: string } } | undefined): string {
  return result?.[0]?.transcript?.trim() ?? '';
}

function releaseOwnedTrack(ownedTrack: SpeechAudioTrack | null, sourceTrack: SpeechAudioTrack | null | undefined): void {
  if (ownedTrack && ownedTrack !== sourceTrack) {
    ownedTrack.stop?.();
  }
}

export function startSpeechRecognition(options: {
  language: string;
  audioTrack?: SpeechAudioTrack | null;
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
  let pendingInterim = '';
  let lastSent = '';
  let ownedTrack: SpeechAudioTrack | null = null;

  const publish = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || trimmed === lastSent) {
      return;
    }
    lastSent = trimmed;
    options.onFinal(trimmed);
  };

  const flushInterim = () => {
    if (!pendingInterim) {
      return;
    }
    const text = pendingInterim;
    pendingInterim = '';
    publish(text);
  };

  const recognitionTrack = (): SpeechAudioTrack | null => {
    const source = liveSpeechTrack(options.audioTrack);
    if (!source) {
      return null;
    }
    if (ownedTrack && ownedTrack.readyState !== 'ended') {
      return ownedTrack;
    }
    try {
      ownedTrack = source.clone?.() ?? source;
    } catch {
      ownedTrack = source;
    }
    return liveSpeechTrack(ownedTrack);
  };

  const startSession = () => {
    const track = recognitionTrack();
    if (track) {
      try {
        recognition.start(track);
        return;
      } catch {
        // Older browsers only accept the default microphone.
      }
    }
    recognition.start();
  };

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
        startSession();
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
      const text = speechTranscript(result);
      if (!text) {
        continue;
      }
      if (result?.isFinal) {
        pendingInterim = '';
        publish(text);
      } else {
        pendingInterim = text;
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
    flushInterim();
    restart();
  };

  try {
    startSession();
  } catch {
    releaseOwnedTrack(ownedTrack, options.audioTrack);
    ownedTrack = null;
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
      pendingInterim = '';
      recognition.stop();
      releaseOwnedTrack(ownedTrack, options.audioTrack);
      ownedTrack = null;
    },
  };
}
