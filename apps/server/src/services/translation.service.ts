import { createHash } from "node:crypto";
import { config } from "../config";
import { redis } from "../redis";
import { shouldSkipTranslation } from "./language-detect";

export type TranslationService = {
  translate(text: string, sourceLanguage: string, targetLanguage: string): Promise<string>;
};

const inflight = new Map<string, Promise<string>>();
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 7;

let translationService: TranslationService = createDefaultTranslationService();

export function getTranslationService(): TranslationService {
  return translationService;
}

export function setTranslationService(service: TranslationService): void {
  translationService = service;
}

export function resetTranslationService(): void {
  translationService = createDefaultTranslationService();
  inflight.clear();
}

export function translationCacheKey(text: string, sourceLanguage: string, targetLanguage: string): string {
  const hash = createHash("sha256").update(text).digest("hex");
  return `translate:${hash}:${sourceLanguage}:${targetLanguage}`;
}

export async function translateText(params: {
  text: string;
  sourceLanguage: string;
  targetLanguage: string;
}): Promise<string | null> {
  const text = params.text.trim();
  if (!text || params.sourceLanguage === params.targetLanguage || shouldSkipTranslation(text)) {
    return null;
  }

  const key = translationCacheKey(text, params.sourceLanguage, params.targetLanguage);
  const cached = await readCache(key);
  if (cached) {
    return cached;
  }

  const pending = inflight.get(key);
  if (pending) {
    try {
      return await pending;
    } catch {
      return null;
    }
  }

  const request = getTranslationService()
    .translate(text, params.sourceLanguage, params.targetLanguage)
    .then(async (translated) => {
      const value = translated.trim();
      if (!value) {
        throw new Error("Empty translation");
      }
      await writeCache(key, value);
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, request);

  try {
    return await request;
  } catch {
    return null;
  }
}

async function readCache(key: string): Promise<string | null> {
  if (!redis.isOpen) {
    return null;
  }
  try {
    return await redis.get(key);
  } catch {
    return null;
  }
}

async function writeCache(key: string, value: string): Promise<void> {
  if (!redis.isOpen) {
    return;
  }
  try {
    await redis.set(key, value, { EX: CACHE_TTL_SECONDS });
  } catch {
    // Cache writes must not block delivery.
  }
}

function createDefaultTranslationService(): TranslationService {
  if (config.translationProvider === "none") {
    return {
      async translate() {
        throw new Error("Translation provider is not configured");
      },
    };
  }
  if (config.translationProvider === "http" && config.translationApiUrl) {
    return createHttpTranslationService(config.translationApiUrl, config.translationApiKey);
  }
  return createGoogleTranslationService();
}

function googleLanguageCode(code: string): string {
  if (code === "zh") {
    return "zh-CN";
  }
  return code;
}

export function createGoogleTranslationService(): TranslationService {
  return {
    async translate(text, sourceLanguage, targetLanguage) {
      const params = new URLSearchParams({
        client: "dict-chrome-ex",
        sl: googleLanguageCode(sourceLanguage),
        tl: googleLanguageCode(targetLanguage),
        q: text,
      });
      const headers = { "User-Agent": "Mozilla/5.0" };
      const endpoints = [
        `https://clients5.google.com/translate_a/t?${params.toString()}`,
        `https://translate.google.com/translate_a/single?${new URLSearchParams({
          client: "gtx",
          sl: googleLanguageCode(sourceLanguage),
          tl: googleLanguageCode(targetLanguage),
          dt: "t",
          q: text,
        }).toString()}`,
      ];

      let lastStatus = 0;
      for (const endpoint of endpoints) {
        const response = await fetch(endpoint, { headers, redirect: "manual" });
        lastStatus = response.status;
        if (!response.ok) {
          continue;
        }
        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.includes("json") && !contentType.includes("javascript") && !contentType.includes("text/plain")) {
          continue;
        }
        try {
          const translated = extractGoogleTranslation((await response.json()) as unknown);
          if (translated) {
            return translated;
          }
        } catch {
          continue;
        }
      }

      throw new Error(`Translation provider returned ${lastStatus || "no text"}`);
    },
  };
}

function extractGoogleTranslation(payload: unknown): string | null {
  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }
  if (!Array.isArray(payload) || payload.length === 0) {
    return null;
  }
  const first = payload[0];
  if (typeof first === "string" && first.trim()) {
    return first;
  }
  if (Array.isArray(first) && typeof first[0] === "string" && first[0].trim()) {
    return first[0];
  }
  return null;
}

export function createHttpTranslationService(apiUrl: string, apiKey: string): TranslationService {
  return {
    async translate(text, sourceLanguage, targetLanguage) {
      const google = apiUrl.includes("googleapis.com");
      const endpoint = google
        ? `${apiUrl.replace(/\/$/, "")}${apiUrl.includes("?") ? "&" : "?"}key=${encodeURIComponent(apiKey)}`
        : `${apiUrl.replace(/\/$/, "")}/translate`;

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          google
            ? { q: text, source: sourceLanguage, target: targetLanguage, format: "text" }
            : { q: text, source: sourceLanguage, target: targetLanguage, format: "text", api_key: apiKey || undefined },
        ),
      });

      if (!response.ok) {
        throw new Error(`Translation provider returned ${response.status}`);
      }

      const payload = (await response.json()) as {
        translatedText?: string;
        data?: { translations?: Array<{ translatedText?: string }> };
      };
      const translated = payload.translatedText ?? payload.data?.translations?.[0]?.translatedText;
      if (!translated) {
        throw new Error("Translation provider returned no text");
      }
      return translated;
    },
  };
}
