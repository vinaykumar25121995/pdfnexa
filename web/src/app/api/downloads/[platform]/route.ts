import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface DownloadTarget {
  id: 'windows' | 'mac' | 'android' | 'iphone';
  label: string;
  filename: string;
  mimeType: string;
  candidates: string[];
}

const TARGETS: Record<string, DownloadTarget> = {
  windows: {
    id: 'windows',
    label: 'Windows Desktop App (.exe)',
    filename: 'PDFsphere-Windows-Setup.exe',
    mimeType: 'application/octet-stream',
    candidates: [
      'desktop/dist/PDFsphere-Windows-Setup.exe',
      'web/public/downloads/PDFsphere-Windows-Setup.exe',
      'public/downloads/PDFsphere-Windows-Setup.exe',
    ],
  },
  win: {
    id: 'windows',
    label: 'Windows Desktop App (.exe)',
    filename: 'PDFsphere-Windows-Setup.exe',
    mimeType: 'application/octet-stream',
    candidates: [
      'desktop/dist/PDFsphere-Windows-Setup.exe',
      'web/public/downloads/PDFsphere-Windows-Setup.exe',
      'public/downloads/PDFsphere-Windows-Setup.exe',
    ],
  },
  desktop: {
    id: 'windows',
    label: 'Windows Desktop App (.exe)',
    filename: 'PDFsphere-Windows-Setup.exe',
    mimeType: 'application/octet-stream',
    candidates: [
      'desktop/dist/PDFsphere-Windows-Setup.exe',
      'web/public/downloads/PDFsphere-Windows-Setup.exe',
      'public/downloads/PDFsphere-Windows-Setup.exe',
    ],
  },
  android: {
    id: 'android',
    label: 'Android App (.apk)',
    filename: 'PDFsphere-Android.apk',
    mimeType: 'application/vnd.android.package-archive',
    candidates: [
      'mobile/android/app/build/outputs/apk/release/PDFsphere-Android-release.apk',
      'mobile/android/app/build/outputs/apk/debug/PDFsphere-Android-debug.apk',
      'mobile/dist/PDFsphere-Android.apk',
      'web/public/downloads/PDFsphere-Android.apk',
      'public/downloads/PDFsphere-Android.apk',
    ],
  },
  apk: {
    id: 'android',
    label: 'Android App (.apk)',
    filename: 'PDFsphere-Android.apk',
    mimeType: 'application/vnd.android.package-archive',
    candidates: [
      'mobile/android/app/build/outputs/apk/release/PDFsphere-Android-release.apk',
      'mobile/android/app/build/outputs/apk/debug/PDFsphere-Android-debug.apk',
      'mobile/dist/PDFsphere-Android.apk',
      'web/public/downloads/PDFsphere-Android.apk',
      'public/downloads/PDFsphere-Android.apk',
    ],
  },
  mac: {
    id: 'mac',
    label: 'Mac App Builder Kit (.zip)',
    filename: 'PDFsphere-Mac-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: [
      'mobile/dist/PDFsphere-Mac-App-Kit.zip',
      'web/public/downloads/PDFsphere-Mac-App-Kit.zip',
      'public/downloads/PDFsphere-Mac-App-Kit.zip',
    ],
  },
  macos: {
    id: 'mac',
    label: 'Mac App Builder Kit (.zip)',
    filename: 'PDFsphere-Mac-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: [
      'mobile/dist/PDFsphere-Mac-App-Kit.zip',
      'web/public/downloads/PDFsphere-Mac-App-Kit.zip',
      'public/downloads/PDFsphere-Mac-App-Kit.zip',
    ],
  },
  iphone: {
    id: 'iphone',
    label: 'iPhone Xcode App Kit (.zip)',
    filename: 'PDFsphere-iPhone-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: [
      'mobile/dist/PDFsphere-iPhone-App-Kit.zip',
      'web/public/downloads/PDFsphere-iPhone-App-Kit.zip',
      'public/downloads/PDFsphere-iPhone-App-Kit.zip',
    ],
  },
  ios: {
    id: 'iphone',
    label: 'iPhone Xcode App Kit (.zip)',
    filename: 'PDFsphere-iPhone-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: [
      'mobile/dist/PDFsphere-iPhone-App-Kit.zip',
      'web/public/downloads/PDFsphere-iPhone-App-Kit.zip',
      'public/downloads/PDFsphere-iPhone-App-Kit.zip',
    ],
  },
};

function resolveSearchRoots(): string[] {
  const cwd = process.cwd();
  const candidates = [cwd, path.resolve(cwd, '..'), path.resolve(cwd, '..', '..')];
  const ordered: string[] = [];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'desktop')) || fs.existsSync(path.join(dir, 'web', 'public', 'downloads'))) {
      if (!ordered.includes(dir)) ordered.push(dir);
    }
  }
  for (const dir of candidates) {
    if (!ordered.includes(dir)) ordered.push(dir);
  }
  return ordered;
}

