export type LanguageOption = {
  code: string;
  englishName: string;
  nativeName: string;
};

export const LANGUAGES: readonly LanguageOption[] = [
  { code: "en", englishName: "English", nativeName: "English" },
  { code: "zh", englishName: "Chinese", nativeName: "中文" },
  { code: "hi", englishName: "Hindi", nativeName: "हिन्दी" },
  { code: "es", englishName: "Spanish", nativeName: "Español" },
  { code: "fr", englishName: "French", nativeName: "Français" },
  { code: "ar", englishName: "Arabic", nativeName: "العربية" },
  { code: "bn", englishName: "Bengali", nativeName: "বাংলা" },
  { code: "pt", englishName: "Portuguese", nativeName: "Português" },
  { code: "ru", englishName: "Russian", nativeName: "Русский" },
  { code: "ur", englishName: "Urdu", nativeName: "اردو" },
  { code: "id", englishName: "Indonesian", nativeName: "Bahasa Indonesia" },
  { code: "de", englishName: "German", nativeName: "Deutsch" },
  { code: "ja", englishName: "Japanese", nativeName: "日本語" },
  { code: "sw", englishName: "Swahili", nativeName: "Kiswahili" },
  { code: "mr", englishName: "Marathi", nativeName: "मराठी" },
  { code: "te", englishName: "Telugu", nativeName: "తెలుగు" },
  { code: "tr", englishName: "Turkish", nativeName: "Türkçe" },
  { code: "ta", englishName: "Tamil", nativeName: "தமிழ்" },
  { code: "vi", englishName: "Vietnamese", nativeName: "Tiếng Việt" },
  { code: "ko", englishName: "Korean", nativeName: "한국어" },
  { code: "it", englishName: "Italian", nativeName: "Italiano" },
  { code: "fa", englishName: "Persian", nativeName: "فارسی" },
  { code: "pl", englishName: "Polish", nativeName: "Polski" },
  { code: "uk", englishName: "Ukrainian", nativeName: "Українська" },
  { code: "ml", englishName: "Malayalam", nativeName: "മലയാളം" },
  { code: "kn", englishName: "Kannada", nativeName: "ಕನ್ನಡ" },
  { code: "gu", englishName: "Gujarati", nativeName: "ગુજરાતી" },
  { code: "pa", englishName: "Punjabi", nativeName: "ਪੰਜਾਬੀ" },
  { code: "my", englishName: "Burmese", nativeName: "မြန်မာ" },
  { code: "th", englishName: "Thai", nativeName: "ไทย" },
  { code: "nl", englishName: "Dutch", nativeName: "Nederlands" },
  { code: "ro", englishName: "Romanian", nativeName: "Română" },
  { code: "hu", englishName: "Hungarian", nativeName: "Magyar" },
  { code: "cs", englishName: "Czech", nativeName: "Čeština" },
  { code: "el", englishName: "Greek", nativeName: "Ελληνικά" },
  { code: "sv", englishName: "Swedish", nativeName: "Svenska" },
  { code: "he", englishName: "Hebrew", nativeName: "עברית" },
  { code: "da", englishName: "Danish", nativeName: "Dansk" },
  { code: "fi", englishName: "Finnish", nativeName: "Suomi" },
  { code: "no", englishName: "Norwegian", nativeName: "Norsk" },
  { code: "sk", englishName: "Slovak", nativeName: "Slovenčina" },
  { code: "bg", englishName: "Bulgarian", nativeName: "Български" },
  { code: "hr", englishName: "Croatian", nativeName: "Hrvatski" },
  { code: "sr", englishName: "Serbian", nativeName: "Српски" },
  { code: "ms", englishName: "Malay", nativeName: "Bahasa Melayu" },
  { code: "tl", englishName: "Filipino", nativeName: "Filipino" },
  { code: "ne", englishName: "Nepali", nativeName: "नेपाली" },
  { code: "si", englishName: "Sinhala", nativeName: "සිංහල" },
  { code: "am", englishName: "Amharic", nativeName: "አማርኛ" },
  { code: "km", englishName: "Khmer", nativeName: "ខ្មែរ" },
] as const;

export const LANGUAGE_CODES = LANGUAGES.map((language) => language.code);

export const DEFAULT_LANGUAGE = "en";
export const MAX_PREFERRED_LANGUAGES = 1;

const LANGUAGE_BY_CODE = new Map(LANGUAGES.map((language) => [language.code, language]));

export function isSupportedLanguage(code: string): boolean {
  return LANGUAGE_BY_CODE.has(code);
}

export function languageEnglishName(code: string | null | undefined): string {
  if (!code) {
    return "Unknown";
  }
  return LANGUAGE_BY_CODE.get(code)?.englishName ?? code;
}

export function languageNativeName(code: string | null | undefined): string {
  if (!code) {
    return "Unknown";
  }
  return LANGUAGE_BY_CODE.get(code)?.nativeName ?? code;
}
