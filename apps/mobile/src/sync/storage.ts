import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const LAST_SYNC_KEY = 'chat.lastSyncAt';
const PENDING_KEY = 'chat.pendingSends';

export type PendingSend = {
  conversationId: string;
  clientId: string;
  body: string;
};

const memory = {
  lastSyncAt: null as string | null,
  pending: [] as PendingSend[],
};

async function readValue(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return globalThis.localStorage?.getItem(key) ?? null;
  }
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return key === LAST_SYNC_KEY ? memory.lastSyncAt : JSON.stringify(memory.pending);
  }
}

async function writeValue(key: string, value: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (value === null) {
      globalThis.localStorage?.removeItem(key);
    } else {
      globalThis.localStorage?.setItem(key, value);
    }
    return;
  }
  try {
    if (value === null) {
      await SecureStore.deleteItemAsync(key);
    } else {
      await SecureStore.setItemAsync(key, value);
    }
  } catch {
    if (key === LAST_SYNC_KEY) {
      memory.lastSyncAt = value;
    } else {
      memory.pending = value ? (JSON.parse(value) as PendingSend[]) : [];
    }
  }
}

export async function getLastSyncAt(): Promise<string | null> {
  return (await readValue(LAST_SYNC_KEY)) ?? memory.lastSyncAt;
}

export async function setLastSyncAt(value: string): Promise<void> {
  memory.lastSyncAt = value;
  await writeValue(LAST_SYNC_KEY, value);
}

export async function getPendingSends(): Promise<PendingSend[]> {
  const raw = await readValue(PENDING_KEY);
  if (!raw) {
    return memory.pending;
  }
  try {
    return JSON.parse(raw) as PendingSend[];
  } catch {
    return [];
  }
}

export async function setPendingSends(pending: PendingSend[]): Promise<void> {
  memory.pending = pending;
  await writeValue(PENDING_KEY, JSON.stringify(pending));
}

export async function enqueuePendingSend(item: PendingSend): Promise<void> {
  const pending = await getPendingSends();
  await setPendingSends([...pending.filter((entry) => entry.clientId !== item.clientId), item]);
}

export async function dequeuePendingSend(clientId: string): Promise<void> {
  const pending = await getPendingSends();
  await setPendingSends(pending.filter((entry) => entry.clientId !== clientId));
}

export async function clearSyncState(): Promise<void> {
  memory.lastSyncAt = null;
  memory.pending = [];
  await writeValue(LAST_SYNC_KEY, null);
  await writeValue(PENDING_KEY, null);
}
