import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { api } from './api';

export interface StoredPasskey {
  credentialId: string;
  createdAt?: string;
}

export const isPasskeySupportedOnBrowser = (): boolean => {
  try {
    return browserSupportsWebAuthn();
  } catch {
    return false;
  }
};

export const fetchPasskeyConfig = async () => {
  const res = await fetch('/api/auth/passkeys/config');
  return res.json();
};

export const listUserPasskeys = async (): Promise<StoredPasskey[]> => {
  const data = await api<{ passkeys?: StoredPasskey[] }>('/api/auth/passkeys');
  return Array.isArray(data?.passkeys) ? data.passkeys : [];
};

export const registerPasskeyWithFingerprint = async (password: string) => {
  const { flowId, options } = await api<{ flowId: string; options: any }>(
    '/api/auth/passkeys/registration/options',
    {
      method: 'POST',
      body: { password },
    }
  );

  const credential = await startRegistration({ optionsJSON: options });

  return api<{ message: string; credentialId: string }>(
    '/api/auth/passkeys/registration/verify',
    {
      method: 'POST',
      body: { flowId, credential },
    }
  );
};

export const loginWithPasskey = async () => {
  const optRes = await fetch('/api/auth/passkeys/authentication/options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const optData = await optRes.json();
  if (!optRes.ok) {
    throw new Error(optData.error || 'Could not start passkey sign-in');
  }

  const credential = await startAuthentication({ optionsJSON: optData.options });

  const verifyRes = await fetch('/api/auth/passkeys/authentication/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flowId: optData.flowId, credential }),
  });
  const verifyData = await verifyRes.json();
  if (!verifyRes.ok) {
    throw new Error(verifyData.error || 'Passkey sign-in failed');
  }

  return verifyData as { message: string; token: string; user: any };
};

export const deleteUserPasskey = async (credentialId: string, password: string) => {
  return api<{ message: string }>(
    `/api/auth/passkeys/${encodeURIComponent(credentialId)}`,
    {
      method: 'DELETE',
      body: { password },
    }
  );
};