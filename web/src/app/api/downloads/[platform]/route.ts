import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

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
    mimeType: 'application/vnd.microsoft.portable-executable',
    candidates: ['desktop/dist/PDFsphere-Windows-Setup.exe'],
  },
  win: {
    id: 'windows',
    label: 'Windows Desktop App (.exe)',
    filename: 'PDFsphere-Windows-Setup.exe',
    mimeType: 'application/vnd.microsoft.portable-executable',
    candidates: ['desktop/dist/PDFsphere-Windows-Setup.exe'],
  },
  desktop: {
    id: 'windows',
    label: 'Windows Desktop App (.exe)',
    filename: 'PDFsphere-Windows-Setup.exe',
    mimeType: 'application/vnd.microsoft.portable-executable',
    candidates: ['desktop/dist/PDFsphere-Windows-Setup.exe'],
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
    ],
  },
  mac: {
    id: 'mac',
    label: 'Mac App Builder Kit (.zip)',
    filename: 'PDFsphere-Mac-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: ['mobile/dist/PDFsphere-Mac-App-Kit.zip'],
  },
  macos: {
    id: 'mac',
    label: 'Mac App Builder Kit (.zip)',
    filename: 'PDFsphere-Mac-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: ['mobile/dist/PDFsphere-Mac-App-Kit.zip'],
  },
  iphone: {
    id: 'iphone',
    label: 'iPhone Xcode App Kit (.zip)',
    filename: 'PDFsphere-iPhone-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: ['mobile/dist/PDFsphere-iPhone-App-Kit.zip'],
  },
  ios: {
    id: 'iphone',
    label: 'iPhone Xcode App Kit (.zip)',
    filename: 'PDFsphere-iPhone-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: ['mobile/dist/PDFsphere-iPhone-App-Kit.zip'],
  },
};

function resolveRepoRoot(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'desktop'))) return cwd;
  return path.resolve(cwd, '..');
}

function findArtifact(target: DownloadTarget): { filePath: string; sizeBytes: number } | null {
  const root = resolveRepoRoot();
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
  return null;
}

export async function HEAD(_req: NextRequest, context: { params: Promise<{ platform: string }> }) {
  const { platform } = await context.params;
  const key = String(platform || '').toLowerCase();
  const target = TARGETS[key];
  if (!target) {
    return new NextResponse(null, { status: 404 });
  }
  const found = findArtifact(target);
  if (!found) {
    return new NextResponse(null, { status: 404 });
  }
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Content-Type': target.mimeType,
      'Content-Length': String(found.sizeBytes),
      'Content-Disposition': `attachment; filename="${target.filename}"`,
      'Cache-Control': 'no-store',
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
    return NextResponse.json({ apps: items });
  }

  const target = TARGETS[key];
  if (!target) {
    return NextResponse.json({ error: `Unknown app download target: ${key}` }, { status: 404 });
  }

  const found = findArtifact(target);
  if (!found) {
    return NextResponse.json(
      { error: `${target.label} package is not built on the server yet.` },
      { status: 404 },
    );
  }

  const nodeStream = fs.createReadStream(found.filePath);
  req.signal.addEventListener('abort', () => {
    nodeStream.destroy();
  });

  const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
  return new NextResponse(webStream, {
    status: 200,
    headers: {
      'Content-Type': target.mimeType,
      'Content-Length': String(found.sizeBytes),
      'Content-Disposition': `attachment; filename="${target.filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
