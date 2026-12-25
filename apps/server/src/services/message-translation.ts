import { DEFAULT_LANGUAGE } from "@chat-mvp/shared";
import type { Message } from "@prisma/client";
import { prisma } from "../db";
import { parseTranslations } from "../mappers";
import { shouldSkipTranslation } from "./language-detect";
import { translateText } from "./translation.service";

export async function ensureMessageTranslations<T extends Message>(message: T, targetLanguages: string[]): Promise<T> {
  const originalText = message.body;
  const sourceLanguage = message.sourceLanguage || DEFAULT_LANGUAGE;
  if (shouldSkipTranslation(originalText)) {
    return message;
  }

  const translations = parseTranslations(message.translations);
  const missing = [...new Set(targetLanguages)].filter(
    (language) => language && language !== sourceLanguage && !translations[language],
  );
  if (missing.length === 0) {
    return message;
  }

  let changed = false;
  for (const targetLanguage of missing) {
    const translated = await translateText({
      text: originalText,
      sourceLanguage,
      targetLanguage,
    });
    if (translated) {
      translations[targetLanguage] = translated;
      changed = true;
    }
  }

  if (!changed) {
    return message;
  }

  const updated = await prisma.message.update({
    where: { id: message.id },
    data: { translations },
  });
  return { ...message, translations: updated.translations };
}
