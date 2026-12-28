import { describe, expect, it } from 'vitest';

import { isSpeechRecognitionAvailable } from '../src/calls/speech-recognition';
import { languageEnglishName } from '@chat-mvp/shared';

describe('call translation language selection', () => {
  it('shows the selected call language name', () => {
    expect(languageEnglishName('en')).toBe('English');
    expect(languageEnglishName('es')).toBe('Spanish');
  });

  it('reports speech recognition availability without throwing', () => {
    expect(typeof isSpeechRecognitionAvailable()).toBe('boolean');
  });
});
