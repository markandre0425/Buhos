export class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

import { handleDemoApiFetch, isDemoMode } from '@/demo/demoApi';

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  if (isDemoMode()) {
    return handleDemoApiFetch<T>(path, options);
  }

  const headers = new Headers(options.headers);
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json()
    : await res.text();

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error?: string }).error)
        : `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status, data);
  }

  return data as T;
}

export async function uploadPhotoToR2(
  projectId: string,
  category: 'dr' | 'site' | 'payment',
  blob: Blob,
  filename = 'photo.webp'
): Promise<string> {
  const form = new FormData();
  form.append('category', category);
  form.append('file', new File([blob], filename, { type: blob.type || 'image/webp' }));

  const res = await apiFetch<{ r2Key: string }>(`/api/uploads/${projectId}`, {
    method: 'POST',
    body: form,
  });
  return res.r2Key;
}
