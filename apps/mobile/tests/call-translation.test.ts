import { describe, expect, it } from 'vitest';

import { isSpeechRecognitionAvailable, recognitionLanguage } from '../src/calls/speech-recognition';
import { speechLanguage } from '../src/calls/speech-playback';
import { languageEnglishName } from '@chat-mvp/shared';

describe('call translation language selection', () => {
  it('shows the selected call language name', () => {
    expect(languageEnglishName('en')).toBe('English');
    expect(languageEnglishName('es')).toBe('Spanish');
    expect(languageEnglishName('hi')).toBe('Hindi');
  });

  it('uses Hindi speech locales for recognition and playback', () => {
    expect(recognitionLanguage('hi')).toBe('hi-IN');
    expect(speechLanguage('hi')).toBe('hi-IN');
    expect(recognitionLanguage('en')).toBe('en-US');
  });

  it('reports speech recognition availability without throwing', () => {
    expect(typeof isSpeechRecognitionAvailable()).toBe('boolean');
  });
});
