import { PDFDocument } from 'pdf-lib';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import suiteToolsMod from '../../../packages/pdf-engine/src/suite-tools.js';

export type ShapeKind = 'rect' | 'circle' | 'line' | 'arrow';

export interface ShapeItem {
  id: string;
  pageNumber: number;
  kind: ShapeKind;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
  strokeColor?: string;
  fillColor?: string;
  fillOpacity?: number;
  strokeWidth?: number;
}

export interface LinkAnnotationItem {
  id: string;
  pageNumber: number;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
  url: string;
  label?: string;
}

export interface FormFieldItem {
  id: string;
  pageNumber: number;
  type: 'text' | 'checkbox' | 'dropdown';
  name: string;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
  value?: string;
  checked?: boolean;
  options?: string[];
}

export interface BookmarkItem {
  id?: string;
  title: string;
  pageNumber: number;
}

export interface ImageWatermarkItem {
  id?: string;
  pageNumber?: number;
  dataUrl: string;
  isJpeg?: boolean;
  widthRatio?: number;
  opacity?: number;
}

export interface ExistingFormFieldInfo {
  name: string;
  type: 'text' | 'checkbox' | 'dropdown';
  value: string | boolean;
  options: string[];
}

export interface SplitOutputChunk {
  name: string;
  data: Uint8Array;
}

export interface OrganizePagePlan {
  sourcePageIndex: number;
  rotationDeg?: number;
}

interface RawSuiteTools {
  createZipArchive: (entries: Array<{ name: string; data: Uint8Array }>) => Uint8Array;
  readZipEntries: (zipInput: Uint8Array) => Promise<Map<string, Uint8Array>>;
  protectPdfWithPassword: (
    sourceBytes: Uint8Array,
    opts: { userPassword: string; ownerPassword?: string; allowPrint?: boolean; allowModify?: boolean; allowCopy?: boolean; allowAnnotate?: boolean }
  ) => Promise<Uint8Array>;
  parsePageRangesSpec: (specText: string, totalPages: number) => number[][];
  splitPdfByRanges: (sourceBytes: Uint8Array, specText: string, baseName?: string) => Promise<SplitOutputChunk[]>;
  splitPdfBySize: (sourceBytes: Uint8Array, maxBytes: number, baseName?: string) => Promise<SplitOutputChunk[]>;
  splitPdfByBookmarks: (sourceBytes: Uint8Array, bookmarks: BookmarkItem[], baseName?: string) => Promise<SplitOutputChunk[]>;
  splitPdfInHalf: (sourceBytes: Uint8Array, direction?: 'vertical' | 'horizontal') => Promise<Uint8Array>;
  splitPdfByTextChange: (
    sourceBytes: Uint8Array,
    pagesTexts: string[],
    opts?: { mode?: 'keyword' | 'line-change'; keyword?: string },
    baseName?: string
  ) => Promise<SplitOutputChunk[]>;
  alternateAndMixPdfs: (pdfBuffers: Uint8Array[], reverseSecond?: boolean) => Promise<Uint8Array>;
  reorderAndModifyPdf: (sourceBytes: Uint8Array, pagePlan: OrganizePagePlan[]) => Promise<Uint8Array>;
  cropPdfPages: (
    sourceBytes: Uint8Array,
    marginsPt: { top: number; right: number; bottom: number; left: number },
    targetPages?: number[] | null
  ) => Promise<Uint8Array>;
  PAGE_SIZE_PRESETS: Record<string, [number, number]>;
  resizePdfPages: (
    sourceBytes: Uint8Array,
    opts: { preset?: string; width?: number; height?: number; marginPt?: number }
  ) => Promise<Uint8Array>;
  applyBatesNumbering: (
    sourceBytes: Uint8Array,
    opts?: { prefix?: string; suffix?: string; startNumber?: number; digits?: number; fontSize?: number; position?: string }
  ) => Promise<{ bytes: Uint8Array; nextStartNumber: number }>;
  applyExtendedPdfOperations: (
    sourceBytes: Uint8Array,
    ops?: {
      removeAllAnnotations?: boolean;
      shapes?: ShapeItem[];
      links?: LinkAnnotationItem[];
      formFields?: FormFieldItem[];
      formValues?: Record<string, string | boolean>;
      bookmarks?: BookmarkItem[];
      imageWatermarks?: ImageWatermarkItem[];
      flatten?: boolean;
      compressStreams?: boolean;
    }
  ) => Promise<Uint8Array>;
  extractExistingFormFields: (sourceBytes: Uint8Array) => Promise<ExistingFormFieldInfo[]>;
  repairPdfBytes: (corruptBytes: Uint8Array) => Promise<{ bytes: Uint8Array; pageCount: number }>;
  suggestSmartFilename: (pagesTexts: string[], pattern?: string) => string;
  estimateSkewAngleDeg: (rgba: Uint8ClampedArray, width: number, height: number) => number;
  convertDocxBytesToPdf: (docxBytes: Uint8Array) => Promise<Uint8Array>;
  convertHtmlToPdf: (htmlString: string) => Promise<Uint8Array>;
  buildPptxFromPageImages: (
    title: string,
    slides: Array<{ pngBytes: Uint8Array; widthPx: number; heightPx: number }>
  ) => Uint8Array;
}

