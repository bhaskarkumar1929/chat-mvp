import type { CallEndedReason } from '@chat-mvp/shared';

export function callEndedLabel(reason: CallEndedReason | null): string {
  switch (reason) {
    case 'reject':
      return 'Call declined';
    case 'busy':
      return 'User is busy';
    case 'timeout':
      return 'No answer';
    case 'unavailable':
      return 'User is unavailable';
    case 'disconnect':
      return 'Call ended';
    case 'cancel':
      return 'Call cancelled';
    case 'hangup':
      return 'Call ended';
    default:
      return 'Call ended';
  }
}

export function callPhaseLabel(phase: string, peerName: string): string {
  switch (phase) {
    case 'outgoing':
      return `Calling ${peerName}…`;
    case 'incoming':
      return `${peerName} is calling`;
    case 'connecting':
      return 'Connecting…';
    case 'active':
      return peerName;
    default:
      return peerName;
  }
}
