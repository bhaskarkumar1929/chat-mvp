import { describe, expect, it } from 'vitest';

import { isInfraredCamera, rankCameras } from '../src/calls/camera-devices';
import { callEndedLabel, callPhaseLabel } from '../src/calls/labels';

describe('call labels', () => {
  it('maps end reasons and phases to readable text', () => {
    expect(callEndedLabel('busy')).toBe('User is busy');
    expect(callEndedLabel('timeout')).toBe('No answer');
    expect(callPhaseLabel('outgoing', 'Bob')).toBe('Calling Bob…');
    expect(callPhaseLabel('incoming', 'Alice')).toBe('Alice is calling');
  });

  it('skips infrared cameras when ranking video devices', () => {
    expect(isInfraredCamera('Surface IR Camera Front')).toBe(true);
    const ranked = rankCameras([
      { deviceId: 'ir', label: 'Surface IR Camera Front', kind: 'videoinput' },
      { deviceId: 'front', label: 'Surface Camera Front', kind: 'videoinput' },
      { deviceId: 'mic', label: 'Microphone', kind: 'audioinput' },
    ]);
    expect(ranked.map((device) => device.deviceId)).toEqual(['front']);
  });
});
