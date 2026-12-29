import { describe, expect, it } from 'vitest';

import { isSpeechCaptureAvailable } from '../src/calls/speech-capture';
import {
  isSpeechRecognitionAvailable,
  liveSpeechTrack,
  recognitionLanguage,
  speechTranscript,
} from '../src/calls/speech-recognition';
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

  it('reports call audio capture availability without throwing', () => {
    expect(typeof isSpeechCaptureAvailable()).toBe('boolean');
  });

  it('keeps a live call audio track for speech recognition', () => {
    expect(liveSpeechTrack({ id: 'mic', kind: 'audio', readyState: 'live' })?.id).toBe('mic');
    expect(liveSpeechTrack({ id: 'cam', kind: 'video', readyState: 'live' })).toBeNull();
    expect(liveSpeechTrack({ id: 'mic', kind: 'audio', readyState: 'ended' })).toBeNull();
  });

  it('reads the recognized transcript text', () => {
    expect(speechTranscript({ 0: { transcript: '  नमस्ते Alice  ' } })).toBe('नमस्ते Alice');
    expect(speechTranscript({ 0: { transcript: '   ' } })).toBe('');
  });
});
