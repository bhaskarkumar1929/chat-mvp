import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { isWebRtcAvailable, type CallMediaStream } from '@/calls/webrtc';

type VideoViewProps = {
  stream: CallMediaStream | null;
  muted?: boolean;
  mirror?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function VideoView({ stream, mirror = false, style }: VideoViewProps) {
  const streamURL = stream?.toURL?.();
  if (!isWebRtcAvailable() || !streamURL) {
    return <View style={[styles.container, style]} />;
  }

  // Loaded only when the native WebRTC module is present.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { RTCView } = require('react-native-webrtc') as typeof import('react-native-webrtc');

  return (
    <View style={[styles.container, style]}>
      <RTCView streamURL={streamURL} mirror={mirror} objectFit="cover" style={styles.video} zOrder={mirror ? 1 : 0} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  video: {
    width: '100%',
    height: '100%',
  },
});
