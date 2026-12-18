import { BlendMode, PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import * as fontkitMod from '@pdf-lib/fontkit';
import {
  applyExtendedPdfOperations,
  type BookmarkItem,
  type FormFieldItem,
  type ImageWatermarkItem,
  type LinkAnnotationItem,
  type ShapeItem,
} from '@/lib/pdf-suite-tools';

const fontkitInstance = ((fontkitMod as { default?: unknown }).default ?? fontkitMod) as Parameters<PDFDocument['registerFontkit']>[0];
const fontkitRegisteredDocs = new WeakSet<PDFDocument>();
const ttfFontByteCache = new Map<string, Uint8Array | null>();

export const FONT_FAMILY_OPTIONS = [
  { label: 'Helvetica / Sans', value: 'Helvetica, Arial, sans-serif' },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Calibri', value: 'Calibri, "Segoe UI", Arial, sans-serif' },
  { label: 'Segoe UI', value: '"Segoe UI", Calibri, Arial, sans-serif' },
  { label: 'Verdana', value: 'Verdana, Arial, sans-serif' },
  { label: 'Tahoma', value: 'Tahoma, Arial, sans-serif' },
  { label: 'Trebuchet MS', value: '"Trebuchet MS", Arial, sans-serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'Georgia', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Cambria', value: 'Cambria, Georgia, "Times New Roman", serif' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace' },
  { label: 'Consolas', value: 'Consolas, "Courier New", monospace' },
];

export interface EditedTextItem {
  id: string;
  pageNumber: number;
  pdfX: number;
  pdfY: number;
  pdfWidth: number;
  pdfHeight: number;
  maskPdfX?: number;
  maskPdfY?: number;
  maskPdfWidth?: number;
  maskPdfHeight?: number;
  fontSizePdf: number;
  originalText: string;
  newText: string;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  color: string;
  bgColor?: string;
  maskPatchDataUrl?: string;
  transparentBg?: boolean;
  targetPdfX?: number;
  targetPdfY?: number;
  deleted?: boolean;
  fontKnown?: boolean;
  weightExplicit?: boolean;
  source?: 'native' | 'ocr';
}

export interface FloatingTextItem {
  id: string;
  pageNumber: number;
  xRatio: number;
  yRatio: number;
  text: string;
  fontSize: number;
  fontFamily: string;
  color: string;
  bold?: boolean;
  italic?: boolean;
  rotation?: number;
}

export type ImageLayoutWrap = 'in-line' | 'square' | 'tight' | 'behind-text' | 'in-front';

export interface ImageCropInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface OverlayImageItem {
  id: string;
  pageNumber: number;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
  dataUrl: string;
  rawDataUrl?: string;
  crop?: ImageCropInsets;
  brightness?: number;
  lockAspect?: boolean;
  rotation: number;
  flipX?: boolean;
  flipY?: boolean;
  opacity?: number;
  zIndex?: number;
  wrapMode?: ImageLayoutWrap;
}

export interface ImageMaskItem {
  id: string;
  pageNumber: number;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
}

export interface HighlightItem {
  id: string;
  pageNumber: number;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
  color?: string;
  aiGenerated?: boolean;
  aiCategory?: 'concepts' | 'definitions' | 'facts' | 'stats' | 'formulas';
  aiLabel?: string;
  aiReason?: string;
  sourceText?: string;
}

export interface RedactionItem {
  id: string;
  pageNumber: number;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
}

export interface SignatureItem {
  id: string;
  pageNumber: number;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
  dataUrl: string;
  signerName?: string;
  timestamp?: string;
}

export interface WatermarkItem {
  text: string;
  opacity?: number;
  fontSize?: number;
  color?: string;
}

export interface PageNumberItem {
  prefix?: string;
  position?: 'bottom-center' | 'bottom-right' | 'top-right';
  fontSize?: number;
}

export interface PdfEditsState {
  editedTexts?: EditedTextItem[];
  floatingTexts?: FloatingTextItem[];
  images?: OverlayImageItem[];
  imageMasks?: ImageMaskItem[];
  highlights?: HighlightItem[];
  redactions?: RedactionItem[];
  signatures?: SignatureItem[];
  watermarks?: WatermarkItem[];
  imageWatermarks?: ImageWatermarkItem[];
  pageNumbers?: PageNumberItem[];
  rotations?: Record<number, number>;
  deletedPages?: number[];
  shapes?: ShapeItem[];
  links?: LinkAnnotationItem[];
  formFields?: FormFieldItem[];
  formValues?: Record<string, string | boolean>;
  bookmarks?: BookmarkItem[];
  flatten?: boolean;
  removeAllAnnotations?: boolean;
}

export interface SignatureFinding {
  index: number;
  signerName: string;
  reason: string;
  location: string;
  signedAt: string;
  filter: string;
  subFilter: string;
  byteRange: [number, number, number, number] | null;
  fileSize: number;
  coversWholeFile: boolean;
  modifiedAfterSign: boolean;
  hasCryptographicPayload: boolean;
}

export interface SignatureInspectionResult {
  signed: boolean;
  count: number;
  allByteRangesValid: boolean;
  anyModified: boolean;
  signatures: SignatureFinding[];
  summary: string;
}

export interface ExtractedTextCandidate {
  xPdf: number;
  yPdf: number;
  fontSizePdf: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  color: string;
}

export interface PdfFontMetaResult {
  fontFamily: string;
  fontKey: string;
  bold: boolean;
  italic: boolean;
  weightExplicit: boolean;
  fontKnown: boolean;
}

export function resolveFontKeyFromFamily(fontFamily = ''): { fontKey: string; known: boolean } {
  const raw = String(fontFamily || '').replace(/^[A-Z]{6}\+/, '');
  const lower = raw.toLowerCase();
  const isSansExplicit = /\bsans-serif\b|\bhelvetica\b|\barial\b|\bcalibri\b|\bsegoe\b|\bverdana\b|\btahoma\b|\btrebuc/.test(lower);
  const cleaned = lower.replace(/\bsans-serif\b/g, '');

  if (/calibri|carlito|aptos/.test(cleaned)) return { fontKey: 'Calibri', known: true };
  if (/segoe/.test(cleaned)) return { fontKey: 'SegoeUI', known: true };
  if (/consola/.test(cleaned)) return { fontKey: 'Consolas', known: true };
  if (/cour/.test(cleaned)) {
    return /courier\s*new|cournew|courps/.test(cleaned)
      ? { fontKey: 'CourierNew', known: true }
      : { fontKey: 'Courier', known: true };
  }
  if (/mono|menlo|monaco|inconsolata|firamono|sourcecode/.test(cleaned)) return { fontKey: 'CourierNew', known: false };
  if (/georgia/.test(cleaned)) return { fontKey: 'Georgia', known: true };
  if (/cambria|caladea/.test(cleaned)) return { fontKey: 'Cambria', known: true };
  if (/timesnewroman|times_new_roman|timesps|times-roman|timesroman|tinos|liberationserif|nimbusrom/.test(cleaned)) {
    return /times-roman|timesroman/.test(cleaned) && !/timesnewroman/.test(cleaned)
      ? { fontKey: 'TimesRoman', known: true }
      : { fontKey: 'TimesNewRoman', known: true };
  }
  if (/times/.test(cleaned)) return { fontKey: 'TimesNewRoman', known: true };
  if (
    /garamond|palatino|bookantiqua|baskerville|bodoni|didot|century|minion|merriweather|playfair|\bcmr\d|\bcmbx\d|\bcmti\d|\bcmmi\d/.test(cleaned) ||
    (!isSansExplicit && /\bserif\b/.test(cleaned))
  ) {
    return { fontKey: 'TimesNewRoman', known: false };
  }
  if (/verdana/.test(cleaned)) return { fontKey: 'Verdana', known: true };
  if (/tahoma/.test(cleaned)) return { fontKey: 'Tahoma', known: true };
  if (/trebuc/.test(cleaned)) return { fontKey: 'TrebuchetMS', known: true };
  if (/arial/.test(cleaned)) return { fontKey: 'Arial', known: true };
  if (/helvetica|nimbussan|texgyreheros/.test(cleaned)) return { fontKey: 'Helvetica', known: true };
  return { fontKey: 'Arial', known: false };
}

export function mapPdfFontMeta(pdfFontName = '', styleFontFamily = ''): PdfFontMetaResult {
  const cleanName = String(pdfFontName || '').replace(/^[A-Z]{6}\+/, '');
  const combined = `${cleanName} ${styleFontFamily}`.toLowerCase();
  const bold =
    /bold|black|heavy|semibold|semi-bold|demi|extrabold|xbold|\bw[6-9]\b|\b[6-9]00\b|,bold|[-_]bd\b/.test(combined);
  const italic = /italic|oblique|\bslant\b|kursiv|,italic|[-_]it\b|[-_]bi\b/.test(combined);
  const weightExplicit = bold || /regular|normal|book|roman|light|thin|\bw[1-5]\b|\b[1-5]00\b|psmt\b/.test(combined);

  // Check primary PDF font name before CSS generic fallback
  const primary = resolveFontKeyFromFamily(cleanName);
  const resolved = cleanName && (primary.known || /times|georgia|cambria|calibri|arial|helvetica|segoe|verdana|tahoma|trebuc|consol|cour|serif|mono/.test(cleanName.toLowerCase()))
    ? primary
    : resolveFontKeyFromFamily(combined);

  const familyByKey: Record<string, string> = {
    Calibri: 'Calibri, "Segoe UI", Arial, sans-serif',
    SegoeUI: '"Segoe UI", Calibri, Arial, sans-serif',
    Arial: 'Arial, Helvetica, sans-serif',
    Helvetica: 'Helvetica, Arial, sans-serif',
    Verdana: 'Verdana, Arial, sans-serif',
    Tahoma: 'Tahoma, Arial, sans-serif',
    TrebuchetMS: '"Trebuchet MS", Arial, sans-serif',
    TimesNewRoman: '"Times New Roman", Times, serif',
    TimesRoman: '"Times New Roman", Times, serif',
    Georgia: 'Georgia, "Times New Roman", serif',
    Cambria: 'Cambria, Georgia, "Times New Roman", serif',
    CourierNew: '"Courier New", Courier, monospace',
    Courier: '"Courier New", Courier, monospace',
    Consolas: 'Consolas, "Courier New", monospace',
  };

  return {
    fontFamily: familyByKey[resolved.fontKey] || 'Arial, Helvetica, sans-serif',
    fontKey: resolved.fontKey,
    bold,
    italic,
    weightExplicit,
    fontKnown: resolved.known,
  };
}

export function parseCssColorToHex(colorStr = '#111827'): string {
  const c = String(colorStr || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
  const m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) {
    return (
      '#' +
      [m[1], m[2], m[3]]
        .map((n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'))
        .join('')
    );
  }
  return '#111827';
}

export function hexToRgbTuple(hex = '#111827'): [number, number, number] {
  const clean = parseCssColorToHex(hex).slice(1);
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

export interface RegionAppearanceResult {
  inkHex: string;
  bgHex: string;
  inferredBold: boolean;
  snappedX: number;
  snappedY: number;
  snappedW: number;
  snappedH: number;
  coreTopPx?: number;
  coreBottomPx?: number;
  coreHeightPx?: number;
  strokeWidthPx?: number;
  maskPatchDataUrl?: string;
}

export function sampleCanvasBoxAppearance(
  ctx: CanvasRenderingContext2D | null,
  imgW: number,
  imgH: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): RegionAppearanceResult {
  if (!ctx || imgW <= 0 || imgH <= 0) {
    return { inkHex: '#111827', bgHex: '#ffffff', inferredBold: false, snappedX: rx, snappedY: ry, snappedW: rw, snappedH: rh };
  }
  const x0 = Math.max(0, Math.floor(rx));
  const y0 = Math.max(0, Math.floor(ry));
  const x1 = Math.min(imgW, Math.ceil(rx + Math.max(2, rw)));
  const y1 = Math.min(imgH, Math.ceil(ry + Math.max(2, rh)));
  if (x1 <= x0 || y1 <= y0) {
    return { inkHex: '#111827', bgHex: '#ffffff', inferredBold: false, snappedX: rx, snappedY: ry, snappedW: rw, snappedH: rh };
  }

  const pad = 2;
  const px0 = Math.max(0, x0 - pad);
  const py0 = Math.max(0, y0 - pad);
  const px1 = Math.min(imgW, x1 + pad);
  const py1 = Math.min(imgH, y1 + pad);
  const data = ctx.getImageData(px0, py0, px1 - px0, py1 - py0).data;
  const strideW = px1 - px0;

  const toHex = (r: number, g: number, b: number) =>
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('');

  const bgSamples: Array<[number, number, number]> = [];
  const pushEdge = (gx: number, gy: number) => {
    const lx = gx - px0;
    const ly = gy - py0;
    if (lx < 0 || ly < 0 || lx >= strideW || ly >= py1 - py0) return;
    const idx = (ly * strideW + lx) * 4;
    if (data[idx + 3] < 20) return;
    bgSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
  };
  for (let gx = px0; gx < px1; gx += 2) {
    pushEdge(gx, py0);
    pushEdge(gx, py1 - 1);
  }
  for (let gy = py0; gy < py1; gy += 2) {
    pushEdge(px0, gy);
    pushEdge(px1 - 1, gy);
  }

  let bgRgb: [number, number, number] = [255, 255, 255];
  if (bgSamples.length > 0) {
    const rs = bgSamples.map((p) => p[0]).sort((a, b) => a - b);
    const gs = bgSamples.map((p) => p[1]).sort((a, b) => a - b);
    const bs = bgSamples.map((p) => p[2]).sort((a, b) => a - b);
    const mid = Math.floor(bgSamples.length / 2);
    bgRgb = [rs[mid], gs[mid], bs[mid]];
  }

  const inkCandidates: Array<{ r: number; g: number; b: number; dist: number }> = [];
  let totalPixels = 0;
  for (let gy = y0; gy < y1; gy += 1) {
    const ly = gy - py0;
    for (let gx = x0; gx < x1; gx += 1) {
      totalPixels += 1;
      const lx = gx - px0;
      const idx = (ly * strideW + lx) * 4;
      if (data[idx + 3] < 25) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const dist = Math.hypot(r - bgRgb[0], g - bgRgb[1], b - bgRgb[2]);
      if (dist >= 34) {
        inkCandidates.push({ r, g, b, dist });
      }
    }
  }

  let inkRgb: [number, number, number] = bgRgb[0] + bgRgb[1] + bgRgb[2] < 360 ? [255, 255, 255] : [17, 24, 39];
  if (inkCandidates.length > 0) {
    inkCandidates.sort((a, b) => b.dist - a.dist);
    const coreCount = Math.min(inkCandidates.length, Math.max(2, Math.ceil(inkCandidates.length * 0.10)));
    const topSlice = inkCandidates.slice(0, coreCount);
    const rs = topSlice.map((c) => c.r).sort((a, b) => a - b);
    const gs = topSlice.map((c) => c.g).sort((a, b) => a - b);
    const bs = topSlice.map((c) => c.b).sort((a, b) => a - b);
    const mid = Math.floor(coreCount / 2);
    inkRgb = [rs[mid], gs[mid], bs[mid]];
  }

  const inkRatio = totalPixels > 0 ? inkCandidates.length / totalPixels : 0;
  return {
    inkHex: toHex(inkRgb[0], inkRgb[1], inkRgb[2]),
    bgHex: toHex(bgRgb[0], bgRgb[1], bgRgb[2]),
    inferredBold: inkRatio > 0.44,
    snappedX: x0,
    snappedY: y0,
    snappedW: x1 - x0,
    snappedH: y1 - y0,
  };
}

export function snapWordAndSampleAppearance(
  ctx: CanvasRenderingContext2D | null,
  imgW: number,
  imgH: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): RegionAppearanceResult {
  if (!ctx || imgW <= 0 || imgH <= 0) {
    return {
      inkHex: '#111827',
      bgHex: '#ffffff',
      inferredBold: false,
      snappedX: rx,
      snappedY: ry,
      snappedW: rw,
      snappedH: rh,
    };
  }

  const padX = Math.max(4, Math.round(rh * 0.35));
  const padTop = Math.max(3, Math.round(rh * 0.25));
  const padBottom = Math.max(4, Math.round(rh * 0.35));
  const sx0 = Math.max(0, Math.floor(rx - padX));
  const sy0 = Math.max(0, Math.floor(ry - padTop));
  const sx1 = Math.min(imgW, Math.ceil(rx + rw + padX));
  const sy1 = Math.min(imgH, Math.ceil(ry + rh + padBottom));
  const sw = sx1 - sx0;
  const sh = sy1 - sy0;
  if (sw <= 2 || sh <= 2) {
    return sampleCanvasBoxAppearance(ctx, imgW, imgH, rx, ry, rw, rh);
  }

  const data = ctx.getImageData(sx0, sy0, sw, sh).data;
  const toHex = (r: number, g: number, b: number) =>
    '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

  // Perimeter background median
  const bgSamples: Array<[number, number, number]> = [];
  for (let x = 0; x < sw; x += 2) {
    const t = x * 4;
    const b = ((sh - 1) * sw + x) * 4;
    if (data[t + 3] >= 20) bgSamples.push([data[t], data[t + 1], data[t + 2]]);
    if (data[b + 3] >= 20) bgSamples.push([data[b], data[b + 1], data[b + 2]]);
  }
  let bgRgb: [number, number, number] = [255, 255, 255];
  if (bgSamples.length > 0) {
    const rs = bgSamples.map((p) => p[0]).sort((a, b) => a - b);
    const gs = bgSamples.map((p) => p[1]).sort((a, b) => a - b);
    const bs = bgSamples.map((p) => p[2]).sort((a, b) => a - b);
    const mid = Math.floor(bgSamples.length / 2);
    bgRgb = [rs[mid], gs[mid], bs[mid]];
  }

  // Column ink profile inside expected vertical ink band
  const colHasInk = new Uint8Array(sw);
  const inkBandY0 = Math.max(0, Math.floor(ry - sy0 - 2));
  const inkBandY1 = Math.min(sh, Math.ceil(ry + rh - sy0 + 3));
  for (let x = 0; x < sw; x += 1) {
    for (let y = inkBandY0; y < inkBandY1; y += 1) {
      const idx = (y * sw + x) * 4;
      if (data[idx + 3] < 25) continue;
      if (Math.hypot(data[idx] - bgRgb[0], data[idx + 1] - bgRgb[1], data[idx + 2] - bgRgb[2]) >= 34) {
        colHasInk[x] = 1;
        break;
      }
    }
  }

  const origLeft = Math.max(0, Math.min(sw - 1, Math.round(rx - sx0)));
  const origRight = Math.max(origLeft + 1, Math.min(sw - 1, Math.round(rx + rw - sx0)));

  // Snap left outward across contiguous ink pixels (max 5px), stopping at gap
  let leftCol = origLeft;
  if (colHasInk[leftCol]) {
    while (leftCol > 0 && colHasInk[leftCol - 1] && origLeft - (leftCol - 1) <= padX) leftCol -= 1;
  } else {
    while (leftCol < origRight && !colHasInk[leftCol]) leftCol += 1;
  }

  // Snap right outward across contiguous ink pixels (max 5px), stopping at >=2px gap before next word
  let rightCol = origRight;
  if (colHasInk[Math.min(sw - 1, rightCol)]) {
    while (rightCol < sw - 1 && colHasInk[rightCol + 1] && (rightCol + 1) - origRight <= padX) rightCol += 1;
  } else {
    while (rightCol > leftCol && !colHasInk[rightCol]) rightCol -= 1;
  }

  if (rightCol <= leftCol) {
    return sampleCanvasBoxAppearance(ctx, imgW, imgH, rx, ry, rw, rh);
  }

  let minY = sh;
  let maxY = 0;
  let maxInkDist = 0;
  const inkCandidates: Array<{ x: number; y: number; r: number; g: number; b: number; dist: number }> = [];
  const totalPixels = Math.max(1, (rightCol - leftCol + 1) * (inkBandY1 - inkBandY0));

  for (let y = inkBandY0; y < inkBandY1; y += 1) {
    for (let x = leftCol; x <= rightCol; x += 1) {
      const idx = (y * sw + x) * 4;
      if (data[idx + 3] < 25) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const dist = Math.hypot(r - bgRgb[0], g - bgRgb[1], b - bgRgb[2]);
      if (dist >= 32) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (dist > maxInkDist) maxInkDist = dist;
        inkCandidates.push({ x, y, r, g, b, dist });
      }
    }
  }

  // Measure core glyph bounds and stroke width ignoring soft edge antialiasing
  const coreThresh = Math.max(44, maxInkDist * 0.36);
  const coreGrid = new Uint8Array(sw * sh);
  let coreMinY = sh;
  let coreMaxY = -1;
  let coreArea = 0;
  for (const c of inkCandidates) {
    if (c.dist >= coreThresh) {
      coreGrid[c.y * sw + c.x] = 1;
      coreArea += 1;
      if (c.y < coreMinY) coreMinY = c.y;
      if (c.y > coreMaxY) coreMaxY = c.y;
    }
  }
  let corePerim = 0;
  if (coreArea > 0) {
    for (let y = coreMinY; y <= coreMaxY; y += 1) {
      for (let x = leftCol; x <= rightCol; x += 1) {
        if (!coreGrid[y * sw + x]) continue;
        const leftEmpty = x === 0 || !coreGrid[y * sw + (x - 1)];
        const rightEmpty = x === sw - 1 || !coreGrid[y * sw + (x + 1)];
        const upEmpty = y === 0 || !coreGrid[(y - 1) * sw + x];
        const downEmpty = y === sh - 1 || !coreGrid[(y + 1) * sw + x];
        if (leftEmpty || rightEmpty || upEmpty || downEmpty) corePerim += 1;
      }
    }
  }

  let inkRgb: [number, number, number] = bgRgb[0] + bgRgb[1] + bgRgb[2] < 360 ? [255, 255, 255] : [17, 24, 39];
  if (inkCandidates.length > 0) {
    inkCandidates.sort((a, b) => b.dist - a.dist);
    const coreCount = Math.min(inkCandidates.length, Math.max(2, Math.ceil(inkCandidates.length * 0.10)));
    const topSlice = inkCandidates.slice(0, coreCount);
    const rs = topSlice.map((c) => c.r).sort((a, b) => a - b);
    const gs = topSlice.map((c) => c.g).sort((a, b) => a - b);
    const bs = topSlice.map((c) => c.b).sort((a, b) => a - b);
    const mid = Math.floor(coreCount / 2);
    inkRgb = [rs[mid], gs[mid], bs[mid]];
  }

  const finalY0 = minY < maxY ? sy0 + Math.max(0, minY - 1) : ry;
  const finalY1 = minY < maxY ? sy0 + Math.min(sh, maxY + 2) : ry + rh;
  const snappedX = sx0 + Math.max(0, leftCol - 1);
  const snappedW = rightCol - leftCol + 3;
  const snappedH = Math.max(rh, finalY1 - finalY0);

  // If surrounding page background is non-uniform (gradient/shading/texture), synthesize a seamless perimeter patch
  let maskPatchDataUrl: string | undefined;
  if (typeof document !== 'undefined' && snappedW >= 4 && snappedH >= 4) {
    const locTopY = Math.max(0, Math.floor(finalY0 - sy0));
    const locBotY = Math.min(sh - 1, Math.ceil(finalY0 + snappedH - sy0));
    const locL = Math.max(0, Math.floor(snappedX - sx0));
    const locR = Math.min(sw - 1, Math.ceil(snappedX + snappedW - sx0));
    const cleanColsTop: Array<[number, number, number] | null> = [];
    const cleanColsBot: Array<[number, number, number] | null> = [];
    let topSum: [number, number, number] = [0, 0, 0], topCnt = 0;
    let botSum: [number, number, number] = [0, 0, 0], botCnt = 0;

    for (let x = locL; x <= locR; x += 1) {
      const idxT = (locTopY * sw + x) * 4;
      const dT = Math.hypot(data[idxT] - bgRgb[0], data[idxT + 1] - bgRgb[1], data[idxT + 2] - bgRgb[2]);
      if (data[idxT + 3] >= 20 && dT < 28) {
        const p: [number, number, number] = [data[idxT], data[idxT + 1], data[idxT + 2]];
        cleanColsTop.push(p);
        topSum = [topSum[0] + p[0], topSum[1] + p[1], topSum[2] + p[2]];
        topCnt += 1;
      } else {
        cleanColsTop.push(null);
      }
      const idxB = (locBotY * sw + x) * 4;
      const dB = Math.hypot(data[idxB] - bgRgb[0], data[idxB + 1] - bgRgb[1], data[idxB + 2] - bgRgb[2]);
      if (data[idxB + 3] >= 20 && dB < 28) {
        const p: [number, number, number] = [data[idxB], data[idxB + 1], data[idxB + 2]];
        cleanColsBot.push(p);
        botSum = [botSum[0] + p[0], botSum[1] + p[1], botSum[2] + p[2]];
        botCnt += 1;
      } else {
        cleanColsBot.push(null);
      }
    }

    if (topCnt >= 2 && botCnt >= 2) {
      const topAvg: [number, number, number] = [topSum[0] / topCnt, topSum[1] / topCnt, topSum[2] / topCnt];
      const botAvg: [number, number, number] = [botSum[0] / botCnt, botSum[1] / botCnt, botSum[2] / botCnt];
      const deltaTB = Math.hypot(topAvg[0] - botAvg[0], topAvg[1] - botAvg[1], topAvg[2] - botAvg[2]);
      const deltaBg = Math.max(
        Math.hypot(topAvg[0] - bgRgb[0], topAvg[1] - bgRgb[1], topAvg[2] - bgRgb[2]),
        Math.hypot(botAvg[0] - bgRgb[0], botAvg[1] - bgRgb[1], botAvg[2] - bgRgb[2]),
      );
      if (deltaTB >= 10 || deltaBg >= 10) {
        const pw = Math.max(2, Math.round(snappedW));
        const ph = Math.max(2, Math.round(snappedH));
        const pc = document.createElement('canvas');
        pc.width = pw;
        pc.height = ph;
        const pctx = pc.getContext('2d');
        if (pctx) {
          const outImg = pctx.createImageData(pw, ph);
          for (let py = 0; py < ph; py += 1) {
            const vFrac = ph > 1 ? py / (ph - 1) : 0.5;
            for (let px = 0; px < pw; px += 1) {
              const colIdx = Math.min(cleanColsTop.length - 1, Math.max(0, Math.round((px / Math.max(1, pw - 1)) * (cleanColsTop.length - 1))));
              const tc = cleanColsTop[colIdx] || topAvg;
              const bc = cleanColsBot[colIdx] || botAvg;
              const oIdx = (py * pw + px) * 4;
              outImg.data[oIdx] = Math.round(tc[0] * (1 - vFrac) + bc[0] * vFrac);
              outImg.data[oIdx + 1] = Math.round(tc[1] * (1 - vFrac) + bc[1] * vFrac);
              outImg.data[oIdx + 2] = Math.round(tc[2] * (1 - vFrac) + bc[2] * vFrac);
              outImg.data[oIdx + 3] = 255;
            }
          }
          pctx.putImageData(outImg, 0, 0);
          maskPatchDataUrl = pc.toDataURL('image/png');
        }
      }
    }
  }

  const coreHeightPx = coreMaxY >= coreMinY ? coreMaxY - coreMinY + 1 : Math.max(1, maxY - minY + 1);
  const coreTopPx = coreMaxY >= coreMinY ? sy0 + coreMinY : ry;
  const coreBottomPx = coreMaxY >= coreMinY ? sy0 + coreMaxY + 1 : ry + rh;
  const strokeWidthPx = corePerim > 0 ? (2 * coreArea) / corePerim : 0;
  return {
    inkHex: toHex(inkRgb[0], inkRgb[1], inkRgb[2]),
    bgHex: toHex(bgRgb[0], bgRgb[1], bgRgb[2]),
    inferredBold: inkCandidates.length / totalPixels > 0.38,
    snappedX,
    snappedY: finalY0,
    snappedW,
    snappedH,
    coreTopPx,
    coreBottomPx,
    coreHeightPx,
    strokeWidthPx,
    maskPatchDataUrl,
  };
}

export function measureVisualWordMetrics(
  measureCtx: CanvasRenderingContext2D | null,
  word: string,
  fontFamily: string,
  bold: boolean,
  italic: boolean,
  coreHeightPdf: number,
  strokeWidthPdf: number,
  fallbackSizePdf = 11,
) {
  let ascentFrac = 0.72;
  let descentFrac = 0;
  let spanFrac = 0.72;
  const hasVisibleGlyph = /[A-Za-z0-9$€£₹%&@#?+]/.test(word);
  if (measureCtx && hasVisibleGlyph) {
    measureCtx.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}100px ${fontFamily}`;
    const tm = measureCtx.measureText(word);
    if (tm.actualBoundingBoxAscent > 0) {
      ascentFrac = tm.actualBoundingBoxAscent / 100;
      descentFrac = Math.max(0, (tm.actualBoundingBoxDescent || 0) / 100);
      spanFrac = Math.max(0.25, ascentFrac + descentFrac);
    }
  }
  const visualFontSizePdf =
    hasVisibleGlyph && coreHeightPdf >= 3 && spanFrac >= 0.25
      ? Math.max(6, coreHeightPdf / spanFrac)
      : Math.max(6, fallbackSizePdf);
  const refSize = Math.max(6, fallbackSizePdf || visualFontSizePdf);
  const strokePerEm = strokeWidthPdf > 0 ? strokeWidthPdf / refSize : 0;
  return {
    visualFontSizePdf,
    spanFrac,
    descentFrac,
    strokePerEm,
    strokeBold: strokePerEm >= 0.135,
  };
}

export interface StyleCohortCandidate {
  id: string;
  yPdf: number;
  fontSizePdf: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  color: string;
  bgColor?: string;
  fontKnown?: boolean;
  source?: 'native' | 'ocr';
}

export interface StyleManualLocks {
  color?: boolean;
  bgColor?: boolean;
  fontFamily?: boolean;
  bold?: boolean;
  italic?: boolean;
  fontSizePdf?: boolean;
}

function hexToRgb255Tuple(hex = '#111827'): [number, number, number] {
  const clean = parseCssColorToHex(hex).slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgb255ToHexStr(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Automatic Background Style, Color & Design Reconciliation Engine:
 * Compares any edited word against same-line unedited cohort peers in the same color family
 * and auto-corrects subtle color, background, font, weight, italic, or size drift.
 */
export function reconcileWordStyleConsistency(
  target: EditedTextItem,
  peerRuns: StyleCohortCandidate[],
  locks: StyleManualLocks = {},
): { corrected: EditedTextItem; adjustments: string[] } {
  if (!peerRuns || peerRuns.length === 0) {
    return { corrected: target, adjustments: [] };
  }

  const tSize = Math.max(6, target.fontSizePdf || 11);
  const tY = target.pdfY || 0;
  const tHex = parseCssColorToHex(target.color);
  const tRgb = hexToRgb255Tuple(tHex);

  let cohort = peerRuns.filter((p) => {
    if (p.id === target.id) return false;
    if (Math.abs(p.yPdf - tY) > Math.max(5, tSize * 0.45)) return false;
    if (Math.abs(p.fontSizePdf - tSize) > tSize * 0.3) return false;
    const pRgb = hexToRgb255Tuple(p.color);
    return Math.hypot(pRgb[0] - tRgb[0], pRgb[1] - tRgb[1], pRgb[2] - tRgb[2]) <= 78;
  });

  if (cohort.length === 0) {
    cohort = peerRuns.filter((p) => {
      if (p.id === target.id) return false;
      if (Math.abs(p.fontSizePdf - tSize) > tSize * 0.15) return false;
      const pRgb = hexToRgb255Tuple(p.color);
      return Math.hypot(pRgb[0] - tRgb[0], pRgb[1] - tRgb[1], pRgb[2] - tRgb[2]) <= 55;
    });
  }

  if (cohort.length === 0) {
    return { corrected: target, adjustments: [] };
  }

  // Prefer peers on the same line with the same font weight so a bold label next to regular text retains its weight
  const weightMatched = cohort.filter((p) => p.bold === target.bold);
  const styleCohort = weightMatched.length > 0 ? weightMatched : cohort;

  const next = { ...target };
  const adjustments: string[] = [];

  if (!locks.color) {
    const bgRgb = hexToRgb255Tuple(target.bgColor || '#ffffff');
    const ranked = styleCohort
      .map((p) => {
        const rgbArr = hexToRgb255Tuple(p.color);
        return {
          rgb: rgbArr,
          contrast: Math.hypot(rgbArr[0] - bgRgb[0], rgbArr[1] - bgRgb[1], rgbArr[2] - bgRgb[2]),
        };
      })
      .sort((a, b) => b.contrast - a.contrast);

    const richCount = Math.max(1, Math.ceil(ranked.length * 0.4));
    const topBand = ranked.slice(0, richCount);
    const rs = topBand.map((c) => c.rgb[0]).sort((a, b) => a - b);
    const gs = topBand.map((c) => c.rgb[1]).sort((a, b) => a - b);
    const bs = topBand.map((c) => c.rgb[2]).sort((a, b) => a - b);
    const mid = Math.floor(topBand.length / 2);
    const consensusHex = rgb255ToHexStr(rs[mid], gs[mid], bs[mid]);
    const diff = Math.hypot(rs[mid] - tRgb[0], gs[mid] - tRgb[1], bs[mid] - tRgb[2]);
    if (diff >= 4) {
      next.color = consensusHex;
      adjustments.push('color');
    }
  }

  if (!locks.bgColor) {
    const bgs = styleCohort.map((p) => p.bgColor).filter((b): b is string => Boolean(b)).map(hexToRgb255Tuple);
    if (bgs.length > 0) {
      const rs = bgs.map((c) => c[0]).sort((a, b) => a - b);
      const gs = bgs.map((c) => c[1]).sort((a, b) => a - b);
      const bs = bgs.map((c) => c[2]).sort((a, b) => a - b);
      const mid = Math.floor(bgs.length / 2);
      const consensusBg = rgb255ToHexStr(rs[mid], gs[mid], bs[mid]);
      if (parseCssColorToHex(target.bgColor || '#ffffff') !== consensusBg) {
        next.bgColor = consensusBg;
        adjustments.push('background');
      }
    }
  }

  const trustNativeMeta = Boolean(target.fontKnown && target.source !== 'ocr');

  if (!locks.fontFamily && !trustNativeMeta) {
    const counts = new Map<string, number>();
    for (const p of styleCohort) {
      counts.set(p.fontFamily, (counts.get(p.fontFamily) || 0) + 1);
    }
    let bestFont = next.fontFamily;
    let bestVotes = 0;
    for (const [k, v] of counts.entries()) {
      if (v > bestVotes) {
        bestFont = k;
        bestVotes = v;
      }
    }
    if (bestFont !== next.fontFamily && bestVotes >= Math.ceil(styleCohort.length * 0.6)) {
      next.fontFamily = bestFont;
      adjustments.push('font');
    }
  }

  if (!locks.bold && !(trustNativeMeta && target.weightExplicit)) {
    const boldVotes = cohort.filter((p) => p.bold).length;
    const boldShare = boldVotes / cohort.length;
    const majBold = boldShare >= 0.72 ? true : boldShare <= 0.28 ? false : next.bold;
    if (next.bold !== majBold && (target.source === 'ocr' || !target.weightExplicit)) {
      next.bold = majBold;
      adjustments.push('weight');
    }
  }

  if (!locks.italic && !(trustNativeMeta && target.weightExplicit)) {
    const italicVotes = cohort.filter((p) => p.italic).length;
    const italicShare = italicVotes / cohort.length;
    const majItalic = italicShare >= 0.72 ? true : italicShare <= 0.28 ? false : next.italic;
    if (next.italic !== majItalic && (target.source === 'ocr' || !target.weightExplicit)) {
      next.italic = majItalic;
      adjustments.push('italic');
    }
  }

  if (!locks.fontSizePdf && (!trustNativeMeta || target.source === 'ocr')) {
    const sizes = styleCohort.map((p) => p.fontSizePdf).sort((a, b) => a - b);
    const medSize = sizes[Math.floor(sizes.length / 2)];
    if (Math.abs(medSize - tSize) >= 0.35 && Math.abs(medSize - tSize) <= tSize * 0.28) {
      next.fontSizePdf = medSize;
      adjustments.push('size');
    }
  }

  return { corrected: next, adjustments };
}

export interface WordTokenSplit {
  word: string;
  xPdf: number;
  yPdf: number;
  widthPdf: number;
  heightPdf: number;
}

export function splitPdfItemToWordTokens(
  rawStr: string,
  xPdf: number,
  yPdf: number,
  totalWidthPdf: number,
  heightPdf: number,
  measureCtx?: CanvasRenderingContext2D | null,
): WordTokenSplit[] {
  const text = String(rawStr || '');
  if (!text.trim()) return [];
  const matches: Array<{ word: string; start: number }> = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    matches.push({ word: m[0], start: m.index });
  }
  if (matches.length <= 1) {
    return [{ word: text.trim(), xPdf, yPdf, widthPdf: Math.max(8, totalWidthPdf), heightPdf }];
  }

  const measure = (s: string) =>
    measureCtx ? Math.max(0.5, measureCtx.measureText(s).width) : Math.max(0.5, s.length);
  const fullW = Math.max(1, measure(text));

  return matches.map((tok) => {
    const prefix = text.slice(0, tok.start);
    const xOff = (measure(prefix) / fullW) * totalWidthPdf;
    const wPdf = Math.max(6, (measure(tok.word) / fullW) * totalWidthPdf);
    return {
      word: tok.word,
      xPdf: xPdf + xOff,
      yPdf,
      widthPdf: wPdf,
      heightPdf,
    };
  });
}

export function findNearestTextStyle(
  xPdf: number,
  yPdf: number,
  candidates: ExtractedTextCandidate[],
  maxDist = 120,
) {
  let best: ExtractedTextCandidate | null = null;
  let bestDist = Infinity;
  for (const cand of candidates) {
    const d = Math.hypot((cand.xPdf || 0) - xPdf, (cand.yPdf || 0) - yPdf);
    if (d < bestDist && d <= maxDist) {
      bestDist = d;
      best = cand;
    }
  }
  if (!best) {
    return {
      fontSize: 13,
      fontFamily: 'Helvetica, Arial, sans-serif',
      bold: false,
      italic: false,
      color: '#111827',
    };
  }
  return {
    fontSize: Math.max(8, Math.min(48, Math.round(best.fontSizePdf))),
    fontFamily: best.fontFamily,
    bold: best.bold,
    italic: best.italic,
    color: best.color,
  };
}

function decodePdfLiteral(raw = ''): string {
  return String(raw)
    .replace(/\\([\\()])/g, '$1')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .trim();
}

function formatPdfDate(raw = ''): string {
  const cleaned = raw.replace(/^D:/, '').trim();
  const m = cleaned.match(/^(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/);
  if (!m) return raw;
  return `${m[1]}-${m[2] || '01'}-${m[3] || '01'} ${m[4] || '00'}:${m[5] || '00'}`;
}

export function inspectPdfSignatures(input: Uint8Array | ArrayBuffer): SignatureInspectionResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length === 0) {
    return {
      signed: false,
      count: 0,
      allByteRangesValid: false,
      anyModified: false,
      signatures: [],
      summary: 'Empty PDF buffer.',
    };
  }
  const raw = new TextDecoder('latin1').decode(bytes);
  const byteRangeRegex = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g;
  const signatures: SignatureFinding[] = [];
  let match: RegExpExecArray | null;

  while ((match = byteRangeRegex.exec(raw)) !== null) {
    const br: [number, number, number, number] = [
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      Number(match[4]),
    ];
    const slice = raw.slice(Math.max(0, match.index - 1200), Math.min(raw.length, match.index + 1600));
    const subFilterMatch = slice.match(/\/SubFilter\s*\/([^\s/<>\[\]()]+)/);
    const filterMatch = slice.match(/\/Filter\s*\/([^\s/<>\[\]()]+)/);
    const nameMatch = slice.match(/\/Name\s*\(([^)]*)\)/);
    const reasonMatch = slice.match(/\/Reason\s*\(([^)]*)\)/);
    const locationMatch = slice.match(/\/Location\s*\(([^)]*)\)/);
    const dateMatch = slice.match(/\/M\s*\(([^)]*)\)/);
    const contentsMatch = slice.match(/\/Contents\s*<([0-9a-fA-F\s]+)>/);

    const coveredEnd = br[2] + br[3];
    const coversWholeFile = Math.abs(bytes.length - coveredEnd) <= 4 && br[0] === 0 && br[2] > br[1];
    const hexBody = contentsMatch ? contentsMatch[1].replace(/\s+/g, '') : '';
    const nonZeroHex = /[1-9a-fA-F]/.test(hexBody);

    signatures.push({
      index: signatures.length + 1,
      signerName: nameMatch ? decodePdfLiteral(nameMatch[1]) : 'Unknown Signer',
      reason: reasonMatch ? decodePdfLiteral(reasonMatch[1]) : '',
      location: locationMatch ? decodePdfLiteral(locationMatch[1]) : '',
      signedAt: dateMatch ? formatPdfDate(decodePdfLiteral(dateMatch[1])) : '',
      filter: filterMatch ? filterMatch[1] : 'Adobe.PPKLite',
      subFilter: subFilterMatch ? subFilterMatch[1] : 'adbe.pkcs7.detached',
      byteRange: br,
      fileSize: bytes.length,
      coversWholeFile,
      modifiedAfterSign: !coversWholeFile,
      hasCryptographicPayload: nonZeroHex,
    });
  }

  if (signatures.length === 0) {
    return {
      signed: false,
      count: 0,
      allByteRangesValid: false,
      anyModified: false,
      signatures: [],
      summary: 'No cryptographic /ByteRange digital signature found in this PDF.',
    };
  }

  const allCover = signatures.every((s) => s.coversWholeFile && s.hasCryptographicPayload);
  const anyModified = signatures.some((s) => s.modifiedAfterSign);
  return {
    signed: true,
    count: signatures.length,
    allByteRangesValid: allCover,
    anyModified,
    signatures,
    summary: anyModified
      ? `Found ${signatures.length} signature(s), but incremental changes occurred after signing.`
      : `Found ${signatures.length} digital signature(s) covering the entire PDF byte range.`,
  };
}

function dataUrlToUint8Array(dataUrl: string) {
  const commaIdx = dataUrl.indexOf(',');
  const header = dataUrl.slice(0, commaIdx).toLowerCase();
  const base64 = dataUrl.slice(commaIdx + 1);
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i += 1) {
    bytes[i] = binStr.charCodeAt(i);
  }
  const isJpeg = header.includes('image/jpeg') || header.includes('image/jpg');
  return { bytes, isJpeg };
}

interface ResolvedPdfFont {
  font: Awaited<ReturnType<PDFDocument['embedFont']>>;
  isStandard: boolean;
}

async function loadSystemTtfBytes(apiKey: string): Promise<Uint8Array | null> {
  if (ttfFontByteCache.has(apiKey)) {
    return ttfFontByteCache.get(apiKey) || null;
  }
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return null;
  }
  try {
    const res = await fetch(`/api/font?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) {
      ttfFontByteCache.set(apiKey, null);
      return null;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    ttfFontByteCache.set(apiKey, bytes);
    return bytes;
  } catch {
    ttfFontByteCache.set(apiKey, null);
    return null;
  }
}

async function resolveStandardFont(
  pdfDoc: PDFDocument,
  cache: Map<string, ResolvedPdfFont>,
  fontFamily = '',
  bold = false,
  italic = false,
): Promise<ResolvedPdfFont> {
  const { fontKey } = resolveFontKeyFromFamily(fontFamily);
  const styleSuffix = bold && italic ? 'BI' : bold ? 'B' : italic ? 'I' : 'R';
  const cacheKey = `${fontKey}_${styleSuffix}`;
  const existing = cache.get(cacheKey);
  if (existing) return existing;

  // Attempt real system TrueType embedding for Word/Windows/Web typefaces (Calibri, Arial, Times New Roman, Georgia, Segoe UI, etc.)
  const isPostScriptStandard = fontKey === 'Helvetica' || fontKey === 'TimesRoman' || fontKey === 'Courier';
  if (!isPostScriptStandard) {
    const ttfBytes = await loadSystemTtfBytes(cacheKey);
    if (ttfBytes && ttfBytes.length > 0) {
      try {
        if (!fontkitRegisteredDocs.has(pdfDoc)) {
          pdfDoc.registerFontkit(fontkitInstance);
          fontkitRegisteredDocs.add(pdfDoc);
        }
        const embeddedTtf = await pdfDoc.embedFont(ttfBytes, { subset: true });
        const result: ResolvedPdfFont = { font: embeddedTtf, isStandard: false };
        cache.set(cacheKey, result);
        return result;
      } catch {
        // Fallback to StandardFont below
      }
    }
  }

  let stdFont = StandardFonts.Helvetica;
  if (fontKey === 'TimesNewRoman' || fontKey === 'TimesRoman' || fontKey === 'Georgia' || fontKey === 'Cambria') {
    if (bold && italic) stdFont = StandardFonts.TimesRomanBoldItalic;
    else if (bold) stdFont = StandardFonts.TimesRomanBold;
    else if (italic) stdFont = StandardFonts.TimesRomanItalic;
    else stdFont = StandardFonts.TimesRoman;
  } else if (fontKey === 'CourierNew' || fontKey === 'Courier' || fontKey === 'Consolas') {
    if (bold && italic) stdFont = StandardFonts.CourierBoldOblique;
    else if (bold) stdFont = StandardFonts.CourierBold;
    else if (italic) stdFont = StandardFonts.CourierOblique;
    else stdFont = StandardFonts.Courier;
  } else {
    if (bold && italic) stdFont = StandardFonts.HelveticaBoldOblique;
    else if (bold) stdFont = StandardFonts.HelveticaBold;
    else if (italic) stdFont = StandardFonts.HelveticaOblique;
    else stdFont = StandardFonts.Helvetica;
  }
  const embedded = await pdfDoc.embedFont(stdFont);
  const result: ResolvedPdfFont = { font: embedded, isStandard: true };
  cache.set(cacheKey, result);
  return result;
}

export async function bakeImageCropDataUrl(
  rawDataUrl: string,
  crop?: ImageCropInsets,
): Promise<{ dataUrl: string; naturalWidth: number; naturalHeight: number }> {
  const img = new Image();
  img.src = rawDataUrl;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Image load failed'));
  });
  const cTop = Math.max(0, Math.min(0.45, crop?.top ?? 0));
  const cRight = Math.max(0, Math.min(0.45, crop?.right ?? 0));
  const cBottom = Math.max(0, Math.min(0.45, crop?.bottom ?? 0));
  const cLeft = Math.max(0, Math.min(0.45, crop?.left ?? 0));

  const sx = Math.round(img.width * cLeft);
  const sy = Math.round(img.height * cTop);
  const sw = Math.max(2, Math.round(img.width * Math.max(0.05, 1 - cLeft - cRight)));
  const sh = Math.max(2, Math.round(img.height * Math.max(0.05, 1 - cTop - cBottom)));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  return {
    dataUrl: canvas.toDataURL('image/png'),
    naturalWidth: sw,
    naturalHeight: sh,
  };
}

async function renderTransformImageBytes(
  dataUrl: string,
  rotation = 0,
  flipX = false,
  flipY = false,
  crop?: ImageCropInsets,
  brightness = 100,
) {
  const hasCrop = Boolean(crop && (crop.top > 0 || crop.right > 0 || crop.bottom > 0 || crop.left > 0));
  const hasBrightness = typeof brightness === 'number' && Math.abs(brightness - 100) >= 1;
  if (!rotation && !flipX && !flipY && !hasCrop && !hasBrightness) {
    return dataUrlToUint8Array(dataUrl);
  }
  const img = new Image();
  img.src = dataUrl;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Image load failed'));
  });
  const cTop = hasCrop ? Math.max(0, Math.min(0.45, crop?.top ?? 0)) : 0;
  const cRight = hasCrop ? Math.max(0, Math.min(0.45, crop?.right ?? 0)) : 0;
  const cBottom = hasCrop ? Math.max(0, Math.min(0.45, crop?.bottom ?? 0)) : 0;
  const cLeft = hasCrop ? Math.max(0, Math.min(0.45, crop?.left ?? 0)) : 0;

  const sx = Math.round(img.width * cLeft);
  const sy = Math.round(img.height * cTop);
  const sw = Math.max(2, Math.round(img.width * Math.max(0.05, 1 - cLeft - cRight)));
  const sh = Math.max(2, Math.round(img.height * Math.max(0.05, 1 - cTop - cBottom)));

  const rad = ((rotation % 360) * Math.PI) / 180;
  const sin = Math.abs(Math.sin(rad));
  const cos = Math.abs(Math.cos(rad));
  const outW = Math.max(1, Math.round(sw * cos + sh * sin));
  const outH = Math.max(1, Math.round(sw * sin + sh * cos));
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate(rad);
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    ctx.drawImage(img, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
    if (hasBrightness) {
      const factor = Math.max(0.15, Math.min(2.5, brightness / 100));
      const frame = ctx.getImageData(0, 0, outW, outH);
      const px = frame.data;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] === 0) continue;
        px[i] = Math.min(255, Math.round(px[i] * factor));
        px[i + 1] = Math.min(255, Math.round(px[i + 1] * factor));
        px[i + 2] = Math.min(255, Math.round(px[i + 2] * factor));
      }
      ctx.putImageData(frame, 0, 0);
    }
  }
  return dataUrlToUint8Array(canvas.toDataURL('image/png'));
}

