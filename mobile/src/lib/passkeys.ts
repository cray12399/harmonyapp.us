import { NativeModules, Platform } from 'react-native';
import { Passkey, type PasskeyCreateRequest, type PasskeyGetRequest } from 'react-native-passkey';
import { apiRequest } from './api';

type PasskeyConfig = { rpId: string; iosReady: boolean; androidReady: boolean };
export type SavedPasskey = { credentialId: string; createdAt: string };
type Options<T> = { flowId: string; options: T };
export type PasskeySession = { token: string; user: Record<string, unknown> };

function formatPasskeyError(step: string, err: unknown) {
  const e = err as {
    code?: unknown;
    name?: unknown;
    message?: unknown;
    status?: unknown;
    response?: { status?: unknown; data?: unknown };
    body?: unknown;
    responseText?: unknown;
  } | null;

  return {
    step,
    code: e?.code,
    name: e?.name,
    message: e?.message,
    stringified: String(err),
    status: e?.status ?? e?.response?.status,
    body: e?.body ?? e?.response?.data ?? e?.responseText,
  };
}

export async function passkeysAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return false;
  if (!NativeModules.Passkey || !Passkey.isSupported()) return false;
  try {
    const config = await apiRequest<PasskeyConfig>('/auth/passkeys/config', {
      authenticated: false,
    });
    return Platform.OS === 'ios' ? Boolean(config.iosReady) : Boolean(config.androidReady);
  } catch (err) {
    console.error('[PasskeyConfigError]', formatPasskeyError('config', err));
    return false;
  }
}

export async function registerPasskey(password: string): Promise<void> {
  let flowId: string;
  let options: PasskeyCreateRequest;

  try {
    const res = await apiRequest<Options<PasskeyCreateRequest>>(
      '/auth/passkeys/registration/options',
      { method: 'POST', body: { password }, authenticated: true },
    );
    flowId = res.flowId;
    options = res.options;
  } catch (err) {
    console.error('[PasskeyRegisterError]', formatPasskeyError('registration/options', err));
    throw err;
  }

  let credential: Awaited<ReturnType<typeof Passkey.create>>;
  try {
    credential = await Passkey.create(options);
  } catch (err) {
    console.error('[PasskeyRegisterError]', formatPasskeyError('Passkey.create', err));
    throw err;
  }

  try {
    await apiRequest('/auth/passkeys/registration/verify', {
      method: 'POST',
      body: { flowId, credential },
      authenticated: true,
    });
  } catch (err) {
    console.error('[PasskeyRegisterError]', formatPasskeyError('registration/verify', err));
    throw err;
  }
}

export async function signInWithPasskey(): Promise<PasskeySession> {
  let flowId: string;
  let options: PasskeyGetRequest;

  try {
    const res = await apiRequest<Options<PasskeyGetRequest>>(
      '/auth/passkeys/authentication/options',
      { method: 'POST', authenticated: false },
    );
    flowId = res.flowId;
    options = res.options;
  } catch (err) {
    console.error('[PasskeyAuthError]', formatPasskeyError('authentication/options', err));
    throw err;
  }

  let credential: Awaited<ReturnType<typeof Passkey.get>>;
  try {
    credential = await Passkey.get(options);
  } catch (err) {
    console.error('[PasskeyAuthError]', formatPasskeyError('Passkey.get', err));
    throw err;
  }

  try {
    return await apiRequest<PasskeySession>('/auth/passkeys/authentication/verify', {
      method: 'POST',
      body: { flowId, credential },
      authenticated: false,
    });
  } catch (err) {
    console.error('[PasskeyAuthError]', formatPasskeyError('authentication/verify', err));
    throw err;
  }
}

export async function listPasskeys(): Promise<SavedPasskey[]> {
  const result = await apiRequest<{ passkeys?: SavedPasskey[] }>('/auth/passkeys', {
    authenticated: true,
  });
  return Array.isArray(result.passkeys) ? result.passkeys : [];
}

export async function removePasskey(credentialId: string, password: string): Promise<void> {
  await apiRequest(`/auth/passkeys/${encodeURIComponent(credentialId)}`, {
    method: 'DELETE',
    body: { password },
    authenticated: true,
  });
}