function findArtifact(target: DownloadTarget): { filePath: string; sizeBytes: number } | null {
  const roots = resolveSearchRoots();
  for (const root of roots) {
    for (const rel of target.candidates) {
      const abs = path.join(root, rel);
      try {
        const stat = fs.statSync(abs);
        if (stat.isFile() && stat.size > 0) {
          return { filePath: abs, sizeBytes: stat.size };
        }
      } catch {
        // try next candidate
      }
    }
  }
  return null;
}

function createFileRangeStream(filePath: string, startOffset: number, totalLength: number): ReadableStream<Uint8Array> {
  const CHUNK_SIZE = 256 * 1024;
  let handle: fsp.FileHandle | null = null;
  let pos = startOffset;
  let remaining = totalLength;

  return new ReadableStream<Uint8Array>({
    async start() {
      handle = await fsp.open(filePath, 'r');
    },
    async pull(controller) {
      try {
        if (!handle || remaining <= 0) {
          if (handle) {
            await handle.close();
            handle = null;
          }
          controller.close();
          return;
        }
        const toRead = Math.min(CHUNK_SIZE, remaining);
        const buf = Buffer.allocUnsafe(toRead);
        const { bytesRead } = await handle.read(buf, 0, toRead, pos);
        if (bytesRead <= 0) {
          await handle.close();
          handle = null;
          controller.close();
          return;
        }
        pos += bytesRead;
        remaining -= bytesRead;
        controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, bytesRead));
        if (remaining <= 0) {
          await handle.close();
          handle = null;
          controller.close();
        }
      } catch (err) {
        if (handle) {
          await handle.close().catch(() => {});
          handle = null;
        }
        controller.error(err);
      }
    },
    async cancel() {
      if (handle) {
        await handle.close().catch(() => {});
        handle = null;
      }
    },
  });
}

export async function HEAD(_req: NextRequest, context: { params: Promise<{ platform: string }> }) {
  const { platform } = await context.params;
  const key = String(platform || '').toLowerCase();
  const target = TARGETS[key];
  if (!target) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const found = findArtifact(target);
  if (!found) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response(null, {
    status: 200,
    headers: {
      'Content-Type': target.mimeType,
      'Content-Length': String(found.sizeBytes),
      'Accept-Ranges': 'bytes',
      'Content-Disposition': `attachment; filename="${target.filename}"`,
      'Cache-Control': 'public, max-age=0, must-revalidate, no-transform',
    },
  });
}

export async function GET(req: NextRequest, context: { params: Promise<{ platform: string }> }) {
  const { platform } = await context.params;
  const key = String(platform || '').toLowerCase();

  if (key === 'status' || key === 'manifest') {
    const canonical = [TARGETS.windows, TARGETS.mac, TARGETS.android, TARGETS.iphone];
    const items = canonical.map((t) => {
      const found = findArtifact(t);
      return {
        id: t.id,
        label: t.label,
        filename: t.filename,
        available: Boolean(found),
        sizeBytes: found ? found.sizeBytes : 0,
        downloadUrl: `/api/downloads/${t.id}`,
      };
    });
    return Response.json({ apps: items });
  }

  const target = TARGETS[key];
  if (!target) {
    return Response.json(
      { error: `Unknown app download target: ${key}` },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const found = findArtifact(target);
  if (!found) {
    return Response.json(
      { error: `${target.label} package is not built on the server yet.` },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${found.sizeBytes}` },
      });
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(found.sizeBytes - 1, Number(match[2])) : found.sizeBytes - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= found.sizeBytes) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${found.sizeBytes}` },
      });
    }
    const partLen = end - start + 1;
    const stream = createFileRangeStream(found.filePath, start, partLen);
    return new Response(stream, {
      status: 206,
      headers: {
        'Content-Type': target.mimeType,
        'Content-Length': String(partLen),
        'Content-Range': `bytes ${start}-${end}/${found.sizeBytes}`,
        'Accept-Ranges': 'bytes',
        'Content-Disposition': `attachment; filename="${target.filename}"`,
        'Cache-Control': 'public, max-age=0, must-revalidate, no-transform',
      },
    });
  }

  const rawMode = req.nextUrl.searchParams.get('raw') === '1';
  const responseContentType = rawMode ? 'application/x-pdfsphere-package' : target.mimeType;
  const extraHeaders: Record<string, string> = {
    'Content-Type': responseContentType,
    'Content-Length': String(found.sizeBytes),
    'Accept-Ranges': 'bytes',
    'X-File-Size': String(found.sizeBytes),
    'X-File-Name': target.filename,
    'Cache-Control': 'public, max-age=0, must-revalidate, no-transform',
  };
  if (!rawMode) {
    extraHeaders['Content-Disposition'] = `attachment; filename="${target.filename}"`;
  }

  // For files <= 40 MB return contiguous Uint8Array so Next.js preserves exact Content-Length cleanly;
  // for larger installers stream via fs.promises pull reader.
  if (found.sizeBytes <= 40 * 1024 * 1024) {
    const data = await fsp.readFile(found.filePath);
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: extraHeaders,
    });
  }

  const stream = createFileRangeStream(found.filePath, 0, found.sizeBytes);
  return new Response(stream, {
    status: 200,
    headers: extraHeaders,
  });
}
