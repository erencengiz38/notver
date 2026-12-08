import { upload as vercelBlobUpload } from '@vercel/blob/client';

const TOKEN_KEY = 'notver_token_simple';
const DEVICE_KEY = 'notver_device_id';

export interface AppConfig {
  blobUploads: boolean;
  realtimeMode: 'ws' | 'poll';
}

let cachedConfigPromise: Promise<AppConfig> | null = null;

export function getAppConfig(): Promise<AppConfig> {
  if (!cachedConfigPromise) {
    cachedConfigPromise = fetch('/api/config')
      .then((r) => (r.ok ? r.json() : { blobUploads: false, realtimeMode: 'ws' }))
      .catch(() => ({ blobUploads: false, realtimeMode: 'ws' }));
  }
  return cachedConfigPromise;
}

export interface UploadedBlobMeta {
  url: string;
  pathname: string;
  original_name: string;
  size_bytes: number;
  mime_type: string;
}

export async function uploadFilesViaBlobIfEnabled(files: File[]): Promise<UploadedBlobMeta[] | null> {
  const cfg = await getAppConfig();
  if (!cfg.blobUploads) return null;

  const token = getStoredToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const results: UploadedBlobMeta[] = [];
  for (const file of files) {
    const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : '.pdf';
    const rand = Math.random().toString(36).slice(2, 10);
    // Anonymous pathname so student names/numbers NEVER leak into the Blob CDN URL
    const anonPath = `works/w_${Date.now()}_${rand}${ext}`;
    const blob = await vercelBlobUpload(anonPath, file, {
      access: 'public',
      handleUploadUrl: '/api/teacher/blob-upload',
      headers,
    });
    results.push({
      url: blob.url,
      pathname: blob.pathname,
      original_name: file.name,
      size_bytes: file.size,
      mime_type: file.type || blob.contentType || 'application/octet-stream',
    });
  }
  return results;
}

export function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return 'dev_fallback';
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function getFileUrl(fileToken: string): string {
  const token = getStoredToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  return `/api/files/${encodeURIComponent(fileToken)}${qs}`;
}

export function getPptxMediaUrl(fileToken: string, mediaName: string): string {
  const token = getStoredToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  return `/api/files/${encodeURIComponent(fileToken)}/media/${encodeURIComponent(mediaName)}${qs}`;
}

export function getPptxPdfUrl(fileToken: string): string {
  const token = getStoredToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  return `/api/files/${encodeURIComponent(fileToken)}/pdf${qs}`;
}

export function getCsvExportUrl(): string {
  const token = getStoredToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : '';
  return `/api/teacher/export.xlsx${qs}`;
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('X-Device-Id')) {
    headers.set('X-Device-Id', getDeviceId());
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers, credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Hata (${res.status})`);
  return data as T;
}

export function formatScore(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return Number(val).toFixed(2).replace(/\.00$/, '');
}

export function scoreToLetter(val: number | null | undefined): {
  letter: string;
  badgeClass: string;
} {
  if (val === null || val === undefined || Number.isNaN(Number(val))) {
    return { letter: '—', badgeClass: 'bg-neutral-100 text-neutral-500 border border-neutral-200' };
  }
  const s = Number(val);
  if (s >= 96) return { letter: 'A1', badgeClass: 'bg-[#0B3954] text-white' };
  if (s >= 93) return { letter: 'A2', badgeClass: 'bg-[#104768] text-white' };
  if (s >= 90) return { letter: 'A3', badgeClass: 'bg-[#18587E] text-white' };
  if (s >= 86) return { letter: 'B1', badgeClass: 'bg-[#286C94] text-white' };
  if (s >= 80) return { letter: 'B2', badgeClass: 'bg-[#4F86B0] text-white' };
  if (s >= 75) return { letter: 'B3', badgeClass: 'bg-[#EBF3F9] text-[#0B3954] border border-[#C7DCEB]' };
  if (s >= 70) return { letter: 'C1', badgeClass: 'bg-[#F3F4F6] text-[#111827] border border-[#D1D5DB]' };
  if (s >= 65) return { letter: 'C2', badgeClass: 'bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]' };
  if (s >= 60) return { letter: 'C3', badgeClass: 'bg-[#FFEDD5] text-[#9A3412] border border-[#FED7AA]' };
  return { letter: 'F3', badgeClass: 'bg-[#991B1B] text-white' };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimeShort(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const norm = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z';
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
}
