import { NativeModules, Platform } from 'react-native';
import { Passkey, type PasskeyCreateRequest, type PasskeyGetRequest } from 'react-native-passkey';
import { getToken } from './authStorage';

const API_BASE_URL = 'https://harmonyapp.us/api/auth/passkeys';

type PasskeyConfig = { rpId: string; iosReady: boolean; androidReady: boolean };
export type SavedPasskey = { credentialId: string; createdAt: string };
type Options<T> = { flowId: string; options: T };
export type PasskeySession = { token: string; user: Record<string, unknown> };

async function request<T>(path: string, method = 'GET', body?: unknown, authenticated = false): Promise<T> {
  const token = authenticated ? await getToken() : null;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Passkey request failed');
  return data as T;
}

export async function passkeysAvailable(): Promise<boolean> {
  if (!NativeModules.Passkey || !Passkey.isSupported()) return false;
  const config = await request<PasskeyConfig>('/config');
  return Platform.OS === 'ios' ? config.iosReady : Platform.OS === 'android' && config.androidReady;
}

export async function registerPasskey(password: string): Promise<void> {
  const { flowId, options } = await request<Options<PasskeyCreateRequest>>(
    '/registration/options', 'POST', { password }, true
  );
  const credential = await Passkey.create(options);
  await request('/registration/verify', 'POST', { flowId, credential }, true);
}

export async function signInWithPasskey(): Promise<PasskeySession> {
  const { flowId, options } = await request<Options<PasskeyGetRequest>>(
    '/authentication/options', 'POST'
  );
  const credential = await Passkey.get(options);
  return request<PasskeySession>('/authentication/verify', 'POST', { flowId, credential });
}

export async function listPasskeys(): Promise<SavedPasskey[]> {
  const result = await request<{ passkeys: SavedPasskey[] }>('/', 'GET', undefined, true);
  return result.passkeys;
}

export async function removePasskey(credentialId: string, password: string): Promise<void> {
  await request(`/${encodeURIComponent(credentialId)}`, 'DELETE', { password }, true);
}