export async function exportEditedPdf(sourceBytes: Uint8Array, edits: PdfEditsState): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const fontCache = new Map<string, ResolvedPdfFont>();
  const pages = pdfDoc.getPages();

  // Masks
  for (const mask of edits.imageMasks || []) {
    const page = pages[mask.pageNumber - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    page.drawRectangle({
      x: mask.xRatio * width,
      y: height - (mask.yRatio + mask.heightRatio) * height,
      width: Math.max(4, mask.widthRatio * width),
      height: Math.max(4, mask.heightRatio * height),
      color: rgb(1, 1, 1),
    });
  }

  // Behind-text images drawn BEFORE edited & floating text with Multiply blend so dark vector text shows through
  const sortedImages = [...(edits.images || [])].sort((a, b) => (a.zIndex || 20) - (b.zIndex || 20));
  const isBehindImg = (im: OverlayImageItem) => im.wrapMode === 'behind-text' || (im.zIndex ?? 20) < 10;

  for (const img of sortedImages.filter(isBehindImg)) {
    const page = pages[img.pageNumber - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    const { bytes, isJpeg } = await renderTransformImageBytes(
      img.rawDataUrl || img.dataUrl,
      img.rotation || 0,
      img.flipX,
      img.flipY,
      img.crop,
      img.brightness ?? 100,
    );
    const embedded = isJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
    const drawW = Math.max(8, img.widthRatio * width);
    const drawH = Math.max(8, img.heightRatio * height);
    page.drawImage(embedded, {
      x: img.xRatio * width,
      y: height - img.yRatio * height - drawH,
      width: drawW,
      height: drawH,
      opacity: img.opacity ?? 1,
      blendMode: BlendMode.Multiply,
    });
  }

  // Highlights
  for (const hl of edits.highlights || []) {
    const page = pages[hl.pageNumber - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    const [r, g, b] = hexToRgbTuple(hl.color || '#fef08a');
    page.drawRectangle({
      x: hl.xRatio * width,
      y: height - (hl.yRatio + hl.heightRatio) * height,
      width: Math.max(4, hl.widthRatio * width),
      height: Math.max(4, hl.heightRatio * height),
      color: rgb(r, g, b),
      opacity: 0.36,
    });
  }

  // In-place & dragged word replacements (masks original spot; moved/transparent words adopt page background directly)
  for (const item of edits.editedTexts || []) {
    const page = pages[item.pageNumber - 1];
    if (!page) continue;
    const { height } = page.getSize();
    const fontSize = Math.max(6, item.fontSizePdf || 11);
    const { font, isStandard } = await resolveStandardFont(pdfDoc, fontCache, item.fontFamily, item.bold, item.italic);
    const rawNewText = String(item.newText || '');
    const safeNewText = isStandard ? rawNewText.replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '?') : rawNewText;
    const textWidth = item.deleted ? 0 : font.widthOfTextAtSize(safeNewText || ' ', fontSize);
    const hasMoved =
      (item.targetPdfX !== undefined && Math.abs(item.targetPdfX - item.pdfX) > 0.5) ||
      (item.targetPdfY !== undefined && Math.abs(item.targetPdfY - item.pdfY) > 0.5);
    const destX = hasMoved && item.targetPdfX !== undefined ? item.targetPdfX : item.pdfX;
    const destY = hasMoved && item.targetPdfY !== undefined ? item.targetPdfY : item.pdfY;

    const maskX = item.maskPdfX ?? Math.max(0, item.pdfX - 1.5);
    const maskY = item.maskPdfY ?? Math.max(0, item.pdfY - fontSize * 0.24);
    const origMaskW = item.maskPdfWidth ?? item.pdfWidth + 2;
    const keepTransparent = item.transparentBg !== false || hasMoved;
    // Mask covers ONLY old original glyphs; drawn replacement text itself stays 100% transparent over page background
    const maskW = keepTransparent ? origMaskW : Math.max(origMaskW, textWidth + 1);
    const maskH = item.maskPdfHeight ?? Math.max(item.pdfHeight + 3, fontSize * 1.28);

    if (item.maskPatchDataUrl && item.maskPatchDataUrl.startsWith('data:image/')) {
      const { bytes, isJpeg } = dataUrlToUint8Array(item.maskPatchDataUrl);
      const patchImg = isJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
      page.drawImage(patchImg, {
        x: maskX,
        y: maskY,
        width: origMaskW,
        height: maskH,
      });
    } else {
      const [bgr, bgg, bgb] = hexToRgbTuple(item.bgColor || '#ffffff');
      page.drawRectangle({
        x: maskX,
        y: maskY,
        width: maskW,
        height: maskH,
        color: rgb(bgr, bgg, bgb),
      });
    }

    if (!item.deleted && safeNewText.length > 0) {
      const [r, g, b] = hexToRgbTuple(item.color);
      page.drawText(safeNewText, {
        x: destX,
        y: Math.min(height - fontSize * 0.4, Math.max(2, destY)),
        size: fontSize,
        font,
        color: rgb(r, g, b),
      });
    }
  }

  // Normal / Foreground / In-line Images (drawn after edited text)
  for (const img of sortedImages.filter((im) => !isBehindImg(im))) {
    const page = pages[img.pageNumber - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    const { bytes, isJpeg } = await renderTransformImageBytes(
      img.rawDataUrl || img.dataUrl,
      img.rotation || 0,
      img.flipX,
      img.flipY,
      img.crop,
      img.brightness ?? 100,
    );
    const embedded = isJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
    const drawW = Math.max(8, img.widthRatio * width);
    const drawH = Math.max(8, img.heightRatio * height);
    page.drawImage(embedded, {
      x: img.xRatio * width,
      y: height - img.yRatio * height - drawH,
      width: drawW,
      height: drawH,
      opacity: img.opacity ?? 1,
    });
  }

  // Floating added texts
  for (const ft of edits.floatingTexts || []) {
    const page = pages[ft.pageNumber - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    const { font, isStandard } = await resolveStandardFont(pdfDoc, fontCache, ft.fontFamily, !!ft.bold, !!ft.italic);
    const [r, g, b] = hexToRgbTuple(ft.color || '#111827');
    const lines = String(ft.text || '').split(/\r?\n/);
    const sz = Math.max(6, ft.fontSize || 14);
    lines.forEach((line, idx) => {
      const safeLine = isStandard ? line.replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '?') : line;
      page.drawText(safeLine, {
        x: ft.xRatio * width,
        y: Math.max(8, height - ft.yRatio * height - sz - idx * sz * 1.25),
        size: sz,
        font,
        color: rgb(r, g, b),
        rotate: degrees(-(ft.rotation || 0)),
      });
    });
  }

  // Redactions
  for (const red of edits.redactions || []) {
    const page = pages[red.pageNumber - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    page.drawRectangle({
      x: red.xRatio * width,
      y: height - (red.yRatio + red.heightRatio) * height,
      width: Math.max(6, red.widthRatio * width),
      height: Math.max(6, red.heightRatio * height),
      color: rgb(0, 0, 0),
    });
  }

  // Signatures
  for (const sig of edits.signatures || []) {
    const page = pages[sig.pageNumber - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    const { bytes, isJpeg } = dataUrlToUint8Array(sig.dataUrl);
    const embedded = isJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
    const drawW = Math.max(12, sig.widthRatio * width);
    const drawH = Math.max(8, sig.heightRatio * height);
    const x = sig.xRatio * width;
    const y = height - sig.yRatio * height - drawH;
    page.drawImage(embedded, { x, y, width: drawW, height: drawH });
    if (sig.timestamp) {
      const { font } = await resolveStandardFont(pdfDoc, fontCache, 'Helvetica', false, false);
      page.drawText(`Signed ${sig.signerName || ''} • ${sig.timestamp}`, {
        x,
        y: Math.max(4, y - 10),
        size: 7.5,
        font,
        color: rgb(0.25, 0.3, 0.38),
      });
    }
  }

  // Watermarks
  for (const wm of edits.watermarks || []) {
    const { font } = await resolveStandardFont(pdfDoc, fontCache, 'Helvetica', true, false);
    const [r, g, b] = hexToRgbTuple(wm.color || '#dc2626');
    const fontSize = wm.fontSize || 42;
    for (const page of pages) {
      const { width, height } = page.getSize();
      const textW = font.widthOfTextAtSize(wm.text || 'CONFIDENTIAL', fontSize);
      page.drawText(wm.text || 'CONFIDENTIAL', {
        x: Math.max(20, (width - textW * 0.7) / 2),
        y: height / 2,
        size: fontSize,
        font,
        color: rgb(r, g, b),
        opacity: wm.opacity ?? 0.22,
        rotate: degrees(35),
      });
    }
  }

  // Page numbers
  for (const pn of edits.pageNumbers || []) {
    const { font } = await resolveStandardFont(pdfDoc, fontCache, 'Helvetica', false, false);
    pages.forEach((page, idx) => {
      const { width, height } = page.getSize();
      const label = `${pn.prefix || 'Page '}${idx + 1} of ${pages.length}`;
      const size = pn.fontSize || 10;
      const w = font.widthOfTextAtSize(label, size);
      let x = (width - w) / 2;
      let y = 18;
      if (pn.position === 'bottom-right') x = width - w - 28;
      if (pn.position === 'top-right') {
        x = width - w - 28;
        y = height - 24;
      }
      page.drawText(label, { x, y, size, font, color: rgb(0.25, 0.3, 0.38) });
    });
  }

  // Page rotations
  for (const [pageNumStr, deg] of Object.entries(edits.rotations || {})) {
    const page = pages[Number(pageNumStr) - 1];
    if (page && deg) {
      const current = page.getRotation().angle || 0;
      page.setRotation(degrees((current + deg) % 360));
    }
  }

  // Deleted pages (descending)
  const delSorted = [...(edits.deletedPages || [])].sort((a, b) => b - a);
  for (const pn of delSorted) {
    if (pn >= 1 && pn <= pdfDoc.getPageCount() && pdfDoc.getPageCount() > 1) {
      pdfDoc.removePage(pn - 1);
    }
  }

  let savedBytes = await pdfDoc.save({ useObjectStreams: true });
  const hasExtendedOps =
    !!edits.removeAllAnnotations ||
    !!edits.flatten ||
    (edits.shapes && edits.shapes.length > 0) ||
    (edits.links && edits.links.length > 0) ||
    (edits.formFields && edits.formFields.length > 0) ||
    (edits.formValues && Object.keys(edits.formValues).length > 0) ||
    (edits.bookmarks && edits.bookmarks.length > 0) ||
    (edits.imageWatermarks && edits.imageWatermarks.length > 0);
  if (hasExtendedOps) {
    savedBytes = await applyExtendedPdfOperations(savedBytes, {
      removeAllAnnotations: edits.removeAllAnnotations,
      shapes: edits.shapes,
      links: edits.links,
      formFields: edits.formFields,
      formValues: edits.formValues,
      bookmarks: edits.bookmarks,
      imageWatermarks: edits.imageWatermarks,
      flatten: edits.flatten,
      compressStreams: true,
    });
  }
  return savedBytes;
}

export async function createSamplePdfBytes(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const p1 = doc.addPage([595, 842]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  p1.drawText('PDFsphere Invoice & Resume Test Document', { x: 48, y: 770, size: 18, font: bold, color: rgb(0.08, 0.14, 0.25) });
  p1.drawText('Prepared for: Vinay Kumar | contact@pdfsphere.example | +1-555-0192', { x: 48, y: 742, size: 11, font: regular, color: rgb(0.2, 0.25, 0.33) });
  p1.drawText('Invoice #INV-2026-041   Date: 2026-06-30   Total Due: $1,480.00', { x: 48, y: 716, size: 11, font: bold, color: rgb(0.86, 0.15, 0.15) });
  p1.drawText('Double-click any line while Edit Text is active to edit strictly in-place.', { x: 48, y: 678, size: 11, font: regular, color: rgb(0.15, 0.18, 0.25) });
  p1.drawText('Summary: Quarterly cloud software deliverables, OCR automation, and desktop tooling.', { x: 48, y: 652, size: 11, font: regular, color: rgb(0.15, 0.18, 0.25) });
  p1.drawText('Amount Breakdown: Design $480.00 + Engineering $700.00 + QA $300.00', { x: 48, y: 626, size: 11, font: regular, color: rgb(0.15, 0.18, 0.25) });

  const p2 = doc.addPage([595, 842]);
  p2.drawText('Page 2 — Agreement Terms & Signature Block', { x: 48, y: 770, size: 16, font: bold, color: rgb(0.08, 0.14, 0.25) });
  p2.drawText('1. Confidentiality: All documents edited inside PDFsphere stay local.', { x: 48, y: 732, size: 11, font: regular, color: rgb(0.15, 0.18, 0.25) });
  p2.drawText('2. Verification: Use Verify Signature to check /ByteRange coverage.', { x: 48, y: 706, size: 11, font: regular, color: rgb(0.15, 0.18, 0.25) });

  return doc.save();
}

export async function mergePdfDocuments(buffers: Uint8Array[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (const buf of buffers) {
    const src = await PDFDocument.load(buf, { ignoreEncryption: true });
    const copied = await merged.copyPages(src, src.getPageIndices());
    for (const p of copied) merged.addPage(p);
  }
  return merged.save();
}

export async function extractPdfPages(sourceBytes: Uint8Array, oneBasedPages: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const total = src.getPageCount();
  const indices = [...new Set(oneBasedPages)]
    .map((n) => n - 1)
    .filter((i) => Number.isInteger(i) && i >= 0 && i < total);
  const copied = await out.copyPages(src, indices);
  for (const p of copied) out.addPage(p);
  return out.save();
}

export async function imagesToPdfDocument(imageDataUrls: string[]): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  for (const dataUrl of imageDataUrls) {
    const { bytes, isJpeg } = dataUrlToUint8Array(dataUrl);
    const img = isJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
    const { width, height } = img.scale(1);
    const page = pdfDoc.addPage([Math.max(200, width), Math.max(200, height)]);
    page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  }
  return pdfDoc.save();
}

export function buildWordDocFromPages(title: string, pagesText: string[][]): string {
  const esc = (s: string) =>
    String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = pagesText
    .map(
      (lines, idx) =>
        `<div class="page"><h4>Page ${idx + 1}</h4>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div><hr/>`,
    )
    .join('\n');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:Calibri,Arial,sans-serif;max-width:800px;margin:28px auto;line-height:1.45;}h4{color:#2563eb;border-bottom:1px solid #cbd5e1;}</style></head><body><h1>${esc(title)}</h1>${body}</body></html>`;
}

export function buildCsvFromPages(pagesLines: string[][]): string {
  const rows: string[] = [];
  for (const lines of pagesLines) {
    for (const line of lines) {
      const cells = line.split(/\s{2,}|\t|\s\|\s/).map((c) => `"${c.trim().replace(/"/g, '""')}"`);
      if (cells.length > 0) rows.push(cells.join(','));
    }
  }
  return rows.join('\n');
}

export function buildPlainTextFromPages(pagesLines: string[][]): string {
  return pagesLines.map((lines, i) => `=== Page ${i + 1} ===\n${lines.join('\n')}`).join('\n\n');
}

// ---------- Quota & Backend API Helpers ----------
import { getActiveAdminOfflinePass, saveAdminOfflinePass } from '@/lib/admin-offline-auth';

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== 'undefined' && window.location?.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:5000`;
  }
  return API_BASE;
}
const LOCAL_AUTH_TOKEN_KEY = 'pdfforwork_auth_token';

export function getStoredAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(LOCAL_AUTH_TOKEN_KEY);
}

export function setStoredAuthToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(LOCAL_AUTH_TOKEN_KEY, token);
  else {
    window.localStorage.removeItem(LOCAL_AUTH_TOKEN_KEY);
    saveAdminOfflinePass(null);
  }
}

export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'ssr-device';
  let id = window.localStorage.getItem('pdfforwork_device_id');
  if (!id) {
    id = `dev_${Math.random().toString(36).slice(2, 11)}`;
    window.localStorage.setItem('pdfforwork_device_id', id);
  }
  return id;
}

export async function consumeToolQuota(tool: string): Promise<{
  allowed: boolean;
  remaining: number;
  limit: number;
  requiresLogin: boolean;
  unlimited: boolean;
  offlineBlocked?: boolean;
}> {
  const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine;
  const adminOfflineOk = getActiveAdminOfflinePass().valid;
  if (!onlineNow && !adminOfflineOk) {
    return {
      allowed: false,
      remaining: 0,
      limit: 0,
      requiresLogin: false,
      unlimited: false,
      offlineBlocked: true,
    };
  }
  if (onlineNow) {
    void fetch(`${API_BASE}/api/quota/consume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: getDeviceId(), tool }),
      signal: AbortSignal.timeout(800),
    }).catch(() => {});
  }
  return {
    allowed: true,
    remaining: 999999,
    limit: 999999,
    requiresLogin: false,
    unlimited: true,
    offlineBlocked: false,
  };
}

