import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';

export const runtime = 'nodejs';

const FONT_FILE_ALLOWLIST: Record<string, string[]> = {
  Arial_R: ['arial.ttf'],
  Arial_B: ['arialbd.ttf'],
  Arial_I: ['ariali.ttf'],
  Arial_BI: ['arialbi.ttf'],

  Calibri_R: ['calibri.ttf'],
  Calibri_B: ['calibrib.ttf'],
  Calibri_I: ['calibrii.ttf'],
  Calibri_BI: ['calibriz.ttf'],

  TimesNewRoman_R: ['times.ttf'],
  TimesNewRoman_B: ['timesbd.ttf'],
  TimesNewRoman_I: ['timesi.ttf'],
  TimesNewRoman_BI: ['timesbi.ttf'],

  Georgia_R: ['georgia.ttf'],
  Georgia_B: ['georgiab.ttf'],
  Georgia_I: ['georgiai.ttf'],
  Georgia_BI: ['georgiaz.ttf'],

  Cambria_R: ['georgia.ttf', 'times.ttf'],
  Cambria_B: ['cambriab.ttf', 'georgiab.ttf'],
  Cambria_I: ['cambriai.ttf', 'georgiai.ttf'],
  Cambria_BI: ['cambriaz.ttf', 'georgiaz.ttf'],

  SegoeUI_R: ['segoeui.ttf'],
  SegoeUI_B: ['segoeuib.ttf'],
  SegoeUI_I: ['segoeuii.ttf'],
  SegoeUI_BI: ['segoeuiz.ttf'],

  Verdana_R: ['verdana.ttf'],
  Verdana_B: ['verdanab.ttf'],
  Verdana_I: ['verdanai.ttf'],
  Verdana_BI: ['verdanaz.ttf'],

  Tahoma_R: ['tahoma.ttf'],
  Tahoma_B: ['tahomabd.ttf'],
  Tahoma_I: ['ariali.ttf', 'tahoma.ttf'],
  Tahoma_BI: ['arialbi.ttf', 'tahomabd.ttf'],

  TrebuchetMS_R: ['trebuc.ttf'],
  TrebuchetMS_B: ['trebucbd.ttf'],
  TrebuchetMS_I: ['trebucit.ttf'],
  TrebuchetMS_BI: ['trebucbi.ttf'],

  CourierNew_R: ['cour.ttf'],
  CourierNew_B: ['courbd.ttf'],
  CourierNew_I: ['couri.ttf'],
  CourierNew_BI: ['courbi.ttf'],

  Consolas_R: ['consola.ttf'],
  Consolas_B: ['consolab.ttf'],
  Consolas_I: ['consolai.ttf'],
  Consolas_BI: ['consolaz.ttf'],
};

const FONT_DIRS = [
  'C:\\Windows\\Fonts',
  '/usr/share/fonts/truetype/msttcorefonts',
  '/usr/share/fonts/truetype/liberation',
  '/System/Library/Fonts/Supplemental',
];

const memoryCache = new Map<string, Buffer>();

export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get('key') || '';
  const candidates = FONT_FILE_ALLOWLIST[key];
  if (!candidates) {
    return NextResponse.json({ error: 'Unknown font key' }, { status: 404 });
  }

  let data = memoryCache.get(key);
  if (!data) {
    for (const fileName of candidates) {
      for (const dir of FONT_DIRS) {
        const fullPath = path.join(dir, fileName);
        try {
          data = await fs.readFile(fullPath);
          memoryCache.set(key, data);
          break;
        } catch {
          // try next candidate
        }
      }
      if (data) break;
    }
  }

  if (!data) {
    return NextResponse.json({ error: 'System font unavailable' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      'Content-Type': 'font/ttf',
      'Cache-Control': 'public, max-age=86400, immutable',
    },
  });
}