const raw = ((suiteToolsMod as unknown as { default?: RawSuiteTools }).default ?? suiteToolsMod) as RawSuiteTools;

export const PAGE_SIZE_PRESETS = raw.PAGE_SIZE_PRESETS;
export const createZipArchive = raw.createZipArchive;
export const readZipEntries = raw.readZipEntries;
export const protectPdfWithPassword = raw.protectPdfWithPassword;
export const parsePageRangesSpec = raw.parsePageRangesSpec;
export const splitPdfByRanges = raw.splitPdfByRanges;
export const splitPdfBySize = raw.splitPdfBySize;
export const splitPdfByBookmarks = raw.splitPdfByBookmarks;
export const splitPdfInHalf = raw.splitPdfInHalf;
export const splitPdfByTextChange = raw.splitPdfByTextChange;
export const alternateAndMixPdfs = raw.alternateAndMixPdfs;
export const reorderAndModifyPdf = raw.reorderAndModifyPdf;
export const cropPdfPages = raw.cropPdfPages;
export const resizePdfPages = raw.resizePdfPages;
export const applyBatesNumbering = raw.applyBatesNumbering;
export const applyExtendedPdfOperations = raw.applyExtendedPdfOperations;
export const extractExistingFormFields = raw.extractExistingFormFields;
export const repairPdfBytes = raw.repairPdfBytes;
export const suggestSmartFilename = raw.suggestSmartFilename;
export const estimateSkewAngleDeg = raw.estimateSkewAngleDeg;
export const convertDocxBytesToPdf = raw.convertDocxBytesToPdf;
export const convertHtmlToPdf = raw.convertHtmlToPdf;
export const buildPptxFromPageImages = raw.buildPptxFromPageImages;

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.includes('base64,') ? dataUrl.split('base64,')[1] : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function getPdfJs() {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
  return pdfjsLib;
}

export async function deskewPdfViaCanvas(
  sourceBytes: Uint8Array,
  targetPageNums?: number[],
  manualAngleOverrideDeg?: number
): Promise<{ bytes: Uint8Array; detectedAngles: Array<{ pageNumber: number; angleDeg: number }> }> {
  const pdfjsLib = await getPdfJs();
  const srcDoc = await pdfjsLib.getDocument({ data: sourceBytes.slice(0), cMapUrl: '/cmaps/', cMapPacked: true }).promise;
  const origLibDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const detectedAngles: Array<{ pageNumber: number; angleDeg: number }> = [];

  for (let p = 1; p <= srcDoc.numPages; p += 1) {
    if (Array.isArray(targetPageNums) && targetPageNums.length > 0 && !targetPageNums.includes(p)) {
      const [copied] = await outDoc.copyPages(origLibDoc, [p - 1]);
      outDoc.addPage(copied);
      continue;
    }

    const page = await srcDoc.getPage(p);
    const vp1 = page.getViewport({ scale: 1 });
    const renderScale = Math.min(2.2, 1600 / Math.max(vp1.width, vp1.height, 1));
    const vp = page.getViewport({ scale: renderScale });

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = Math.max(1, Math.floor(vp.width));
    srcCanvas.height = Math.max(1, Math.floor(vp.height));
    const sCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) continue;
    sCtx.fillStyle = '#ffffff';
    sCtx.fillRect(0, 0, srcCanvas.width, srcCanvas.height);
    await page.render({ canvasContext: sCtx, viewport: vp }).promise;

    const imgData = sCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
    const angleDeg =
      typeof manualAngleOverrideDeg === 'number' && !Number.isNaN(manualAngleOverrideDeg)
        ? manualAngleOverrideDeg
        : estimateSkewAngleDeg(imgData.data, srcCanvas.width, srcCanvas.height);

    detectedAngles.push({ pageNumber: p, angleDeg });

    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = srcCanvas.width;
    rotCanvas.height = srcCanvas.height;
    const rCtx = rotCanvas.getContext('2d');
    if (rCtx) {
      rCtx.fillStyle = '#ffffff';
      rCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
      rCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
      rCtx.rotate((-angleDeg * Math.PI) / 180);
      rCtx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
    }

    const pngBytes = dataUrlToBytes(rotCanvas.toDataURL('image/png'));
    const emb = await outDoc.embedPng(pngBytes);
    const outPage = outDoc.addPage([vp1.width, vp1.height]);
    outPage.drawImage(emb, { x: 0, y: 0, width: vp1.width, height: vp1.height });
  }

  return { bytes: await outDoc.save({ useObjectStreams: true }), detectedAngles };
}

