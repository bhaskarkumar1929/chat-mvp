import { createElement, useEffect, useRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { CallMediaStream } from '@/calls/webrtc';

type VideoViewProps = {
  stream: CallMediaStream | null;
  muted?: boolean;
  mirror?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function VideoView({ stream, muted = false, mirror = false, style }: VideoViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const node = videoRef.current;
    if (!node) {
      return;
    }
    node.srcObject = (stream as unknown as MediaStream) ?? null;
    node.muted = muted;
    void node.play().catch(() => undefined);
  }, [muted, stream]);

  return (
    <View style={[styles.container, style]}>
      {createElement('video', {
        ref: videoRef,
        autoPlay: true,
        playsInline: true,
        muted,
        style: {
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: mirror ? 'scaleX(-1)' : undefined,
          backgroundColor: '#000',
        },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: '#000',
  },
});
