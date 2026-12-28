import { config } from "../config";

export type SynthesizedSpeech = {
  audioBase64: string;
  mimeType: string;
};

export type SpeechService = {
  synthesize(text: string, language: string): Promise<SynthesizedSpeech | null>;
};

const TRANSLATE_TTS_URL = "https://translate.google.com/translate_tts";
const TTS_CHUNK_LIMIT = 180;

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
    case "hi":
      return "hi-IN";
    case "fr":
      return "fr-FR";
    case "ar":
      return "ar-XA";
    case "bn":
      return "bn-IN";
    case "ja":
      return "ja-JP";
    case "ko":
      return "ko-KR";
    case "de":
      return "de-DE";
    case "ta":
      return "ta-IN";
    case "te":
      return "te-IN";
    case "mr":
      return "mr-IN";
    case "gu":
      return "gu-IN";
    case "kn":
      return "kn-IN";
    case "ml":
      return "ml-IN";
    case "pa":
      return "pa-IN";
    case "ur":
      return "ur-IN";
    default:
      return language;
  }
}

export function translateTtsLanguage(language: string): string {
  if (language === "zh") {
    return "zh-CN";
  }
  if (language === "pt") {
    return "pt-BR";
  }
  return language;
}

export function chunkSpeechText(text: string, limit = TTS_CHUNK_LIMIT): string[] {
  const normalized = text.trim().replace(/\s+/g, " ");
  if (!normalized) {
    return [];
  }
  if (normalized.length <= limit) {
    return [normalized];
  }

  const chunks: string[] = [];
  let remaining = normalized;
  while (remaining.length > limit) {
    const window = remaining.slice(0, limit);
    const breakAt = Math.max(window.lastIndexOf(" "), window.lastIndexOf("।"), window.lastIndexOf("."));
    const size = breakAt >= 40 ? breakAt : limit;
    chunks.push(remaining.slice(0, size).trim());
    remaining = remaining.slice(size).trim();
  }
  if (remaining) {
    chunks.push(remaining);
  }
  return chunks;
}

function createDefaultSpeechService(): SpeechService {
  if (config.speechProvider === "mock") {
    return createMockSpeechService();
  }
  if (config.speechProvider === "google" && config.speechApiKey) {
    return createGoogleSpeechService(config.speechTtsUrl, config.speechApiKey);
  }
  return createTranslateSpeechService();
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

export function createTranslateSpeechService(): SpeechService {
  return {
    async synthesize(text, language) {
      const chunks = chunkSpeechText(text);
      if (chunks.length === 0) {
        return null;
      }

      const parts: Buffer[] = [];
      for (const chunk of chunks) {
        const params = new URLSearchParams({
          ie: "UTF-8",
          client: "tw-ob",
          tl: translateTtsLanguage(language),
          q: chunk,
        });
        const response = await fetch(`${TRANSLATE_TTS_URL}?${params.toString()}`, {
          headers: {
            "User-Agent": "Mozilla/5.0",
            Referer: "https://translate.google.com/",
          },
        });
        if (!response.ok) {
          throw new Error(`Speech provider returned ${response.status}`);
        }
        const audio = Buffer.from(await response.arrayBuffer());
        if (audio.length < 64) {
          throw new Error("Speech provider returned no audio");
        }
        parts.push(audio);
      }

      return {
        audioBase64: Buffer.concat(parts).toString("base64"),
        mimeType: "audio/mpeg",
      };
    },
  };
}
