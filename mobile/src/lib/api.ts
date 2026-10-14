import { File } from 'expo-file-system';

import { API_URL } from '@/constants/colors';
import { getSessionToken } from '@/lib/auth/session';

// "Authorization: Bearer <token>" for the logged-in user, or nothing if nobody is logged in.
// Every request to our server should include this so the server knows who is asking.
export async function authHeaders(): Promise<Record<string, string>> {
  const token = await getSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// Photos uploaded to our server come back as "/uploads/..." paths; turn those into full URLs
export function resolveImageUrl(url: string | null | undefined) {
  if (!url) return null;
  return url.startsWith('/') ? `${API_URL}${url}` : url;
}

// A picked photo (phone only) ready for FormData.append. On phones, fetch is Expo's (expo/fetch), which rejects the
// old React Native { uri, name, type } objects ("Unsupported FormDataPart implementation"), so attach an
// expo-file-system File instead. Its name and type come from the actual file: iPhone photos keep their original
// "IMG_1234.HEIC" name even after the picker turns them into a JPEG.
export function photoFile(uri: string): Blob {
  return new File(uri);
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number, // 0 = network error / timeout
    public body: any = null,
  ) {
    super(message);
  }
}

// JSON request to our server with the login token attached. Throws ApiError on failure.
export async function apiJson<T>(
  path: string,
  { method = 'GET', body, timeoutMs = 15000 }: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(await authHeaders()) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new ApiError("Couldn't reach the server. Check your connection.", 0);
  } finally {
    clearTimeout(timer);
  }

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    throw new ApiError(data?.error ?? `Request failed (${response.status})`, response.status, data);
  }
  return data as T;
}