export async function getInitialQuotaStatus(): Promise<{ remaining: number; limit: number; unlimited: boolean }> {
  return { remaining: 999999, limit: 999999, unlimited: true };
}

export async function analyzeDocumentAi(
  text: string,
  question: string,
  task: 'qa' | 'summary' | 'contacts' | 'invoices' = 'qa',
) {
  const emails = [...new Set(text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])];
  const phones = [...new Set(text.match(/(?:\+?\d[\d\-\s().]{7,}\d)/g) || [])];
  const amounts = [...new Set(text.match(/(?:\$|EUR|USD|INR|Rs\.?)\s?\d[\d,]*(?:\.\d{2})?/gi) || [])];
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);

  if (task === 'contacts') {
    return {
      mode: 'offline-local-nlp',
      answer: `Found ${emails.length} email(s), ${phones.length} phone number(s), and ${amounts.length} amount(s).`,
      extracted: { emails, phones, amounts },
    };
  }
  if (task === 'invoices') {
    return {
      mode: 'offline-local-nlp',
      answer: amounts.length > 0 ? `Detected amounts: ${amounts.join(', ')}` : 'No currency amounts detected.',
      extracted: { amounts, emails },
    };
  }
  if (task === 'summary') {
    return {
      mode: 'offline-local-nlp',
      answer: sentences.slice(0, 5).join(' ') || 'Loaded PDF text successfully.',
      extracted: { emails, phones, amounts },
    };
  }
  const qWords = question.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  const scored = sentences
    .map((s) => ({
      s,
      score: qWords.reduce((acc, w) => acc + (s.toLowerCase().includes(w) ? 1 : 0), 0),
    }))
    .sort((a, b) => b.score - a.score)
    .filter((x) => x.score > 0);
  return {
    mode: 'offline-local-nlp',
    answer: scored.length > 0 ? scored.slice(0, 3).map((x) => x.s).join(' ') : 'No matching passage found in the PDF.',
    extracted: { emails, phones, amounts },
  };
}
