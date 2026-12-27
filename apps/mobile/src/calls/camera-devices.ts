export type CameraDevice = {
  deviceId: string;
  label: string;
  kind: string;
};

export function isInfraredCamera(label: string): boolean {
  return /(?:^|\b)ir(?:\b|$)|infrared|windows hello/i.test(label);
}

export function rankCameras(devices: CameraDevice[]): CameraDevice[] {
  const cameras = devices.filter((device) => device.kind === 'videoinput' && device.deviceId);
  const usable = cameras.filter((device) => !isInfraredCamera(device.label));
  const pool = usable.length > 0 ? usable : cameras;

  return [...pool].sort((left, right) => scoreCamera(right.label) - scoreCamera(left.label));
}

function scoreCamera(label: string): number {
  const value = label.toLowerCase();
  if (value.includes('front') || value.includes('user') || value.includes('integrated')) {
    return 3;
  }
  if (value.includes('usb') || value.includes('webcam') || value.includes('avstream')) {
    return 2;
  }
  return 1;
}
