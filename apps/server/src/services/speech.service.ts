import { config } from "../config";

export type SynthesizedSpeech = {
  audioBase64: string;
  mimeType: string;
};

export type SpeechService = {
  synthesize(text: string, language: string): Promise<SynthesizedSpeech | null>;
};

let speechService: SpeechService = createDefaultSpeechService();

export function getSpeechService(): SpeechService {
  return speechService;
}

export function setSpeechService(service: SpeechService): void {
  speechService = service;
}

export function resetSpeechService(): void {
  speechService = createDefaultSpeechService();
}

export function speechLanguageCode(language: string): string {
  switch (language) {
    case "en":
      return "en-US";
    case "es":
      return "es-ES";
    case "zh":
      return "zh-CN";
    case "pt":
      return "pt-BR";
    default:
      return language;
  }
}

function createDefaultSpeechService(): SpeechService {
  if (config.speechProvider === "mock") {
    return createMockSpeechService();
  }
  if (config.speechProvider === "google" && config.speechApiKey) {
    return createGoogleSpeechService(config.speechTtsUrl, config.speechApiKey);
  }
  return {
    async synthesize() {
      return null;
    },
  };
}

export function createMockSpeechService(): SpeechService {
  return {
    async synthesize(text, language) {
      const payload = Buffer.from(`mock-speech:${language}:${text}`, "utf8").toString("base64");
      return { audioBase64: payload, mimeType: "audio/wav" };
    },
  };
}

export function createGoogleSpeechService(apiUrl: string, apiKey: string): SpeechService {
  return {
    async synthesize(text, language) {
      const endpoint = `${apiUrl}${apiUrl.includes("?") ? "&" : "?"}key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: speechLanguageCode(language) },
          audioConfig: { audioEncoding: "MP3" },
        }),
      });
      if (!response.ok) {
        throw new Error(`Speech provider returned ${response.status}`);
      }
      const payload = (await response.json()) as { audioContent?: string };
      if (!payload.audioContent) {
        throw new Error("Speech provider returned no audio");
      }
      return { audioBase64: payload.audioContent, mimeType: "audio/mpeg" };
    },
  };
}
