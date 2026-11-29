import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN_KEY = 'harmony_auth_token';
const isNative = Platform.OS === 'ios' || Platform.OS === 'android';

export async function getToken(): Promise<string | null> {
  if (!isNative) return AsyncStorage.getItem('token');

  const saved = await SecureStore.getItemAsync(TOKEN_KEY);
  if (saved) return saved;

  // Move tokens saved by older versions of the app out of AsyncStorage.
  const oldToken = await AsyncStorage.getItem('token');
  if (oldToken) {
    await SecureStore.setItemAsync(TOKEN_KEY, oldToken);
    await AsyncStorage.removeItem('token');
  }
  return oldToken;
}

export async function saveSession(token: string, user: unknown): Promise<void> {
  if (isNative) {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
    await AsyncStorage.removeItem('token');
  } else {
    await AsyncStorage.setItem('token', token);
  }
  await AsyncStorage.setItem('user', JSON.stringify(user));
}

export async function clearSession(): Promise<void> {
  if (isNative) await SecureStore.deleteItemAsync(TOKEN_KEY);
  await AsyncStorage.multiRemove(['token', 'user']);
}
