import { DEFAULT_LANGUAGE, isSupportedLanguage } from "@chat-mvp/shared";

const LATIN_LANGUAGES = new Set([
  "en",
  "es",
  "fr",
  "pt",
  "id",
  "de",
  "sw",
  "tr",
  "vi",
  "it",
  "pl",
  "nl",
  "ro",
  "hu",
  "cs",
  "sv",
  "da",
  "fi",
  "no",
  "sk",
  "hr",
  "ms",
  "tl",
]);

const SCRIPT_LANGUAGES: Array<{ pattern: RegExp; code: string }> = [
  { pattern: /\p{Script=Devanagari}/u, code: "hi" },
  { pattern: /\p{Script=Bengali}/u, code: "bn" },
  { pattern: /\p{Script=Arabic}/u, code: "ar" },
  { pattern: /\p{Script=Cyrillic}/u, code: "ru" },
  { pattern: /\p{Script=Hangul}/u, code: "ko" },
  { pattern: /\p{Script=Hiragana}|\p{Script=Katakana}/u, code: "ja" },
  { pattern: /\p{Script=Han}/u, code: "zh" },
  { pattern: /\p{Script=Tamil}/u, code: "ta" },
  { pattern: /\p{Script=Telugu}/u, code: "te" },
  { pattern: /\p{Script=Gujarati}/u, code: "gu" },
  { pattern: /\p{Script=Kannada}/u, code: "kn" },
  { pattern: /\p{Script=Malayalam}/u, code: "ml" },
  { pattern: /\p{Script=Gurmukhi}/u, code: "pa" },
  { pattern: /\p{Script=Thai}/u, code: "th" },
  { pattern: /\p{Script=Hebrew}/u, code: "he" },
  { pattern: /\p{Script=Greek}/u, code: "el" },
  { pattern: /\p{Script=Myanmar}/u, code: "my" },
  { pattern: /\p{Script=Sinhala}/u, code: "si" },
  { pattern: /\p{Script=Khmer}/u, code: "km" },
  { pattern: /\p{Script=Ethiopic}/u, code: "am" },
];

export function shouldSkipTranslation(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return true;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return true;
  }
  return !/[\p{L}\p{N}]/u.test(trimmed);
}

export function detectSourceLanguage(text: string, senderActiveLanguage?: string | null): string {
  const hint = senderActiveLanguage && isSupportedLanguage(senderActiveLanguage) ? senderActiveLanguage : DEFAULT_LANGUAGE;

  for (const script of SCRIPT_LANGUAGES) {
    if (script.pattern.test(text)) {
      if (script.code === "hi" && (hint === "mr" || hint === "ne")) {
        return hint;
      }
      if (script.code === "ar" && (hint === "ur" || hint === "fa")) {
        return hint;
      }
      if (script.code === "ru" && (hint === "uk" || hint === "bg" || hint === "sr")) {
        return hint;
      }
      return script.code;
    }
  }

  if (LATIN_LANGUAGES.has(hint)) {
    return hint;
  }
  return DEFAULT_LANGUAGE;
}
