import { getApiBase } from './web-pdf-helpers';

export type AppDownloadId = 'windows' | 'mac' | 'android' | 'iphone';

export interface AppDownloadMeta {
  id: AppDownloadId;
  label: string;
  sub: string;
  filename: string;
  mimeType: string;
  href: string;
  rawUrl: string;
  note: string;
}

export const APP_DOWNLOAD_CATALOG: AppDownloadMeta[] = [
  {
    id: 'windows',
    label: 'Windows Desktop App',
    sub: 'Installer (.exe)',
    filename: 'PDFsphere-Windows-Setup.exe',
    mimeType: 'application/vnd.microsoft.portable-executable',
    href: '/api/downloads/windows',
    rawUrl: '/api/downloads/windows?raw=1',
    note: 'Downloading PDFsphere Windows Desktop Installer (.exe)...',
  },
  {
    id: 'mac',
    label: 'Mac App',
    sub: 'macOS Kit (.zip)',
    filename: 'PDFsphere-Mac-App-Kit.zip',
    mimeType: 'application/zip',
    href: '/api/downloads/mac',
    rawUrl: '/api/downloads/mac?raw=1',
    note: 'Downloading PDFsphere Mac App Kit (.zip) with icon.icns & 1-click macOS build script...',
  },
  {
    id: 'android',
    label: 'Android App',
    sub: 'Install (.apk)',
    filename: 'PDFsphere-Android.apk',
    mimeType: 'application/vnd.android.package-archive',
    href: '/api/downloads/android',
    rawUrl: '/api/downloads/android?raw=1',
    note: 'Downloading PDFsphere Android App (.apk)...',
  },
  {
    id: 'iphone',
    label: 'iPhone App',
    sub: 'Xcode Kit (.zip)',
    filename: 'PDFsphere-iPhone-App-Kit.zip',
    mimeType: 'application/zip',
    href: '/api/downloads/iphone',
    rawUrl: '/api/downloads/iphone?raw=1',
    note: 'Downloading PDFsphere iPhone Xcode Kit (.zip) — Apple requires macOS Xcode for .ipa signing.',
  },
];

export async function downloadAppPackage(
  item: AppDownloadMeta,
  onProgress?: (pct: number | null, receivedBytes: number, totalBytes: number) => void,
): Promise<number> {
  const urls = Array.from(
    new Set([
      item.rawUrl,
      `/downloads/${item.filename}`,
      item.href,
      `${getApiBase()}/api/downloads/${item.id}?raw=1`,
    ]),
  );
  let res: Response | null = null;
  let lastStatus = 0;

  for (const url of urls) {
    try {
      const candidate = await fetch(url, { cache: 'no-store' });
      if (candidate.ok) {
        res = candidate;
        break;
      }
      lastStatus = candidate.status;
    } catch {
      // try next candidate URL
    }
  }

  if (!res || !res.ok) {
    throw new Error(`Download failed (${lastStatus || 'network'}) for ${item.filename}`);
  }

  const totalBytes = Number(res.headers.get('x-file-size') || res.headers.get('content-length') || '0');
  if (!res.body) {
    const blob = await res.blob();
    if (blob.size <= 0) throw new Error(`Received empty payload for ${item.filename}`);
    triggerBlobSave(new Blob([blob], { type: item.mimeType }), item.filename);
    onProgress?.(100, blob.size, blob.size);
    return blob.size;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      received += value.byteLength;
      const pct = totalBytes > 0 ? Math.min(99, Math.round((received / totalBytes) * 100)) : null;
      onProgress?.(pct, received, totalBytes);
    }
  }

  if (received <= 0) {
    throw new Error(`Server returned 0 bytes for ${item.filename}`);
  }

  const blob = new Blob(chunks as BlobPart[], { type: item.mimeType });
  triggerBlobSave(blob, item.filename);
  onProgress?.(100, received, totalBytes || received);
  return received;
}

function triggerBlobSave(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