export async function compressPdfWithPreset(
  sourceBytes: Uint8Array,
  preset: 'low' | 'medium' | 'high'
): Promise<{ bytes: Uint8Array; originalBytes: number; compressedBytes: number }> {
  const originalBytes = sourceBytes.length;

  // First try lossless stream compaction
  const loaded = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const losslessBytes = await loaded.save({ useObjectStreams: true });
  if (preset === 'low') {
    return {
      bytes: losslessBytes,
      originalBytes,
      compressedBytes: losslessBytes.length,
    };
  }

  const jpegQuality = preset === 'high' ? 0.52 : 0.72;
  const maxDim = preset === 'high' ? 1150 : 1500;
  const pdfjsLib = await getPdfJs();
  const srcDoc = await pdfjsLib.getDocument({ data: sourceBytes.slice(0), cMapUrl: '/cmaps/', cMapPacked: true }).promise;
  const rasterDoc = await PDFDocument.create();

  for (let p = 1; p <= srcDoc.numPages; p += 1) {
    const page = await srcDoc.getPage(p);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(1.6, maxDim / Math.max(vp1.width, vp1.height, 1));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    }
    const jpgBytes = dataUrlToBytes(canvas.toDataURL('image/jpeg', jpegQuality));
    const emb = await rasterDoc.embedJpg(jpgBytes);
    const newPage = rasterDoc.addPage([vp1.width, vp1.height]);
    newPage.drawImage(emb, { x: 0, y: 0, width: vp1.width, height: vp1.height });
  }

  const rasterBytes = await rasterDoc.save({ useObjectStreams: true });
  // Return whichever is genuinely smaller so pure vector PDFs never balloon
  const best = rasterBytes.length < losslessBytes.length ? rasterBytes : losslessBytes;
  return {
    bytes: best,
    originalBytes,
    compressedBytes: best.length,
  };
}

export async function convertPdfToPptxViaCanvas(sourceBytes: Uint8Array, title = 'PDFforWORK Presentation'): Promise<Uint8Array> {
  const pdfjsLib = await getPdfJs();
  const srcDoc = await pdfjsLib.getDocument({ data: sourceBytes.slice(0), cMapUrl: '/cmaps/', cMapPacked: true }).promise;
  const slides: Array<{ pngBytes: Uint8Array; widthPx: number; heightPx: number }> = [];

  for (let p = 1; p <= srcDoc.numPages; p += 1) {
    const page = await srcDoc.getPage(p);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(2, 1600 / Math.max(vp1.width, vp1.height, 1));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    }
    slides.push({
      pngBytes: dataUrlToBytes(canvas.toDataURL('image/png')),
      widthPx: canvas.width,
      heightPx: canvas.height,
    });
  }

  return buildPptxFromPageImages(title, slides);
}

export async function exportPdfPagesAsImagesZip(
  sourceBytes: Uint8Array,
  baseName: string,
  format: 'jpeg' | 'png' = 'jpeg',
  dpiScale = 2
): Promise<{ singleFile?: { name: string; data: Uint8Array; mime: string }; zipData?: Uint8Array; zipName?: string }> {
  const pdfjsLib = await getPdfJs();
  const srcDoc = await pdfjsLib.getDocument({ data: sourceBytes.slice(0), cMapUrl: '/cmaps/', cMapPacked: true }).promise;
  const ext = format === 'png' ? 'png' : 'jpg';
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const entries: Array<{ name: string; data: Uint8Array }> = [];

  for (let p = 1; p <= srcDoc.numPages; p += 1) {
    const page = await srcDoc.getPage(p);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(dpiScale, 2400 / Math.max(vp1.width, vp1.height, 1));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    }
    const url = format === 'png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
    entries.push({
      name: `${baseName}_page_${String(p).padStart(2, '0')}.${ext}`,
      data: dataUrlToBytes(url),
    });
  }

  if (entries.length === 1) {
    return {
      singleFile: { name: entries[0].name, data: entries[0].data, mime },
    };
  }
  return {
    zipData: createZipArchive(entries),
    zipName: `${baseName}_${ext}_pages.zip`,
  };
}
