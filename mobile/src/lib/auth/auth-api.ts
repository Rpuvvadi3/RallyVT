// Auth calls for sign up / log in. Server routes live in server/src/auth/routes.js
import { Platform } from 'react-native';

import { API_URL } from '@/constants/colors';

import { saveSession } from './session';

export class AuthError extends Error {
  // Matches the server's "code" field, e.g. 'account-exists', 'invalid-code', 'invalid-credentials'
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export type ClassYear = '2027' | '2028' | '2029' | '2030' | 'grad';

export type NewAccount = {
  signupToken: string;
  firstName: string;
  lastName: string;
  password: string;
  classYear: ClassYear;
  photoUri?: string;
};

export type AuthUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  classYear?: ClassYear | null;
  photoUrl?: string | null;
};

// "hokiebird@vt.edu " -> "hokiebird"
export function toPid(value: string) {
  return value.trim().replace(/@.*$/, '').toLowerCase();
}

export function toVtEmail(pid: string) {
  return `${pid}@vt.edu`;
}

// Sends a request and turns server errors into AuthErrors with the server's message
async function request<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, init);
  } catch {
    throw new AuthError('network', `Could not reach the RallyVT server at ${API_URL}. Is it running?`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new AuthError(body.code ?? 'server', body.error ?? 'Something went wrong. Try again.');
  }
  return body as T;
}

function postJson<T>(path: string, data: object) {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

// Step 1: checks the email is free and emails a 6-digit code
export async function sendVerificationCode(pid: string): Promise<void> {
  await postJson('/auth/send-code', { pid });
}

// Step 2: checks the code; returns the token needed to finish sign up
export async function verifyCode(pid: string, code: string): Promise<string> {
  const { signupToken } = await postJson<{ signupToken: string }>('/auth/verify-code', { pid, code });
  return signupToken;
}

// Step 3: creates the account (with optional photo) and saves the session
export async function createAccount(account: NewAccount): Promise<AuthUser> {
  const form = new FormData();
  form.append('signupToken', account.signupToken);
  form.append('firstName', account.firstName);
  form.append('lastName', account.lastName);
  form.append('password', account.password);
  form.append('classYear', account.classYear);
  if (account.photoUri) {
    if (Platform.OS === 'web') {
      const blob = await (await fetch(account.photoUri)).blob();
      form.append('photo', blob, 'avatar.jpg');
    } else {
      // React Native's FormData takes { uri, name, type } for files
      form.append('photo', { uri: account.photoUri, name: 'avatar.jpg', type: 'image/jpeg' } as unknown as Blob);
    }
  }
  const { token, user } = await request<{ token: string; user: AuthUser }>('/auth/signup', {
    method: 'POST',
    body: form,
  });
  await saveSession(token, user);
  return user;
}

export async function logIn(identifier: string, password: string): Promise<AuthUser> {
  const { token, user } = await postJson<{ token: string; user: AuthUser }>('/auth/login', {
    identifier,
    password,
  });
  await saveSession(token, user);
  return user;
}

// 8+ characters with a letter, an uppercase letter, a number, and a special character
export function isValidPassword(password: string) {
  return (
    password.length >= 8 &&
    /[A-Za-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}
