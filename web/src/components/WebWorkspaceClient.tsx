'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Bot,
  CheckCircle2,
  CheckSquare,
  Crop,
  Download,
  Eraser,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FlipHorizontal,
  FlipVertical,
  Highlighter,
  Layers,
  LayoutGrid,
  Link2,
  Lock,
  Maximize2,
  Move,
  PenTool,
  Plus,
  Presentation,
  RotateCw,
  Save,
  ScanText,
  Scissors,
  Search,
  Shapes,
  ShieldCheck,
  Sparkles,
  Stamp,
  Sun,
  Tag,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  Wand2,
  Wifi,
  WifiOff,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  OFFLINE_LOCK_MESSAGE,
  OFFLINE_LOCK_TITLE,
  useOfflineAccessGuard,
} from '@/lib/admin-offline-auth';
import AiAssistantPanel, { type ClickedAiHighlight } from '@/components/AiAssistantPanel';
import SignatureModal from '@/components/SignatureModal';
import SuiteToolDialog from '@/components/SuiteToolDialog';
import {
  applyExtendedPdfOperations,
  convertPdfToPptxViaCanvas,
  extractExistingFormFields,
  type BookmarkItem,
  type ExistingFormFieldInfo,
  type FormFieldItem,
  type ImageWatermarkItem,
  type LinkAnnotationItem,
  type ShapeItem,
  type ShapeKind,
} from '@/lib/pdf-suite-tools';
import {
  FONT_FAMILY_OPTIONS,
  bakeImageCropDataUrl,
  buildCsvFromPages,
  buildPlainTextFromPages,
  buildWordDocFromPages,
  consumeToolQuota,
  createSamplePdfBytes,
  exportEditedPdf,
  extractPdfPages,
  findNearestTextStyle,
  getInitialQuotaStatus,
  imagesToPdfDocument,
  inspectPdfSignatures,
  mapPdfFontMeta,
  measureVisualWordMetrics,
  mergePdfDocuments,
  reconcileWordStyleConsistency,
  snapWordAndSampleAppearance,
  splitPdfItemToWordTokens,
  type EditedTextItem,
  type FloatingTextItem,
  type HighlightItem,
  type ImageCropInsets,
  type ImageLayoutWrap,
  type ImageMaskItem,
  type OverlayImageItem,
  type PageNumberItem,
  type RedactionItem,
  type SignatureInspectionResult,
  type SignatureItem,
  type StyleManualLocks,
  type WatermarkItem,
} from '@/lib/web-pdf-helpers';

interface PdfTextRun {
  id: string;
  pageNumber: number;
  text: string;
  xPdf: number;
  yPdf: number;
  widthPdf: number;
  heightPdf: number;
  maskPdfX: number;
  maskPdfY: number;
  maskPdfWidth: number;
  maskPdfHeight: number;
  fontSizePdf: number;
  xRatio: number;
  yRatio: number;
  wRatio: number;
  hRatio: number;
  maskXRatio: number;
  maskYRatio: number;
  maskWRatio: number;
  maskHRatio: number;
  textTopRatio: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  color: string;
  bgColor: string;
  maskPatchDataUrl?: string;
  fontKnown?: boolean;
  weightExplicit?: boolean;
  source?: 'native' | 'ocr';
}

interface RenderedPageData {
  pageNumber: number;
  pdfWidth: number;
  pdfHeight: number;
  renderWidth: number;
  renderHeight: number;
  dataUrl: string;
  imageCount?: number;
  runs: PdfTextRun[];
}

type ActiveTool =
  | 'reader'
  | 'edit-text'
  | 'add-text'
  | 'add-image'
  | 'edit-image'
  | 'mask-image'
  | 'highlight'
  | 'redact'
  | 'add-shape'
  | 'add-link'
  | 'create-forms'
  | 'sign'
  | 'verify-signature'
  | 'ocr'
  | 'watermark'
  | 'page-numbers';

function triggerDownload(data: Uint8Array | string, filename: string, mimeType: string) {
  const blob =
    typeof data === 'string'
      ? new Blob([data], { type: mimeType })
      : new Blob([new Uint8Array(data)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function WebWorkspaceClient() {
  const searchParams = useSearchParams();
  const initialTool = searchParams.get('tool') || 'reader';

  const [docName, setDocName] = useState('Sample_Document.pdf');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const basePdfBytesRef = useRef<Uint8Array | null>(null);
  const [syncedEditSigs, setSyncedEditSigs] = useState<Record<string, string>>({});
  const syncSeqRef = useRef(0);
  const syncLivePdfRef = useRef<((e: EditedTextItem[], f: FloatingTextItem[], p: number) => Promise<void>) | null>(null);
  const [pages, setPages] = useState<RenderedPageData[]>([]);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [statusMsg, setStatusMsg] = useState('Loading interactive workspace...');
  const [zoom, setZoom] = useState(1.15);
  const [activePage, setActivePage] = useState(1);

  const [activeTool, setActiveTool] = useState<ActiveTool>('reader');
  const [aiOpen, setAiOpen] = useState(false);
  const [signModalOpen, setSignModalOpen] = useState(false);

  // Edits State
  const [editedTexts, setEditedTexts] = useState<EditedTextItem[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [editingRunId, setEditingRunId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [editMoveMode, setEditMoveMode] = useState(false);
  const [dragPreview, setDragPreview] = useState<{
    runId: string;
    pageNumber: number;
    xPdf: number;
    yPdf: number;
  } | null>(null);
  const [ocrWordsByPage, setOcrWordsByPage] = useState<Record<number, PdfTextRun[]>>({});
  const [ocrLastSummary, setOcrLastSummary] = useState<string | null>(null);
  const ocrWordsRef = useRef<Record<number, PdfTextRun[]>>({});
  const [floatingTexts, setFloatingTexts] = useState<FloatingTextItem[]>([]);
  const [selectedFloatId, setSelectedFloatId] = useState<string | null>(null);
  const [copyNearbyStyle, setCopyNearbyStyle] = useState(true);
  const [images, setImages] = useState<OverlayImageItem[]>([]);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const replaceImageTargetRef = useRef<string | null>(null);
  const [cropModalImgId, setCropModalImgId] = useState<string | null>(null);
  const [cropDraft, setCropDraft] = useState<ImageCropInsets>({ top: 0, right: 0, bottom: 0, left: 0 });
  const [imageMasks, setImageMasks] = useState<ImageMaskItem[]>([]);
  const [highlights, setHighlights] = useState<HighlightItem[]>([]);
  const [redactions, setRedactions] = useState<RedactionItem[]>([]);
  const [signatures, setSignatures] = useState<SignatureItem[]>([]);
  const [watermarks, setWatermarks] = useState<WatermarkItem[]>([]);
  const [pageNumbers, setPageNumbers] = useState<PageNumberItem[]>([]);
  const [rotations, setRotations] = useState<Record<number, number>>({});
  const [deletedPages, setDeletedPages] = useState<number[]>([]);
  const [undoStack, setUndoStack] = useState<string[]>([]);

  // Extended Suite States (Shapes, Links, Forms, Bookmarks, Image Watermarks, Modals)
  const [suiteModalTool, setSuiteModalTool] = useState<string | null>(null);
  const [shapes, setShapes] = useState<ShapeItem[]>([]);
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rect');
  const [shapeStrokeColor, setShapeStrokeColor] = useState('#2563eb');
  const [links, setLinks] = useState<LinkAnnotationItem[]>([]);
  const [pendingLinkUrl, setPendingLinkUrl] = useState('https://pdfsphere.app');
  const [formFields, setFormFields] = useState<FormFieldItem[]>([]);
  const [pendingFormType, setPendingFormType] = useState<'text' | 'checkbox' | 'dropdown'>('text');
  const [pendingFormName, setPendingFormName] = useState('full_name');
  const [existingFormFields, setExistingFormFields] = useState<ExistingFormFieldInfo[]>([]);
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [imageWatermarks, setImageWatermarks] = useState<ImageWatermarkItem[]>([]);
  const [flattenOnSave, setFlattenOnSave] = useState(false);
  const [removeAnnotsOnSave, setRemoveAnnotsOnSave] = useState(false);

  // Panels / Results
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPdfText, setSelectedPdfText] = useState('');
  const [clickedAiHighlight, setClickedAiHighlight] = useState<ClickedAiHighlight | null>(null);
  const [sigAudit, setSigAudit] = useState<SignatureInspectionResult | null>(null);
  const [ocrModalText, setOcrModalText] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<string | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [autoStyleCheck, setAutoStyleCheck] = useState(true);
  const [styleAuditBadge, setStyleAuditBadge] = useState<{ state: 'checking' | 'matched' | 'corrected'; label: string } | null>(null);
  const manualLocksRef = useRef<Record<string, StyleManualLocks>>({});
  const quotaChargedToolsRef = useRef<Set<string>>(new Set());
  const { isOnline, isAdminOfflineUnlocked, offlineBlocked, refresh: refreshOfflineGuard } = useOfflineAccessGuard();
  const [quotaInfo, setQuotaInfo] = useState<{ remaining: number; limit: number; unlimited: boolean }>({
    remaining: 999999,
    limit: 999999,
    unlimited: true,
  });
  const [quotaBanner, setQuotaBanner] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mergeInputRef = useRef<HTMLInputElement | null>(null);
  const imageUploadRef = useRef<HTMLInputElement | null>(null);
  const jpgToPdfRef = useRef<HTMLInputElement | null>(null);

  const pushUndo = useCallback(() => {
    const snap = JSON.stringify({
      editedTexts,
      floatingTexts,
      images,
      imageMasks,
      highlights,
      redactions,
      signatures,
      watermarks,
      pageNumbers,
      rotations,
      deletedPages,
    });
    setUndoStack((prev) => [...prev.slice(-19), snap]);
  }, [editedTexts, floatingTexts, images, imageMasks, highlights, redactions, signatures, watermarks, pageNumbers, rotations, deletedPages]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    const parsed = JSON.parse(last);
    const nextEdited = (parsed.editedTexts || []) as EditedTextItem[];
    const nextFloating = (parsed.floatingTexts || []) as FloatingTextItem[];
    setEditedTexts(nextEdited);
    setFloatingTexts(nextFloating);
    setImages(parsed.images || []);
    setImageMasks(parsed.imageMasks || []);
    setHighlights(parsed.highlights || []);
    setRedactions(parsed.redactions || []);
    setSignatures(parsed.signatures || []);
    setWatermarks(parsed.watermarks || []);
    setPageNumbers(parsed.pageNumbers || []);
    setRotations(parsed.rotations || {});
    setDeletedPages(parsed.deletedPages || []);
    setUndoStack((prev) => prev.slice(0, -1));
    setSyncedEditSigs({});
    setStyleAuditBadge(null);
    setStatusMsg('Undid last edit — PDF updated');
    if (syncLivePdfRef.current) {
      void syncLivePdfRef.current(nextEdited, nextFloating, activePage);
    }
  }, [activePage, undoStack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if ((document.activeElement as HTMLElement)?.tagName === 'INPUT') return;
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo]);

  const handleQuotaCheck = useCallback(async (toolName: string) => {
    if (offlineBlocked) {
      setQuotaBanner(true);
      setStatusMsg('Offline mode is locked for free users until the 2-month release.');
      return false;
    }
    const res = await consumeToolQuota(toolName);
    setQuotaInfo({ remaining: res.remaining, limit: res.limit, unlimited: res.unlimited });
    if (!res.allowed) {
      setQuotaBanner(true);
      setStatusMsg('Offline mode is locked for free users until the 2-month release.');
      return false;
    }
    return true;
  }, [offlineBlocked]);

  const renderPdfDocument = useCallback(async (bytes: Uint8Array, scaleVal: number, autoFit = false) => {
    setLoadingPdf(true);
    setOcrError(null);
    setStatusMsg('Rendering PDF pages cleanly...');
    try {
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
      const loadingTask = pdfjsLib.getDocument({
        data: bytes.slice(0),
        cMapUrl: '/cmaps/',
        cMapPacked: true,
      });
      const pdfDoc = await loadingTask.promise;
      let targetZoom = scaleVal;
      if (autoFit && pdfDoc.numPages >= 1) {
        const firstPg = await pdfDoc.getPage(1);
        const fvp = firstPg.getViewport({ scale: 1 });
        if (fvp.width > 820) {
          targetZoom = Math.max(0.35, Math.min(1.15, Number((780 / fvp.width).toFixed(2))));
        } else {
          targetZoom = 1.15;
        }
        setZoom(targetZoom);
      }

      const rendered: RenderedPageData[] = [];
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      for (let p = 1; p <= pdfDoc.numPages; p += 1) {
        const page = await pdfDoc.getPage(p);
        const vp1 = page.getViewport({ scale: 1 });
        const maxDisplaySide = Math.max(vp1.width * targetZoom, vp1.height * targetZoom, 1);
        const effectivePxScale = Math.min(targetZoom * dpr, (2800 / maxDisplaySide) * targetZoom);
        const vp = page.getViewport({ scale: effectivePxScale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
        }

        let pageImageCount = 0;
        try {
          const ops = await page.getOperatorList();
          const OPS = (pdfjsLib as unknown as { OPS?: Record<string, number> }).OPS || {};
          const imgOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].filter(Boolean));
          if (ops && Array.isArray(ops.fnArray)) {
            for (const fn of ops.fnArray) {
              if (imgOps.has(fn)) pageImageCount += 1;
            }
          }
        } catch {
          pageImageCount = 0;
        }

        const measureCanvas = document.createElement('canvas');
        const measureCtx = measureCanvas.getContext('2d');
        const tc = await page.getTextContent();
        const tcStyles = (tc.styles || {}) as Record<string, { fontFamily?: string }>;
        const runs: PdfTextRun[] = [];
        const pxScale = effectivePxScale;

        for (let idx = 0; idx < tc.items.length; idx += 1) {
          const item = tc.items[idx] as {
            str?: string;
            transform?: number[];
            width?: number;
            height?: number;
            fontName?: string;
          };
          const rawTxt = String(item.str || '');
          if (!rawTxt.trim()) continue;
          const tr = item.transform || [1, 0, 0, 1, 0, 0];
          const rawFontSizePdf = Math.max(6, Math.hypot(tr[2], tr[3]) || Math.abs(tr[0]) || 11);
          const xPdf = tr[4] || 0;
          const yPdf = tr[5] || 0;
          const widthPdf = Math.max(8, item.width || rawTxt.length * rawFontSizePdf * 0.52);
          const heightPdf = Math.max(rawFontSizePdf, item.height || rawFontSizePdf);
          const styleHint = tcStyles[item.fontName || '']?.fontFamily || '';
          let commonFont: { name?: string; bold?: boolean; italic?: boolean; black?: boolean } | null = null;
          try {
            if (item.fontName && page.commonObjs?.has(item.fontName)) {
              commonFont = page.commonObjs.get(item.fontName) as { name?: string; bold?: boolean; italic?: boolean; black?: boolean };
            }
          } catch {
            commonFont = null;
          }
          const meta = mapPdfFontMeta(commonFont?.name || item.fontName || '', styleHint);
          const initialBold = Boolean(commonFont?.bold || commonFont?.black || meta.bold);
          const runItalic = Boolean(commonFont?.italic || meta.italic);

          if (measureCtx) {
            measureCtx.font = `${runItalic ? 'italic ' : ''}${initialBold ? '700 ' : '400 '}${rawFontSizePdf}px ${meta.fontFamily}`;
          }

          const words = splitPdfItemToWordTokens(rawTxt, xPdf, yPdf, widthPdf, heightPdf, measureCtx);
          words.forEach((wTok, wIdx) => {
            const approxCanvasX = wTok.xPdf * pxScale;
            const approxCanvasY = (vp1.height - wTok.yPdf - rawFontSizePdf * 0.92) * pxScale;
            const approxCanvasW = wTok.widthPdf * pxScale;
            const approxCanvasH = rawFontSizePdf * 1.15 * pxScale;

            const sample = snapWordAndSampleAppearance(
              ctx,
              canvas.width,
              canvas.height,
              approxCanvasX,
              approxCanvasY,
              approxCanvasW,
              approxCanvasH,
            );

            const coreHeightPdf = (sample.coreHeightPx ?? approxCanvasH * 0.72) / pxScale;
            const strokeWidthPdf = (sample.strokeWidthPx ?? 0) / pxScale;
            const vis = measureVisualWordMetrics(
              measureCtx,
              wTok.word,
              meta.fontFamily,
              initialBold,
              runItalic,
              coreHeightPdf,
              strokeWidthPdf,
              rawFontSizePdf,
            );
            const runBold = initialBold || (!meta.weightExplicit && vis.strokeBold);

            // Auto-calibrate font size if the PDF embeds an unbundled/scaled custom font whose cap-height differs from the drawn font
            const expectedVisPx = rawFontSizePdf * vis.spanFrac * pxScale;
            const actualCorePx = sample.coreHeightPx ?? expectedVisPx;
            const relDiff = Math.abs(vis.visualFontSizePdf - rawFontSizePdf) / Math.max(1, rawFontSizePdf);
            const hasAlnumWord = wTok.word.length >= 2 && /[A-Za-z0-9$€£₹]/.test(wTok.word);
            let fontSizePdf = rawFontSizePdf;
            if (hasAlnumWord && actualCorePx >= 5) {
              if (!meta.fontKnown && Math.abs(actualCorePx - expectedVisPx) >= 1.5 && relDiff > 0.06 && relDiff <= 0.65) {
                fontSizePdf = vis.visualFontSizePdf;
              } else if (meta.fontKnown && Math.abs(actualCorePx - expectedVisPx) >= 2.4 && relDiff > 0.14 && relDiff <= 0.65) {
                fontSizePdf = vis.visualFontSizePdf;
              }
            }

            let fAscent = fontSizePdf * 0.905;
            let fDescent = fontSizePdf * 0.21;
            if (measureCtx) {
              measureCtx.font = `${runItalic ? 'italic ' : ''}${runBold ? '700 ' : '400 '}${fontSizePdf}px ${meta.fontFamily}`;
              const tm = measureCtx.measureText('Hyg');
              if (tm.fontBoundingBoxAscent) fAscent = tm.fontBoundingBoxAscent;
              if (tm.fontBoundingBoxDescent) fDescent = tm.fontBoundingBoxDescent;
            }
            const cssBaselineOffsetPdf = (fontSizePdf + fAscent - fDescent) / 2;

            const snappedXRatio = Math.max(0, sample.snappedX / canvas.width);
            const snappedYRatio = Math.max(0, sample.snappedY / canvas.height);
            const snappedWRatio = Math.min(1 - snappedXRatio, sample.snappedW / canvas.width);
            const snappedHRatio = Math.min(1 - snappedYRatio, sample.snappedH / canvas.height);

            const snappedLeftPdf = (sample.snappedX + 1) / pxScale;
            const maskPdfX = sample.snappedX / pxScale;
            const maskPdfWidth = sample.snappedW / pxScale;
            const maskPdfHeight = sample.snappedH / pxScale;
            const maskPdfY = vp1.height - (sample.snappedY + sample.snappedH) / pxScale;
            const cssTopPdf = (vp1.height - wTok.yPdf) - cssBaselineOffsetPdf;

            runs.push({
              id: `p${p}_r${idx}_w${wIdx}`,
              pageNumber: p,
              text: wTok.word,
              xPdf: snappedLeftPdf,
              yPdf: wTok.yPdf,
              widthPdf: Math.max(wTok.widthPdf, maskPdfWidth - 2 / pxScale),
              heightPdf: wTok.heightPdf,
              maskPdfX,
              maskPdfY,
              maskPdfWidth,
              maskPdfHeight,
              fontSizePdf,
              xRatio: snappedLeftPdf / vp1.width,
              yRatio: Math.max(0, (vp1.height - wTok.yPdf - fontSizePdf) / vp1.height),
              wRatio: Math.min(1, wTok.widthPdf / vp1.width),
              hRatio: Math.min(1, (heightPdf * 1.24) / vp1.height),
              maskXRatio: snappedXRatio,
              maskYRatio: snappedYRatio,
              maskWRatio: snappedWRatio,
              maskHRatio: snappedHRatio,
              textTopRatio: Math.max(0, cssTopPdf / vp1.height),
              fontFamily: meta.fontFamily,
              bold: runBold,
              italic: runItalic,
              color: sample.inkHex,
              bgColor: sample.bgHex,
              maskPatchDataUrl: sample.maskPatchDataUrl,
              fontKnown: meta.fontKnown,
              weightExplicit: meta.weightExplicit || Boolean(commonFont?.bold || commonFont?.black),
              source: 'native',
            });
          });
        }

        // Merge any OCR words recognized on this page that don't duplicate native vector runs
        const ocrPageWords = ocrWordsRef.current[p] || [];
        for (const ow of ocrPageWords) {
          const overlapsNative = runs.some((nr) => {
            const ox = Math.max(0, Math.min(nr.xRatio + nr.wRatio, ow.xRatio + ow.wRatio) - Math.max(nr.xRatio, ow.xRatio));
            const oy = Math.max(0, Math.min(nr.yRatio + nr.hRatio, ow.yRatio + ow.hRatio) - Math.max(nr.yRatio, ow.yRatio));
            const inter = ox * oy;
            const owArea = Math.max(0.00001, ow.wRatio * ow.hRatio);
            return inter / owArea > 0.5;
          });
          if (!overlapsNative) {
            runs.push(ow);
          }
        }

        rendered.push({
          pageNumber: p,
          pdfWidth: vp1.width,
          pdfHeight: vp1.height,
          renderWidth: vp1.width * targetZoom,
          renderHeight: vp1.height * targetZoom,
          dataUrl: canvas.toDataURL('image/png'),
          imageCount: pageImageCount,
          runs,
        });
      }
      setPages(rendered);
      setStatusMsg(`Loaded ${rendered.length} page(s) ready`);
    } catch (err) {
      setStatusMsg(`Render error: ${(err as Error).message}`);
    } finally {
      setLoadingPdf(false);
    }
  }, []);

  const loadNewPdfBuffer = useCallback(
    async (bytes: Uint8Array, name: string) => {
      setDocName(name);
      basePdfBytesRef.current = bytes;
      setPdfBytes(bytes);
      setSyncedEditSigs({});
      syncSeqRef.current += 1;
      setEditedTexts([]);
      setFloatingTexts([]);
      setImages([]);
      setImageMasks([]);
      setHighlights([]);
      setRedactions([]);
      setSignatures([]);
      setWatermarks([]);
      setPageNumbers([]);
      setRotations({});
      setDeletedPages([]);
      setShapes([]);
      setLinks([]);
      setFormFields([]);
      setBookmarks([]);
      setImageWatermarks([]);
      setFlattenOnSave(false);
      setRemoveAnnotsOnSave(false);
      setExistingFormFields([]);
      setFormValues({});
      setUndoStack([]);
      setSigAudit(null);
      setClickedAiHighlight(null);
      setSelectedPdfText('');
      setOcrWordsByPage({});
      ocrWordsRef.current = {};
      setOcrLastSummary(null);
      setOcrError(null);
      setStyleAuditBadge(null);
      manualLocksRef.current = {};
      quotaChargedToolsRef.current.clear();
      setSelectedRunId(null);
      setEditingRunId(null);
      setActivePage(1);
      await renderPdfDocument(bytes, zoom, true);
      try {
        const detectedForms = await extractExistingFormFields(bytes);
        setExistingFormFields(detectedForms);
        if (detectedForms.length > 0) {
          const initialVals: Record<string, string | boolean> = {};
          detectedForms.forEach((f) => {
            initialVals[f.name] = f.value;
          });
          setFormValues(initialVals);
        }
      } catch {
        // Ignore if encrypted or no AcroForm dictionary
      }
    },
    [renderPdfDocument, zoom],
  );

  // Initialize Sample PDF + Quota + URL tool
  useEffect(() => {
    void getInitialQuotaStatus().then(setQuotaInfo);
    void (async () => {
      const sample = await createSamplePdfBytes();
      await loadNewPdfBuffer(sample, 'PDFsphere_Sample.pdf');
    })();
    // Intentionally runs once on mount; URL tool synced below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialTool === 'ai-assistant' || initialTool === 'extract-contacts') {
      setAiOpen(true);
    } else if (
      [
        'split',
        'split-pages',
        'split-size',
        'split-bookmarks',
        'split-half',
        'split-text',
        'alternate-mix',
        'organize',
        'remove-pages',
        'rotate',
        'crop',
        'resize',
        'compress',
        'deskew',
        'protect',
        'unlock',
        'watermark',
        'create-forms',
        'flatten',
        'pdf-to-jpg',
        'pdf-to-ppt',
        'html-to-pdf',
        'word-to-pdf',
        'bates',
        'bookmarks',
        'rename',
        'repair',
        'remove-annotations',
      ].includes(initialTool)
    ) {
      setSuiteModalTool(initialTool);
    } else if (
      initialTool === 'edit-text' ||
      initialTool === 'add-text' ||
      initialTool === 'add-image' ||
      initialTool === 'edit-image' ||
      initialTool === 'add-shape' ||
      initialTool === 'add-link' ||
      initialTool === 'sign' ||
      initialTool === 'verify-signature' ||
      initialTool === 'ocr' ||
      initialTool === 'redact' ||
      initialTool === 'page-numbers'
    ) {
      setActiveTool(initialTool as ActiveTool);
      if (initialTool === 'sign') setSignModalOpen(true);
    } else if (initialTool === 'merge') {
      setStatusMsg('Ready to Merge PDFs — click "Merge PDFs" above to combine multiple files.');
    } else if (initialTool === 'jpg-to-pdf') {
      setStatusMsg('Ready for JPG to PDF — click "JPG to PDF" above to select images.');
    } else if (initialTool === 'extract-pages') {
      setSuiteModalTool('split-pages');
    } else if (initialTool === 'pdf-to-word' || initialTool === 'pdf-to-excel' || initialTool === 'pdf-to-txt') {
      setStatusMsg(`Ready for ${initialTool.toUpperCase()} — open any PDF or use Sample PDF and click Convert above.`);
    }
  }, [initialTool]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedImageId) {
        e.preventDefault();
        pushUndo();
        setImages((prev) => prev.filter((im) => im.id !== selectedImageId));
        setSelectedImageId(null);
        setStatusMsg('Removed selected image');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedImageId, pushUndo]);

  const changeZoom = async (delta: number) => {
    const next = Math.max(0.35, Math.min(2.2, Number((zoom + delta).toFixed(2))));
    setZoom(next);
    const src = basePdfBytesRef.current || pdfBytes;
    if (src) {
      await renderPdfDocument(src, next);
      if (editedTexts.length > 0 || floatingTexts.length > 0) {
        const updatedPdf = await exportEditedPdf(src, {
          editedTexts,
          floatingTexts,
          images,
          imageMasks,
          highlights,
          redactions,
          signatures,
          watermarks,
          pageNumbers,
          rotations,
          deletedPages,
        });
        setPdfBytes(updatedPdf);
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
        const liveDoc = await pdfjsLib.getDocument({ data: updatedPdf.slice(0), cMapUrl: '/cmaps/', cMapPacked: true }).promise;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const updatedUrls: Record<number, string> = {};
        for (let p = 1; p <= liveDoc.numPages; p += 1) {
          const pg = await liveDoc.getPage(p);
          const vp1 = pg.getViewport({ scale: 1 });
          const maxDisplaySide = Math.max(vp1.width * next, vp1.height * next, 1);
          const effPx = Math.min(next * dpr, (2800 / maxDisplaySide) * next);
          const vp = pg.getViewport({ scale: effPx });
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.floor(vp.width));
          c.height = Math.max(1, Math.floor(vp.height));
          const cx = c.getContext('2d', { willReadFrequently: true });
          if (cx) {
            cx.fillStyle = '#ffffff';
            cx.fillRect(0, 0, c.width, c.height);
            await pg.render({ canvasContext: cx, viewport: vp }).promise;
          }
          updatedUrls[p] = c.toDataURL('image/png');
        }
        setPages((prev) => prev.map((pg) => (updatedUrls[pg.pageNumber] ? { ...pg, dataUrl: updatedUrls[pg.pageNumber] } : pg)));
      }
    }
  };

  const fullExtractedText = useMemo(() => {
    return pages
      .map((p) => {
        const lines = p.runs.map((r) => {
          const override = editedTexts.find((e) => e.id === r.id);
          return override ? override.newText : r.text;
        });
        return `--- Page ${p.pageNumber} ---\n${lines.join(' ')}`;
      })
      .join('\n\n');
  }, [pages, editedTexts]);

  const searchHits = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return new Set<string>();
    const ids = new Set<string>();
    for (const p of pages) {
      for (const r of p.runs) {
        const override = editedTexts.find((e) => e.id === r.id);
        const text = (override ? override.newText : r.text).toLowerCase();
        if (text.includes(q)) ids.add(r.id);
      }
    }
    return ids;
  }, [pages, editedTexts, searchTerm]);

  const handleFileOpen = async (file: File) => {
    const arr = new Uint8Array(await file.arrayBuffer());
    await loadNewPdfBuffer(arr, file.name);
  };

  const handleSaveEditedPdf = async () => {
    const base = basePdfBytesRef.current || pdfBytes;
    if (!base) return;
    if (!(await handleQuotaCheck('save-pdf'))) return;
    setStatusMsg('Preparing PDF download...');
    const out = await exportEditedPdf(base, {
      editedTexts,
      floatingTexts,
      images,
      imageMasks,
      highlights,
      redactions,
      signatures,
      watermarks,
      imageWatermarks,
      pageNumbers,
      rotations,
      deletedPages,
      shapes,
      links,
      formFields,
      formValues,
      bookmarks,
      flatten: flattenOnSave,
      removeAllAnnotations: removeAnnotsOnSave,
    });
    setPdfBytes(out);
    const outName = docName.replace(/\.pdf$/i, '') + '_edited.pdf';
    triggerDownload(out, outName, 'application/pdf');
    setStatusMsg(`Saved ${outName} (${out.length.toLocaleString()} bytes)`);
  };

  const handleVerifySignatures = async () => {
    if (!pdfBytes) return;
    if (!(await handleQuotaCheck('verify-signature'))) return;
    const res = inspectPdfSignatures(pdfBytes);
    setSigAudit(res);
    setStatusMsg(res.summary);
  };

  const handleRunOcr = async (targetPageNumbers?: number[]) => {
    setOcrError(null);
    if (loadingPdf || pages.length === 0) {
      setOcrError('Please wait for the PDF pages to finish loading before running OCR.');
      return;
    }
    const pageList =
      Array.isArray(targetPageNumbers) && targetPageNumbers.length > 0
        ? pages.filter((p) => targetPageNumbers.includes(p.pageNumber))
        : [pages.find((p) => p.pageNumber === activePage) || pages[0]];

    if (pageList.length === 0) return;
    if (!(await handleQuotaCheck('ocr'))) {
      setOcrError('Offline mode is locked for free users — connect online or use Admin App login.');
      return;
    }

    setOcrProgress(`Initializing local word-by-word OCR engine...`);
    try {
      const { createWorker } = await import('tesseract.js');
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const worker = await createWorker('eng', 1, {
        workerPath: `${origin}/tesseract/worker.min.js`,
        corePath: `${origin}/tesseract`,
        langPath: `${origin}/tesseract/lang`,
        workerBlobURL: false,
        cacheMethod: 'none',
        logger: (m: { status?: string; progress?: number }) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            setOcrProgress(`Recognizing text... ${Math.round(m.progress * 100)}%`);
          }
        },
      });

      const ocrMeasureCtx = document.createElement('canvas').getContext('2d');
      const nextWordsMap = { ...ocrWordsRef.current };
      const textChunks: string[] = [];
      let totalWords = 0;
      let totalConf = 0;

      for (const pageObj of pageList) {
        setOcrProgress(`Preparing Page ${pageObj.pageNumber} (${pageList.indexOf(pageObj) + 1}/${pageList.length})...`);
        const imgEl = new Image();
        imgEl.src = pageObj.dataUrl;
        await new Promise<void>((resolve, reject) => {
          imgEl.onload = () => resolve();
          imgEl.onerror = () => reject(new Error(`Could not decode Page ${pageObj.pageNumber} bitmap for OCR`));
        });

        const srcW = imgEl.naturalWidth || Math.max(1, Math.floor(pageObj.renderWidth));
        const srcH = imgEl.naturalHeight || Math.max(1, Math.floor(pageObj.renderHeight));
        const longSide = Math.max(srcW, srcH, 1);
        // Clamp OCR canvas cleanly between ~1400 and ~2200px long side so large scanner PDFs never hit WASM OOM
        const targetLong = Math.min(2200, Math.max(1400, longSide));
        const ocrScale = longSide > 2200 || longSide < 1200 ? targetLong / longSide : 1;
        const canvasW = Math.max(1, Math.round(srcW * ocrScale));
        const canvasH = Math.max(1, Math.round(srcH * ocrScale));

        const ocrCanvas = document.createElement('canvas');
        ocrCanvas.width = canvasW;
        ocrCanvas.height = canvasH;
        const ocrCtx = ocrCanvas.getContext('2d', { willReadFrequently: true });
        if (ocrCtx) {
          ocrCtx.fillStyle = '#ffffff';
          ocrCtx.fillRect(0, 0, canvasW, canvasH);
          ocrCtx.drawImage(imgEl, 0, 0, canvasW, canvasH);
        }

        setOcrProgress(`Scanning Page ${pageObj.pageNumber} word-by-word (font, style & color)...`);
        const { data } = await worker.recognize(ocrCanvas, {}, { text: true, blocks: true });
        totalConf += data.confidence || 0;

        type TessWord = {
          text?: string;
          bbox?: { x0: number; y0: number; x1: number; y1: number };
          font_size?: number;
          is_bold?: boolean;
          is_italic?: boolean;
          is_monospace?: boolean;
          is_serif?: boolean;
          font_name?: string;
        };

        const words: TessWord[] = Array.isArray(data.words) ? (data.words as TessWord[]) : [];
        if (words.length === 0 && Array.isArray(data.lines)) {
          for (const ln of data.lines as Array<{ words?: TessWord[] }>) {
            if (Array.isArray(ln.words)) words.push(...ln.words);
          }
        }
        if (words.length === 0 && Array.isArray(data.blocks)) {
          for (const blk of data.blocks as Array<{ paragraphs?: Array<{ lines?: Array<{ words?: TessWord[] }> }> }>) {
            for (const para of blk.paragraphs || []) {
              for (const ln of para.lines || []) {
                if (Array.isArray(ln.words)) words.push(...ln.words);
              }
            }
          }
        }

        const extractedRuns: PdfTextRun[] = [];
        let wordIdx = 0;

        for (const w of words) {
          const cleanText = String(w.text || '').trim();
          if (!cleanText || !w.bbox) continue;
          const bw = Math.max(2, w.bbox.x1 - w.bbox.x0);
          const bh = Math.max(4, w.bbox.y1 - w.bbox.y0);
          const appearance = snapWordAndSampleAppearance(ocrCtx, canvasW, canvasH, w.bbox.x0, w.bbox.y0, bw, bh);

          const maskXRatio = Math.max(0, appearance.snappedX / canvasW);
          const maskYRatio = Math.max(0, appearance.snappedY / canvasH);
          const maskWRatio = Math.min(1 - maskXRatio, appearance.snappedW / canvasW);
          const maskHRatio = Math.min(1 - maskYRatio, appearance.snappedH / canvasH);

          const xRatio = Math.max(0, (appearance.snappedX + 1) / canvasW);
          const yRatio = Math.max(0, w.bbox.y0 / canvasH);
          const wRatio = Math.min(1 - xRatio, bw / canvasW);
          const hRatio = Math.min(1 - yRatio, bh / canvasH);

          const xPdf = xRatio * pageObj.pdfWidth;
          const heightPdf = Math.max(6, hRatio * pageObj.pdfHeight);
          const coreHeightPdf = ((appearance.coreHeightPx ?? bh * 0.78) / canvasH) * pageObj.pdfHeight;
          const strokeWidthPdf = ((appearance.strokeWidthPx ?? 0) / canvasW) * pageObj.pdfWidth;
          const widthPdf = Math.max(6, wRatio * pageObj.pdfWidth);

          const guessedMeta = w.font_name
            ? mapPdfFontMeta(w.font_name, '')
            : w.is_monospace
              ? mapPdfFontMeta('Courier New', 'monospace')
              : w.is_serif
                ? mapPdfFontMeta('Times New Roman', 'serif')
                : mapPdfFontMeta('Arial', 'sans-serif');
          const fontFamily = guessedMeta.fontFamily;
          const ocrItalic = Boolean(w.is_italic) || guessedMeta.italic;

          const pass1 = measureVisualWordMetrics(
            ocrMeasureCtx,
            cleanText,
            fontFamily,
            Boolean(w.is_bold),
            ocrItalic,
            coreHeightPdf,
            strokeWidthPdf,
            heightPdf,
          );
          const fontSizePdf = Math.max(6, Math.min(heightPdf * 2.2, pass1.visualFontSizePdf));
          const pass2 = measureVisualWordMetrics(
            ocrMeasureCtx,
            cleanText,
            fontFamily,
            Boolean(w.is_bold) || pass1.strokeBold,
            ocrItalic,
            coreHeightPdf,
            strokeWidthPdf,
            fontSizePdf,
          );
          const ocrBold = Boolean(w.is_bold) || pass2.strokeBold || appearance.inferredBold;

          const coreBottomRatio = Math.min(1, (appearance.coreBottomPx ?? w.bbox.y1) / canvasH);
          const yPdf = Math.max(4, (1 - coreBottomRatio) * pageObj.pdfHeight + pass2.descentFrac * fontSizePdf);

          let fAsc = fontSizePdf * 0.905;
          let fDes = fontSizePdf * 0.21;
          if (ocrMeasureCtx) {
            ocrMeasureCtx.font = `${ocrItalic ? 'italic ' : ''}${ocrBold ? '700 ' : '400 '}${fontSizePdf}px ${fontFamily}`;
            const tm = ocrMeasureCtx.measureText('Hyg');
            if (tm.fontBoundingBoxAscent) fAsc = tm.fontBoundingBoxAscent;
            if (tm.fontBoundingBoxDescent) fDes = tm.fontBoundingBoxDescent;
          }
          const cssTopPdf = (pageObj.pdfHeight - yPdf) - (fontSizePdf + fAsc - fDes) / 2;

          extractedRuns.push({
            id: `p${pageObj.pageNumber}_ocr_${wordIdx += 1}`,
            pageNumber: pageObj.pageNumber,
            text: cleanText,
            xPdf,
            yPdf,
            widthPdf,
            heightPdf,
            maskPdfX: maskXRatio * pageObj.pdfWidth,
            maskPdfY: (1 - (maskYRatio + maskHRatio)) * pageObj.pdfHeight,
            maskPdfWidth: maskWRatio * pageObj.pdfWidth,
            maskPdfHeight: maskHRatio * pageObj.pdfHeight,
            fontSizePdf,
            xRatio,
            yRatio,
            wRatio,
            hRatio,
            maskXRatio,
            maskYRatio,
            maskWRatio,
            maskHRatio,
            textTopRatio: Math.max(0, cssTopPdf / pageObj.pdfHeight),
            fontFamily,
            bold: ocrBold,
            italic: ocrItalic,
            color: appearance.inkHex,
            bgColor: appearance.bgHex,
            maskPatchDataUrl: appearance.maskPatchDataUrl,
            fontKnown: false,
            weightExplicit: false,
            source: 'ocr',
          });
          totalWords += 1;
        }

        // Normalize OCR font size, baseline yPdf, and bold weight across same-line word cohorts
        for (const r of extractedRuns) {
          const lineCohort = extractedRuns.filter(
            (o) =>
              Math.abs(o.yPdf - r.yPdf) <= Math.max(4, r.fontSizePdf * 0.35) &&
              Math.max(o.fontSizePdf, r.fontSizePdf) / Math.max(1, Math.min(o.fontSizePdf, r.fontSizePdf)) <= 1.45,
          );
          if (lineCohort.length < 2) continue;
          const boldVotes = lineCohort.filter((o) => o.bold).length;
          if (boldVotes >= Math.ceil(lineCohort.length * 0.6)) r.bold = true;
          else if (boldVotes <= Math.floor(lineCohort.length * 0.3)) r.bold = false;

          const sameWeight = lineCohort.filter((o) => o.bold === r.bold);
          const szCohort = sameWeight.length >= 2 ? sameWeight : lineCohort;
          const sortedSz = szCohort.map((o) => o.fontSizePdf).sort((a, b) => a - b);
          const medSz = sortedSz[Math.floor(sortedSz.length / 2)];
          if (Math.abs(medSz - r.fontSizePdf) <= medSz * 0.25) {
            r.fontSizePdf = medSz;
          }
          const sortedY = lineCohort.map((o) => o.yPdf).sort((a, b) => a - b);
          const medY = sortedY[Math.floor(sortedY.length / 2)];
          if (Math.abs(medY - r.yPdf) <= medSz * 0.16) {
            r.yPdf = medY;
          }
          if (ocrMeasureCtx) {
            ocrMeasureCtx.font = `${r.italic ? 'italic ' : ''}${r.bold ? '700 ' : '400 '}${r.fontSizePdf}px ${r.fontFamily}`;
            const tm = ocrMeasureCtx.measureText('Hyg');
            const fAsc = tm.fontBoundingBoxAscent || r.fontSizePdf * 0.905;
            const fDes = tm.fontBoundingBoxDescent || r.fontSizePdf * 0.21;
            r.textTopRatio = Math.max(0, ((pageObj.pdfHeight - r.yPdf) - (r.fontSizePdf + fAsc - fDes) / 2) / pageObj.pdfHeight);
          }
        }

        nextWordsMap[pageObj.pageNumber] = extractedRuns;
        textChunks.push(
          `--- Page ${pageObj.pageNumber} (${extractedRuns.length} words, Confidence: ${Math.round(data.confidence || 0)}%) ---\n${(data.text || '').trim() || '(No readable text detected)'}`,
        );
      }

      await worker.terminate();

      ocrWordsRef.current = nextWordsMap;
      setOcrWordsByPage(nextWordsMap);

      setPages((prev) =>
        prev.map((pg) => {
          const ocrForPg = nextWordsMap[pg.pageNumber];
          if (!ocrForPg) return pg;
          const nativeOnly = pg.runs.filter((r) => r.source !== 'ocr');
          const nonOverlappingOcr = ocrForPg.filter((ow) =>
            !nativeOnly.some((nr) => {
              const ox = Math.max(0, Math.min(nr.xRatio + nr.wRatio, ow.xRatio + ow.wRatio) - Math.max(nr.xRatio, ow.xRatio));
              const oy = Math.max(0, Math.min(nr.yRatio + nr.hRatio, ow.yRatio + ow.hRatio) - Math.max(nr.yRatio, ow.yRatio));
              return (ox * oy) / Math.max(0.00001, ow.wRatio * ow.hRatio) > 0.5;
            }),
          );
          return { ...pg, runs: [...nativeOnly, ...nonOverlappingOcr] };
        }),
      );

      const avgConf = Math.round(totalConf / Math.max(1, pageList.length));
      const summaryLabel =
        totalWords > 0
          ? `OCR Page ${pageList.map((p) => p.pageNumber).join(', ')}: ${totalWords} editable words (${avgConf}% confidence) preserving font, style & color.`
          : `OCR finished on Page ${pageList.map((p) => p.pageNumber).join(', ')} — 0 words found (page may be blank or non-English handwriting).`;
      setOcrLastSummary(summaryLabel);
      setOcrModalText(textChunks.join('\n\n'));
      setActiveTool('edit-text');
      setStatusMsg(summaryLabel);
    } catch (err) {
      const msg = (err as Error)?.message || String(err);
      setOcrError(`OCR failed: ${msg}`);
      setStatusMsg(`OCR note: ${msg}`);
    } finally {
      setOcrProgress(null);
    }
  };

  const handlePageCanvasClick = async (e: React.MouseEvent<HTMLDivElement>, pageObj: RenderedPageData) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = Math.max(0.02, Math.min(0.88, (e.clientX - rect.left) / rect.width));
    const yRatio = Math.max(0.02, Math.min(0.9, (e.clientY - rect.top) / rect.height));

    if (activeTool === 'add-text') {
      if (!(await handleQuotaCheck('add-text'))) return;
      pushUndo();
      const xPdf = xRatio * pageObj.pdfWidth;
      const yPdf = (1 - yRatio) * pageObj.pdfHeight;
      let style = { fontSize: 14, fontFamily: 'Helvetica, Arial, sans-serif', bold: false, italic: false, color: '#111827' };
      if (copyNearbyStyle) {
        style = findNearestTextStyle(xPdf, yPdf, pageObj.runs, 160);
      }
      const id = `ft_${Date.now()}`;
      setFloatingTexts((prev) => [
        ...prev,
        {
          id,
          pageNumber: pageObj.pageNumber,
          xRatio,
          yRatio,
          text: 'New Text Block',
          fontSize: style.fontSize,
          fontFamily: style.fontFamily,
          color: style.color,
          bold: style.bold,
          italic: style.italic,
        },
      ]);
      if (autoStyleCheck && copyNearbyStyle) {
        setTimeout(() => {
          const fakeEdit: EditedTextItem = {
            id,
            pageNumber: pageObj.pageNumber,
            pdfX: xPdf,
            pdfY: yPdf,
            pdfWidth: 80,
            pdfHeight: style.fontSize,
            fontSizePdf: style.fontSize,
            originalText: '',
            newText: 'New Text Block',
            fontFamily: style.fontFamily,
            bold: style.bold,
            italic: style.italic,
            color: style.color,
          };
          const { corrected, adjustments } = reconcileWordStyleConsistency(fakeEdit, pageObj.runs, {});
          if (adjustments.length > 0) {
            setFloatingTexts((prev) =>
              prev.map((f) =>
                f.id === id
                  ? {
                      ...f,
                      color: corrected.color,
                      fontFamily: corrected.fontFamily,
                      fontSize: corrected.fontSizePdf,
                      bold: corrected.bold,
                      italic: corrected.italic,
                    }
                  : f,
              ),
            );
            setStyleAuditBadge({ state: 'corrected', label: `Auto-corrected ${adjustments.join(', ')} match ✓` });
          } else {
            setStyleAuditBadge({ state: 'matched', label: 'Color, font & style matched ✓' });
          }
        }, 20);
      }
      setSelectedFloatId(id);
      setActiveTool('reader');
      return;
    }

    if (activeTool === 'add-shape') {
      if (!(await handleQuotaCheck('add-shape'))) return;
      pushUndo();
      setShapes((prev) => [
        ...prev,
        {
          id: `shape_${Date.now()}`,
          pageNumber: pageObj.pageNumber,
          kind: shapeKind,
          xRatio,
          yRatio,
          widthRatio: 0.18,
          heightRatio: shapeKind === 'line' || shapeKind === 'arrow' ? 0.04 : 0.09,
          strokeColor: shapeStrokeColor,
          strokeWidth: 2,
          fillColor: shapeKind === 'rect' || shapeKind === 'circle' ? shapeStrokeColor : undefined,
          fillOpacity: 0.14,
        },
      ]);
      setStatusMsg(`Placed ${shapeKind} shape on Page ${pageObj.pageNumber}`);
      return;
    }

    if (activeTool === 'add-link') {
      if (!(await handleQuotaCheck('add-link'))) return;
      pushUndo();
      const targetUrl = pendingLinkUrl.trim() || 'https://pdfsphere.app';
      setLinks((prev) => [
        ...prev,
        {
          id: `link_${Date.now()}`,
          pageNumber: pageObj.pageNumber,
          xRatio,
          yRatio,
          widthRatio: 0.24,
          heightRatio: 0.036,
          url: targetUrl,
        },
      ]);
      setStatusMsg(`Added clickable link (${targetUrl}) on Page ${pageObj.pageNumber}`);
      return;
    }

    if (activeTool === 'create-forms') {
      if (!(await handleQuotaCheck('create-forms'))) return;
      pushUndo();
      const fieldName = `${pendingFormName.trim() || 'field'}_${formFields.length + 1}`;
      setFormFields((prev) => [
        ...prev,
        {
          id: `form_${Date.now()}`,
          pageNumber: pageObj.pageNumber,
          type: pendingFormType,
          name: fieldName,
          xRatio,
          yRatio,
          widthRatio: pendingFormType === 'checkbox' ? 0.035 : 0.24,
          heightRatio: pendingFormType === 'checkbox' ? 0.028 : 0.038,
          value: pendingFormType === 'dropdown' ? 'Option A' : '',
          options: pendingFormType === 'dropdown' ? ['Option A', 'Option B', 'Option C'] : undefined,
          checked: false,
        },
      ]);
      setStatusMsg(`Placed fillable ${pendingFormType} "${fieldName}" on Page ${pageObj.pageNumber}`);
      return;
    }

    if (activeTool === 'highlight' || activeTool === 'redact' || activeTool === 'mask-image') {
      if (!(await handleQuotaCheck(activeTool))) return;
      pushUndo();
      const box = {
        id: `${activeTool}_${Date.now()}`,
        pageNumber: pageObj.pageNumber,
        xRatio,
        yRatio,
        widthRatio: 0.24,
        heightRatio: activeTool === 'highlight' ? 0.028 : 0.09,
      };
      if (activeTool === 'highlight') setHighlights((prev) => [...prev, { ...box, color: '#fde047' }]);
      if (activeTool === 'redact') setRedactions((prev) => [...prev, box]);
      if (activeTool === 'mask-image') setImageMasks((prev) => [...prev, box]);
      setStatusMsg(`Placed ${activeTool} region on Page ${pageObj.pageNumber}`);
    }
  };

  const getEditSig = (e: EditedTextItem) =>
    `${e.newText}|${e.fontFamily}|${e.fontSizePdf}|${e.bold}|${e.italic}|${e.color}|${e.bgColor || ''}|${Boolean(e.transparentBg)}|${e.targetPdfX ?? ''}|${e.targetPdfY ?? ''}|${Boolean(e.deleted)}`;

  const syncLivePdfPage = useCallback(
    async (
      nextEdited: EditedTextItem[],
      nextFloating: FloatingTextItem[],
      pageNumberToRefresh: number,
      badgeAfterSync?: { state: 'matched' | 'corrected'; label: string },
    ) => {
      const base = basePdfBytesRef.current;
      if (!base) return;
      const mySeq = (syncSeqRef.current += 1);
      try {
        const updatedPdf = await exportEditedPdf(base, {
          editedTexts: nextEdited,
          floatingTexts: nextFloating,
          images,
          imageMasks,
          highlights,
          redactions,
          signatures,
          watermarks,
          pageNumbers,
          rotations,
          deletedPages,
        });
        if (mySeq !== syncSeqRef.current) return;
        setPdfBytes(updatedPdf);

        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
        const liveDoc = await pdfjsLib.getDocument({
          data: updatedPdf.slice(0),
          cMapUrl: '/cmaps/',
          cMapPacked: true,
        }).promise;
        if (mySeq !== syncSeqRef.current) return;

        const page = await liveDoc.getPage(pageNumberToRefresh);
        const vp1 = page.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const maxDisplaySide = Math.max(vp1.width * zoom, vp1.height * zoom, 1);
        const effectivePxScale = Math.min(zoom * dpr, (2800 / maxDisplaySide) * zoom);
        const vp = page.getViewport({ scale: effectivePxScale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
        }
        if (mySeq !== syncSeqRef.current) return;

        const freshUrl = canvas.toDataURL('image/png');
        setPages((prev) =>
          prev.map((pg) => (pg.pageNumber === pageNumberToRefresh ? { ...pg, dataUrl: freshUrl } : pg)),
        );

        const nextSigs: Record<string, string> = {};
        for (const item of nextEdited) {
          nextSigs[item.id] = getEditSig(item);
        }
        setSyncedEditSigs(nextSigs);
        if (badgeAfterSync) {
          setStyleAuditBadge(badgeAfterSync);
        }
      } catch (err) {
        setStatusMsg(`PDF sync note: ${(err as Error).message}`);
      }
    },
    [deletedPages, highlights, imageMasks, images, pageNumbers, redactions, rotations, signatures, watermarks, zoom],
  );

  syncLivePdfRef.current = async (eList, fList, pg) => {
    await syncLivePdfPage(eList, fList, pg);
  };

  const upsertRunEdit = async (
    run: PdfTextRun,
    patch: Partial<
      Pick<
        EditedTextItem,
        'newText' | 'fontFamily' | 'fontSizePdf' | 'bold' | 'italic' | 'color' | 'bgColor' | 'transparentBg' | 'targetPdfX' | 'targetPdfY' | 'deleted'
      >
    >,
    manualField?: keyof StyleManualLocks,
  ) => {
    if (manualField) {
      manualLocksRef.current[run.id] = {
        ...(manualLocksRef.current[run.id] || {}),
        [manualField]: true,
      };
    }
    const existing = editedTexts.find((item) => item.id === run.id);
    const merged: EditedTextItem = {
      id: run.id,
      pageNumber: run.pageNumber,
      pdfX: run.xPdf,
      pdfY: run.yPdf,
      pdfWidth: run.widthPdf,
      pdfHeight: run.heightPdf,
      maskPdfX: run.maskPdfX,
      maskPdfY: run.maskPdfY,
      maskPdfWidth: run.maskPdfWidth,
      maskPdfHeight: run.maskPdfHeight,
      fontSizePdf: patch.fontSizePdf ?? existing?.fontSizePdf ?? run.fontSizePdf,
      originalText: run.text,
      newText: patch.newText ?? existing?.newText ?? run.text,
      fontFamily: patch.fontFamily ?? existing?.fontFamily ?? run.fontFamily,
      bold: patch.bold ?? existing?.bold ?? run.bold,
      italic: patch.italic ?? existing?.italic ?? run.italic,
      color: patch.color ?? existing?.color ?? run.color,
      bgColor: patch.bgColor ?? existing?.bgColor ?? run.bgColor,
      maskPatchDataUrl: run.maskPatchDataUrl,
      transparentBg: patch.transparentBg ?? existing?.transparentBg ?? true,
      targetPdfX: patch.targetPdfX ?? existing?.targetPdfX,
      targetPdfY: patch.targetPdfY ?? existing?.targetPdfY,
      deleted: patch.deleted ?? existing?.deleted ?? false,
      fontKnown: run.fontKnown,
      weightExplicit: run.weightExplicit,
      source: run.source,
    };

    const hasMoved =
      (merged.targetPdfX !== undefined && Math.abs(merged.targetPdfX - run.xPdf) > 0.5) ||
      (merged.targetPdfY !== undefined && Math.abs(merged.targetPdfY - run.yPdf) > 0.5);

    const isUnchanged =
      !merged.deleted &&
      !hasMoved &&
      merged.newText === run.text &&
      merged.fontFamily === run.fontFamily &&
      merged.fontSizePdf === run.fontSizePdf &&
      merged.bold === run.bold &&
      merged.italic === run.italic &&
      merged.color === run.color;

    if (isUnchanged && !existing) return;
    if (!existing && !(await handleQuotaCheck('edit-text'))) return;

    // 1. Run immediate quick check right as word edition finishes -> auto-fix color/font/style/size/bg
    let finalEdit = merged;
    let badge: { state: 'matched' | 'corrected'; label: string } = {
      state: 'matched',
      label: hasMoved ? 'Moved (transparent bg) & PDF updated ✓' : 'Style matched & PDF updated ✓',
    };

    const pageData = pages.find((p) => p.pageNumber === run.pageNumber);
    if (autoStyleCheck && !merged.deleted && pageData) {
      setStyleAuditBadge({ state: 'checking', label: 'Checking style & updating PDF...' });
      const editedIdSet = new Set(editedTexts.map((e) => e.id));
      editedIdSet.add(run.id);
      const uneditedPeers = pageData.runs.filter((r) => r.id !== run.id && !editedIdSet.has(r.id));
      const baseLocks = manualLocksRef.current[run.id] || {};
      const effLocks = hasMoved ? { ...baseLocks, bgColor: true } : baseLocks;
      const { corrected, adjustments } = reconcileWordStyleConsistency(merged, uneditedPeers, effLocks);
      finalEdit = corrected;

      if (adjustments.length > 0) {
        badge = {
          state: 'corrected',
          label: `Fixed ${adjustments.join(', ')} & PDF updated ✓`,
        };
        if (adjustments.some((a) => a === 'font' || a === 'weight' || a === 'italic' || a === 'size')) {
          const mCtx = document.createElement('canvas').getContext('2d');
          if (mCtx) {
            const fSz = corrected.fontSizePdf || 11;
            mCtx.font = `${corrected.italic ? 'italic ' : ''}${corrected.bold ? '700 ' : '400 '}${fSz}px ${corrected.fontFamily}`;
            const tm = mCtx.measureText('Hyg');
            const fAsc = tm.fontBoundingBoxAscent || fSz * 0.905;
            const fDes = tm.fontBoundingBoxDescent || fSz * 0.21;
            const nextTopRatio = Math.max(0, ((pageData.pdfHeight - corrected.pdfY) - (fSz + fAsc - fDes) / 2) / pageData.pdfHeight);
            setPages((prevPages) =>
              prevPages.map((pg) =>
                pg.pageNumber !== run.pageNumber
                  ? pg
                  : {
                      ...pg,
                      runs: pg.runs.map((r) => (r.id === run.id ? { ...r, textTopRatio: nextTopRatio } : r)),
                    },
              ),
            );
          }
        }
      }
    }

    pushUndo();
    const nextEdited = [...editedTexts.filter((item) => item.id !== run.id), finalEdit];
    setEditedTexts(nextEdited);
    setStatusMsg(
      finalEdit.deleted
        ? `Removed "${run.text}" & updated PDF`
        : hasMoved
          ? `Moved "${finalEdit.newText}" with transparent bg in PDF`
          : `Updated "${finalEdit.newText}" in PDF`,
    );

    // 2. Immediately rebuild & re-render the real PDF at the exact same time
    await syncLivePdfPage(nextEdited, floatingTexts, run.pageNumber, badge);
  };

  const startDraggingRun = (
    e: React.MouseEvent,
    run: PdfTextRun,
    pageObj: RenderedPageData,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const pageEl = document.getElementById(`pdf-page-${pageObj.pageNumber}`);
    if (!pageEl) return;
    const rect = pageEl.getBoundingClientRect();
    const existing = editedTexts.find((item) => item.id === run.id);
    const startPdfX = existing?.targetPdfX ?? run.xPdf;
    const startPdfY = existing?.targetPdfY ?? run.yPdf;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let curX = startPdfX;
    let curY = startPdfY;
    let moved = false;

    setSelectedRunId(run.id);
    setSelectedImageId(null);
    setSelectedFloatId(null);
    setEditingRunId(null);

    const onMove = (ev: MouseEvent) => {
      const dxPx = ev.clientX - startClientX;
      const dyPx = ev.clientY - startClientY;
      if (Math.hypot(dxPx, dyPx) >= 3) moved = true;
      if (!moved) return;
      curX = Math.max(4, Math.min(pageObj.pdfWidth - 16, startPdfX + (dxPx / Math.max(1, rect.width)) * pageObj.pdfWidth));
      curY = Math.max(6, Math.min(pageObj.pdfHeight - 8, startPdfY - (dyPx / Math.max(1, rect.height)) * pageObj.pdfHeight));
      setDragPreview({ runId: run.id, pageNumber: pageObj.pageNumber, xPdf: curX, yPdf: curY });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDragPreview(null);
      if (moved) {
        void upsertRunEdit(run, { targetPdfX: curX, targetPdfY: curY, transparentBg: true });
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startDraggingImage = (
    e: React.MouseEvent,
    img: OverlayImageItem,
    pageObj: RenderedPageData,
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const pageEl = document.getElementById(`pdf-page-${pageObj.pageNumber}`);
    if (!pageEl) return;
    const rect = pageEl.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origX = img.xRatio;
    const origY = img.yRatio;
    let moved = false;

    setSelectedImageId(img.id);
    setSelectedFloatId(null);
    setSelectedRunId(null);

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      if (!moved && Math.hypot(dx, dy) < 2) return;
      if (!moved) {
        moved = true;
        pushUndo();
      }
      const nextX = Math.max(0, Math.min(1 - Math.min(0.95, img.widthRatio), origX + dx / Math.max(1, rect.width)));
      const nextY = Math.max(0, Math.min(1 - Math.min(0.95, img.heightRatio), origY + dy / Math.max(1, rect.height)));
      setImages((prev) => prev.map((it) => (it.id === img.id ? { ...it, xRatio: nextX, yRatio: nextY } : it)));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved) setStatusMsg('Moved image');
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResizingImage = (
    e: React.MouseEvent,
    img: OverlayImageItem,
    dir: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w',
    pageObj: RenderedPageData,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const pageEl = document.getElementById(`pdf-page-${pageObj.pageNumber}`);
    if (!pageEl) return;
    const rect = pageEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const ox = img.xRatio;
    const oy = img.yRatio;
    const ow = img.widthRatio;
    const oh = img.heightRatio;
    const aspect = ow / Math.max(0.01, oh);
    const keepAspect = img.lockAspect !== false;
    let pushed = false;

    const onMove = (ev: MouseEvent) => {
      const dxR = (ev.clientX - startX) / Math.max(1, rect.width);
      const dyR = (ev.clientY - startY) / Math.max(1, rect.height);
      if (!pushed && (Math.abs(dxR) > 0.002 || Math.abs(dyR) > 0.002)) {
        pushed = true;
        pushUndo();
      }
      let nx = ox;
      let ny = oy;
      let nw = ow;
      let nh = oh;

      if (dir.includes('e')) nw = Math.max(0.04, Math.min(0.96 - ox, ow + dxR));
      if (dir.includes('w')) {
        const wCand = Math.max(0.04, ow - dxR);
        nx = Math.max(0, ox + (ow - wCand));
        nw = ox + ow - nx;
      }
      if (dir.includes('s')) nh = Math.max(0.03, Math.min(0.96 - oy, oh + dyR));
      if (dir.includes('n')) {
        const hCand = Math.max(0.03, oh - dyR);
        ny = Math.max(0, oy + (oh - hCand));
        nh = oy + oh - ny;
      }

      if (keepAspect) {
        if (dir === 'n' || dir === 's') {
          nw = Math.max(0.04, Math.min(0.96, nh * aspect));
        } else {
          nh = Math.max(0.03, Math.min(0.96, nw / aspect));
        }
      }

      setImages((prev) =>
        prev.map((it) => (it.id === img.id ? { ...it, xRatio: nx, yRatio: ny, widthRatio: nw, heightRatio: nh } : it)),
      );
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (pushed) setStatusMsg('Resized image');
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const commitInlineEdit = async (run: PdfTextRun) => {
    if (!editingRunId) return;
    const trimmed = editingDraft;
    setEditingRunId(null);
    await upsertRunEdit(run, { newText: trimmed });
  };

  const handleConvertAction = async (kind: 'word' | 'excel' | 'txt' | 'jpg') => {
    if (pages.length === 0) return;
    if (!(await handleQuotaCheck(`pdf-to-${kind}`))) return;
    const base = docName.replace(/\.pdf$/i, '');
    const pageLines = pages.map((p) =>
      p.runs.map((r) => editedTexts.find((e) => e.id === r.id)?.newText ?? r.text),
    );
    if (kind === 'word') {
      triggerDownload(buildWordDocFromPages(base, pageLines), `${base}.doc`, 'application/msword');
      setStatusMsg(`Exported ${base}.doc`);
    } else if (kind === 'excel') {
      triggerDownload(buildCsvFromPages(pageLines), `${base}.csv`, 'text/csv');
      setStatusMsg(`Exported ${base}.csv`);
    } else if (kind === 'txt') {
      triggerDownload(buildPlainTextFromPages(pageLines), `${base}.txt`, 'text/plain');
      setStatusMsg(`Exported ${base}.txt`);
    } else if (kind === 'jpg') {
      const target = pages.find((p) => p.pageNumber === activePage) || pages[0];
      const img = new Image();
      img.src = target.dataUrl;
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
      });
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0);
      }
      const jpgUrl = c.toDataURL('image/jpeg', 0.92);
      const bin = atob(jpgUrl.split(',')[1]);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      triggerDownload(arr, `${base}_page${target.pageNumber}.jpg`, 'image/jpeg');
      setStatusMsg(`Downloaded Page ${target.pageNumber} as JPG`);
    }
  };

  const selectedImg = images.find((i) => i.id === selectedImageId) || null;
  const selectedFloat = floatingTexts.find((f) => f.id === selectedFloatId) || null;
  const selectedWordRun = useMemo(() => {
    if (!selectedRunId) return null;
    for (const p of pages) {
      const hit = p.runs.find((r) => r.id === selectedRunId);
      if (hit) return hit;
    }
    return null;
  }, [pages, selectedRunId]);
  const selectedWordEdit = selectedWordRun ? editedTexts.find((e) => e.id === selectedWordRun.id) || null : null;

  return (
    <div className="h-[calc(100vh-64px)] flex flex-col bg-slate-100 text-slate-900 overflow-hidden">
      {/* Hidden File Pickers */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileOpen(f);
          e.target.value = '';
        }}
      />
      <input
        ref={mergeInputRef}
        type="file"
        multiple
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={async (e) => {
          const files = [...(e.target.files || [])];
          if (files.length < 2) return;
          if (!(await handleQuotaCheck('merge'))) return;
          const buffers = await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer())));
          const merged = await mergePdfDocuments(buffers);
          await loadNewPdfBuffer(merged, `Merged_${files.length}_PDFs.pdf`);
          e.target.value = '';
        }}
      />
      <input
        ref={imageUploadRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          if (!(await handleQuotaCheck('add-image'))) return;
          const reader = new FileReader();
          reader.onload = () => {
            const pickedUrl = String(reader.result || '');
            const probe = new Image();
            probe.onload = () => {
              const natW = Math.max(1, probe.naturalWidth || 300);
              const natH = Math.max(1, probe.naturalHeight || 200);
              const pageObj = pages.find((p) => p.pageNumber === activePage) || pages[0];
              const pageAspect = pageObj ? pageObj.pdfWidth / Math.max(1, pageObj.pdfHeight) : 0.75;
              const replaceId = replaceImageTargetRef.current;
              replaceImageTargetRef.current = null;
              pushUndo();

              if (replaceId) {
                setImages((prev) =>
                  prev.map((img) =>
                    img.id === replaceId
                      ? {
                          ...img,
                          dataUrl: pickedUrl,
                          rawDataUrl: pickedUrl,
                          crop: { top: 0, right: 0, bottom: 0, left: 0 },
                          brightness: img.brightness ?? 100,
                          heightRatio: Math.max(0.05, Math.min(0.8, (img.widthRatio * natH * pageAspect) / natW)),
                        }
                      : img,
                  ),
                );
                setSelectedImageId(replaceId);
                setStatusMsg('Replaced image cleanly');
                return;
              }

              const id = `img_${Date.now()}`;
              const initW = 0.28;
              const initH = Math.max(0.05, Math.min(0.65, (initW * natH * pageAspect) / natW));
              setImages((prev) => [
                ...prev,
                {
                  id,
                  pageNumber: activePage,
                  xRatio: 0.14,
                  yRatio: 0.16,
                  widthRatio: initW,
                  heightRatio: initH,
                  dataUrl: pickedUrl,
                  rawDataUrl: pickedUrl,
                  crop: { top: 0, right: 0, bottom: 0, left: 0 },
                  brightness: 100,
                  opacity: 1,
                  lockAspect: true,
                  rotation: 0,
                  zIndex: 35,
                  wrapMode: 'in-front',
                },
              ]);
              setSelectedImageId(id);
              setActiveTool('edit-image');
              setStatusMsg('Image added — drag, resize corners, crop, or adjust opacity & brightness.');
            };
            probe.src = pickedUrl;
          };
          reader.readAsDataURL(f);
          e.target.value = '';
        }}
      />
      <input
        ref={jpgToPdfRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={async (e) => {
          const files = [...(e.target.files || [])];
          if (files.length === 0) return;
          if (!(await handleQuotaCheck('jpg-to-pdf'))) return;
          const urls = await Promise.all(
            files.map(
              (f) =>
                new Promise<string>((res) => {
                  const r = new FileReader();
                  r.onload = () => res(String(r.result || ''));
                  r.readAsDataURL(f);
                }),
            ),
          );
          const out = await imagesToPdfDocument(urls);
          await loadNewPdfBuffer(out, 'Images_Combined.pdf');
          e.target.value = '';
        }}
      />

      {/* TOP STUDIO TOOLBAR */}
      <div className="bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Open PDF
          </button>
          <button
            onClick={async () => loadNewPdfBuffer(await createSamplePdfBytes(), 'PDFsphere_Sample.pdf')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
          >
            Sample PDF
          </button>

          <div className="h-5 w-px bg-slate-200 mx-1" />

          {/* Core Edit / Security Tools */}
          {(
            [
              { id: 'reader', label: 'Reader', icon: FileText },
              { id: 'edit-text', label: 'Edit Text', icon: Type },
              { id: 'add-text', label: 'Add Text', icon: Plus },
              { id: 'add-image', label: 'Add Image', icon: FileImage, onClick: () => { replaceImageTargetRef.current = null; imageUploadRef.current?.click(); } },
              { id: 'add-shape', label: 'Shapes', icon: Shapes },
              { id: 'add-link', label: 'Add Link', icon: Link2 },
              { id: 'create-forms', label: 'Create Forms', icon: CheckSquare },
              { id: 'mask-image', label: 'Mask Region', icon: Eraser },
              { id: 'highlight', label: 'Highlight', icon: Highlighter },
              { id: 'redact', label: 'Redact', icon: Lock },
            ] as Array<{ id: ActiveTool; label: string; icon: React.ComponentType<{ className?: string }>; onClick?: () => void }>
          ).map((btn) => {
            const Icon = btn.icon;
            const active = activeTool === btn.id;
            return (
              <button
                key={btn.id}
                onClick={() => {
                  if (btn.onClick) btn.onClick();
                  else setActiveTool(btn.id);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  active ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {btn.label}
              </button>
            );
          })}

          <button
            onClick={() => setSignModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer"
          >
            <PenTool className="w-3.5 h-3.5" />
            Sign
          </button>
          <button
            onClick={() => void handleVerifySignatures()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 text-xs font-bold cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Verify Sig
          </button>
          <button
            onClick={() => void handleRunOcr()}
            disabled={Boolean(ocrProgress)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-700 text-xs font-bold cursor-pointer"
          >
            <ScanText className="w-3.5 h-3.5" />
            {ocrProgress ? 'Scanning...' : 'OCR'}
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Find text..."
              className="w-32 pl-7 pr-2 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {searchHits.size > 0 && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
              {searchHits.size} match(es)
            </span>
          )}

          <button
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>

          <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white text-xs font-bold">
            <button onClick={() => void changeZoom(-0.15)} className="px-2 py-1 hover:bg-slate-100 cursor-pointer">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[11px]">{Math.round(zoom * 100)}%</span>
            <button onClick={() => void changeZoom(0.15)} className="px-2 py-1 hover:bg-slate-100 cursor-pointer">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={() => setAiOpen(!aiOpen)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              aiOpen ? 'bg-violet-700 text-white' : 'bg-violet-600 hover:bg-violet-700 text-white'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            AI Chat
          </button>

          <button
            onClick={() => void handleSaveEditedPdf()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold shadow-xs cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save PDF
          </button>
        </div>
      </div>

      {/* CONTEXTUAL SUB-BAR: Convert + Organize + Image Layout + Copy Nearby Style */}
      <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase text-slate-400 mr-1">Convert & Organize:</span>
          <button onClick={() => void handleConvertAction('word')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-blue-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <FileText className="w-3 h-3 text-blue-600" /> Word
          </button>
          <button onClick={() => void handleConvertAction('excel')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-emerald-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <FileSpreadsheet className="w-3 h-3 text-emerald-600" /> Excel
          </button>
          <button onClick={() => void handleConvertAction('jpg')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-amber-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <FileImage className="w-3 h-3 text-amber-600" /> JPG
          </button>
          <button
            onClick={async () => {
              if (!pdfBytes || !(await handleQuotaCheck('pdf-to-ppt'))) return;
              const pptx = await convertPdfToPptxViaCanvas(pdfBytes, docName.replace(/\.pdf$/i, ''));
              triggerDownload(pptx, `${docName.replace(/\.pdf$/i, '')}.pptx`, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
              setStatusMsg(`Exported ${docName.replace(/\.pdf$/i, '')}.pptx`);
            }}
            className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-orange-400 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Presentation className="w-3 h-3 text-orange-600" /> PPTX
          </button>
          <button onClick={() => void handleConvertAction('txt')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-slate-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <FileCode2 className="w-3 h-3 text-slate-600" /> TXT
          </button>
          <button onClick={() => mergeInputRef.current?.click()} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-orange-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Layers className="w-3 h-3 text-orange-600" /> Merge PDFs
          </button>
          <button onClick={() => setSuiteModalTool('alternate-mix')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-emerald-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Layers className="w-3 h-3 text-emerald-600" /> Alternate & Mix
          </button>
          <button onClick={() => setSuiteModalTool('organize')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-teal-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <LayoutGrid className="w-3 h-3 text-teal-600" /> Organize
          </button>
          <button onClick={() => setSuiteModalTool('split-pages')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-green-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Scissors className="w-3 h-3 text-green-600" /> Split Suite
          </button>
          <button onClick={() => jpgToPdfRef.current?.click()} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-amber-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Upload className="w-3 h-3 text-amber-600" /> JPG to PDF
          </button>
          <button onClick={() => setSuiteModalTool('word-to-pdf')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-indigo-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <FileText className="w-3 h-3 text-indigo-600" /> Word to PDF
          </button>
          <button onClick={() => setSuiteModalTool('html-to-pdf')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-violet-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <FileCode2 className="w-3 h-3 text-violet-600" /> HTML to PDF
          </button>
          <button onClick={() => setSuiteModalTool('compress')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-rose-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Sparkles className="w-3 h-3 text-rose-600" /> Compress
          </button>
          <button onClick={() => setSuiteModalTool('deskew')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-pink-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <RotateCw className="w-3 h-3 text-pink-600" /> Deskew
          </button>
          <button onClick={() => setSuiteModalTool('crop')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-rose-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Crop className="w-3 h-3 text-rose-600" /> Crop
          </button>
          <button onClick={() => setSuiteModalTool('resize')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-purple-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Maximize2 className="w-3 h-3 text-purple-600" /> Resize
          </button>
          <button onClick={() => setSuiteModalTool('protect')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-sky-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Lock className="w-3 h-3 text-sky-700" /> Protect
          </button>
          <button onClick={() => setSuiteModalTool('unlock')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-blue-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Unlock className="w-3 h-3 text-blue-700" /> Unlock
          </button>
          <button onClick={() => setSuiteModalTool('flatten')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-cyan-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Layers className="w-3 h-3 text-cyan-700" /> Flatten
          </button>
          <button onClick={() => setSuiteModalTool('bates')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-fuchsia-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Stamp className="w-3 h-3 text-fuchsia-600" /> Bates
          </button>
          <button onClick={() => setSuiteModalTool('bookmarks')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-pink-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Bookmark className="w-3 h-3 text-pink-600" /> Bookmarks
          </button>
          <button onClick={() => setSuiteModalTool('rename')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-pink-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Tag className="w-3 h-3 text-pink-700" /> Rename
          </button>
          <button onClick={() => setSuiteModalTool('repair')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-teal-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Wrench className="w-3 h-3 text-teal-600" /> Repair
          </button>
          <button onClick={() => setSuiteModalTool('remove-annotations')} className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-rose-400 font-semibold inline-flex items-center gap-1 cursor-pointer">
            <Eraser className="w-3 h-3 text-rose-700" /> Strip Annots
          </button>
          <button
            onClick={async () => {
              if (!pdfBytes || !(await handleQuotaCheck('rotate'))) return;
              pushUndo();
              setRotations((prev) => ({ ...prev, [activePage]: ((prev[activePage] || 0) + 90) % 360 }));
              setStatusMsg(`Queued +90° rotation for Page ${activePage} (Save PDF to apply)`);
            }}
            className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-purple-400 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCw className="w-3 h-3 text-purple-600" /> Rotate Page {activePage}
          </button>
          <button
            onClick={async () => {
              if (!pdfBytes || !(await handleQuotaCheck('extract-pages'))) return;
              const extracted = await extractPdfPages(pdfBytes, [activePage]);
              triggerDownload(extracted, `Page_${activePage}_${docName}`, 'application/pdf');
              setStatusMsg(`Extracted Page ${activePage}`);
            }}
            className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-red-400 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Scissors className="w-3 h-3 text-red-600" /> Extract Page {activePage}
          </button>
          <button
            onClick={() => setSuiteModalTool('watermark')}
            className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-purple-400 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-3 h-3 text-purple-600" /> Watermark
          </button>
          <button
            onClick={async () => {
              if (!(await handleQuotaCheck('page-numbers'))) return;
              pushUndo();
              setPageNumbers([{ prefix: 'Page ', position: 'bottom-center', fontSize: 10 }]);
              setStatusMsg('Added footer page numbers');
            }}
            className="px-2 py-1 rounded bg-white border border-slate-200 hover:border-indigo-400 font-semibold cursor-pointer"
          >
            # Page Numbers
          </button>
        </div>

        {/* Status + Quota Pill */}
        <div className="flex items-center gap-3">
          {activeTool === 'add-shape' && (
            <div className="inline-flex items-center gap-1.5 bg-cyan-50 border border-cyan-200 px-2 py-0.5 rounded-full">
              <span className="font-bold text-cyan-800">Shape:</span>
              <select
                value={shapeKind}
                onChange={(e) => setShapeKind(e.target.value as ShapeKind)}
                className="text-[11px] font-bold bg-transparent outline-none"
              >
                <option value="rect">Rectangle</option>
                <option value="circle">Circle / Oval</option>
                <option value="line">Line</option>
                <option value="arrow">Arrow</option>
              </select>
              <input type="color" value={shapeStrokeColor} onChange={(e) => setShapeStrokeColor(e.target.value)} className="w-4 h-4 rounded border-0 cursor-pointer" />
              <span className="text-[10px] text-cyan-700">Click page to place</span>
            </div>
          )}
          {activeTool === 'add-link' && (
            <div className="inline-flex items-center gap-1.5 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
              <span className="font-bold text-indigo-800">URL:</span>
              <input
                value={pendingLinkUrl}
                onChange={(e) => setPendingLinkUrl(e.target.value)}
                placeholder="https://..."
                className="text-[11px] px-1.5 py-0.5 bg-white border border-indigo-200 rounded w-44"
              />
              <span className="text-[10px] text-indigo-700">Click page to place</span>
            </div>
          )}
          {activeTool === 'create-forms' && (
            <div className="inline-flex items-center gap-1.5 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
              <select
                value={pendingFormType}
                onChange={(e) => setPendingFormType(e.target.value as typeof pendingFormType)}
                className="text-[11px] font-bold bg-white border border-indigo-200 rounded px-1"
              >
                <option value="text">Text Field</option>
                <option value="checkbox">Checkbox</option>
                <option value="dropdown">Dropdown</option>
              </select>
              <input
                value={pendingFormName}
                onChange={(e) => setPendingFormName(e.target.value)}
                placeholder="Field name"
                className="text-[11px] px-1.5 py-0.5 bg-white border border-indigo-200 rounded w-24"
              />
              <button
                type="button"
                onClick={() => setSuiteModalTool('create-forms')}
                className="text-[10px] font-bold text-indigo-700 underline cursor-pointer"
              >
                Fill Existing ({existingFormFields.length})
              </button>
            </div>
          )}
          {activeTool === 'edit-text' && (
            <button
              type="button"
              onClick={() => {
                setEditMoveMode((prev) => !prev);
                setEditingRunId(null);
              }}
              title="Drag any word to move it to your desired location with transparent page background"
              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full border cursor-pointer transition-colors ${
                editMoveMode
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'
              }`}
            >
              <Move className="w-3 h-3" />
              {editMoveMode ? 'Drag Text: ON' : 'Drag Text'}
            </button>
          )}
          {activeTool === 'add-text' && (
            <label className="inline-flex items-center gap-1.5 font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full cursor-pointer">
              <input
                type="checkbox"
                checked={copyNearbyStyle}
                onChange={(e) => setCopyNearbyStyle(e.target.checked)}
              />
              <Wand2 className="w-3 h-3" />
              Copy Nearby Style
            </label>
          )}
          <label
            title="Automatically runs a background verification & auto-correction check whenever text is edited so color, font, style & design match surrounding words."
            className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 bg-white border border-slate-300 px-2 py-0.5 rounded-full cursor-pointer"
          >
            <input
              type="checkbox"
              checked={autoStyleCheck}
              onChange={(e) => setAutoStyleCheck(e.target.checked)}
            />
            Auto-Check Style
          </label>
          {styleAuditBadge && (
            <span
              className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full ${
                styleAuditBadge.state === 'checking'
                  ? 'bg-amber-100 text-amber-900'
                  : styleAuditBadge.state === 'corrected'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-sky-100 text-sky-800'
              }`}
            >
              {styleAuditBadge.label}
            </span>
          )}
          <span className="text-[11px] font-semibold text-slate-600">{statusMsg}</span>
          <span
            title="All PDFsphere tools are 100% free online. Free offline release in 2 months (Admin offline unlocked)."
            className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 ${
              offlineBlocked
                ? 'bg-rose-100 text-rose-800'
                : !isOnline && isAdminOfflineUnlocked
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-emerald-100 text-emerald-800'
            }`}
          >
            {offlineBlocked ? (
              <>
                <WifiOff className="w-3 h-3" /> Offline Locked (2-Mo Release)
              </>
            ) : !isOnline && isAdminOfflineUnlocked ? (
              <>
                <CheckCircle2 className="w-3 h-3" /> Admin Offline ({ADMIN_EMAIL})
              </>
            ) : (
              <>
                <Wifi className="w-3 h-3" /> {quotaInfo.unlimited ? '100% Free Online' : '100% Free'}
              </>
            )}
          </span>
        </div>
      </div>

      {/* CONTEXTUAL FORMAT BAR WHEN IMAGE OR FLOATING TEXT SELECTED */}
      {selectedImg && (
        <div className="bg-blue-50 border-b border-blue-200 px-3 py-1.5 flex flex-wrap items-center gap-2 text-xs shrink-0">
          <span className="font-extrabold text-blue-900">Selected Image:</span>
          <button
            onClick={() => {
              replaceImageTargetRef.current = selectedImg.id;
              imageUploadRef.current?.click();
            }}
            className="px-2 py-1 rounded bg-white border border-blue-200 hover:bg-blue-100 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Upload className="w-3 h-3 text-blue-600" /> Replace
          </button>
          <button
            onClick={() => {
              setCropDraft(selectedImg.crop || { top: 0, right: 0, bottom: 0, left: 0 });
              setCropModalImgId(selectedImg.id);
            }}
            className="px-2 py-1 rounded bg-white border border-blue-200 hover:bg-blue-100 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Crop className="w-3 h-3 text-emerald-600" /> Crop Image
          </button>
          <button
            onClick={() => {
              pushUndo();
              setImages((prev) =>
                prev.map((img) => (img.id === selectedImg.id ? { ...img, rotation: (img.rotation + 90) % 360 } : img)),
              );
            }}
            className="px-2 py-1 rounded bg-white border border-blue-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCw className="w-3 h-3" /> Rotate
          </button>
          <button
            onClick={() => {
              pushUndo();
              setImages((prev) =>
                prev.map((img) => (img.id === selectedImg.id ? { ...img, flipX: !img.flipX } : img)),
              );
            }}
            className="px-2 py-1 rounded bg-white border border-blue-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <FlipHorizontal className="w-3 h-3" /> Flip H
          </button>
          <button
            onClick={() => {
              pushUndo();
              setImages((prev) =>
                prev.map((img) => (img.id === selectedImg.id ? { ...img, flipY: !img.flipY } : img)),
              );
            }}
            className="px-2 py-1 rounded bg-white border border-blue-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <FlipVertical className="w-3 h-3" /> Flip V
          </button>
          <div className="inline-flex items-center gap-1 bg-white border border-blue-200 rounded p-0.5">
            {(
              [
                { mode: 'in-front', label: 'In Front' },
                { mode: 'behind-text', label: 'Behind Text' },
                { mode: 'in-line', label: 'In Line' },
              ] as Array<{ mode: ImageLayoutWrap; label: string }>
            ).map((btn) => (
              <button
                key={btn.mode}
                type="button"
                onClick={() => {
                  pushUndo();
                  const curPageObj = pages.find((p) => p.pageNumber === selectedImg.pageNumber);
                  let snappedY = selectedImg.yRatio;
                  if (btn.mode === 'in-line' && curPageObj && curPageObj.runs.length > 0) {
                    const nearest = curPageObj.runs.reduce((best, r) =>
                      Math.abs(r.yRatio - selectedImg.yRatio) < Math.abs(best.yRatio - selectedImg.yRatio) ? r : best,
                    );
                    snappedY = Math.max(0, Math.min(0.95, nearest.yRatio));
                  }
                  setImages((prev) =>
                    prev.map((img) =>
                      img.id === selectedImg.id
                        ? {
                            ...img,
                            wrapMode: btn.mode,
                            yRatio: snappedY,
                            zIndex: btn.mode === 'behind-text' ? 5 : btn.mode === 'in-line' ? 18 : 35,
                            opacity: btn.mode === 'behind-text' && (img.opacity ?? 1) === 1 ? 0.65 : img.opacity ?? 1,
                          }
                        : img,
                    ),
                  );
                }}
                className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                  (selectedImg.wrapMode || 'in-front') === btn.mode
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 hover:bg-blue-50'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-1 font-semibold text-blue-900">
            Wrap:
            <select
              value={selectedImg.wrapMode || 'in-front'}
              onChange={(e) => {
                const mode = e.target.value as ImageLayoutWrap;
                pushUndo();
                setImages((prev) =>
                  prev.map((img) =>
                    img.id === selectedImg.id
                      ? {
                          ...img,
                          wrapMode: mode,
                          zIndex: mode === 'behind-text' ? 5 : mode === 'in-line' ? 18 : 35,
                        }
                      : img,
                  ),
                );
              }}
              className="px-1.5 py-0.5 bg-white border border-blue-200 rounded"
            >
              <option value="in-front">In Front of Text</option>
              <option value="behind-text">Behind Text</option>
              <option value="in-line">In Line with Text</option>
              <option value="square">Square Wrap</option>
              <option value="tight">Tight Wrap</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1 font-semibold text-blue-900">
            Size ({Math.round(selectedImg.widthRatio * 100)}%):
            <input
              type="range"
              aria-label="Image Size"
              min={0.06}
              max={0.92}
              step={0.02}
              value={selectedImg.widthRatio}
              onChange={(e) => {
                const w = Number(e.target.value);
                const aspect = selectedImg.widthRatio / Math.max(0.01, selectedImg.heightRatio);
                setImages((prev) =>
                  prev.map((img) =>
                    img.id === selectedImg.id
                      ? {
                          ...img,
                          widthRatio: w,
                          heightRatio: img.lockAspect === false ? img.heightRatio : Math.max(0.03, Math.min(0.92, w / aspect)),
                        }
                      : img,
                  ),
                );
              }}
              className="w-16"
            />
          </label>
          <label className="inline-flex items-center gap-1 font-semibold text-blue-900 cursor-pointer">
            <input
              type="checkbox"
              checked={selectedImg.lockAspect !== false}
              onChange={(e) => {
                const locked = e.target.checked;
                setImages((prev) =>
                  prev.map((img) => (img.id === selectedImg.id ? { ...img, lockAspect: locked } : img)),
                );
              }}
            />
            Lock Aspect
          </label>
          <label className="inline-flex items-center gap-1 font-semibold text-blue-900">
            Opacity ({Math.round((selectedImg.opacity ?? 1) * 100)}%):
            <input
              type="range"
              aria-label="Image Opacity"
              min={0.1}
              max={1}
              step={0.05}
              value={selectedImg.opacity ?? 1}
              onChange={(e) => {
                const op = Number(e.target.value);
                setImages((prev) => prev.map((img) => (img.id === selectedImg.id ? { ...img, opacity: op } : img)));
              }}
              className="w-16"
            />
          </label>
          <label className="inline-flex items-center gap-1 font-semibold text-blue-900">
            <Sun className="w-3.5 h-3.5 text-amber-600" />
            Brightness ({Math.round(selectedImg.brightness ?? 100)}%):
            <input
              type="range"
              aria-label="Image Brightness"
              min={30}
              max={200}
              step={5}
              value={selectedImg.brightness ?? 100}
              onChange={(e) => {
                const br = Number(e.target.value);
                setImages((prev) => prev.map((img) => (img.id === selectedImg.id ? { ...img, brightness: br } : img)));
              }}
              className="w-16"
            />
          </label>
          <button
            onClick={() => {
              pushUndo();
              setImages((prev) => prev.filter((img) => img.id !== selectedImg.id));
              setSelectedImageId(null);
              setStatusMsg('Removed image');
            }}
            className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" /> Remove
          </button>
        </div>
      )}

      {selectedFloat && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-3 py-1.5 flex flex-wrap items-center gap-2 text-xs shrink-0">
          <span className="font-extrabold text-emerald-900">Selected Floating Text:</span>
          <input
            type="text"
            value={selectedFloat.text}
            onChange={(e) => {
              const val = e.target.value;
              setFloatingTexts((prev) => prev.map((f) => (f.id === selectedFloat.id ? { ...f, text: val } : f)));
            }}
            className="px-2 py-1 bg-white border border-emerald-300 rounded w-56"
          />
          <input
            type="number"
            min={8}
            max={48}
            value={selectedFloat.fontSize}
            onChange={(e) => {
              const sz = Number(e.target.value) || 14;
              setFloatingTexts((prev) => prev.map((f) => (f.id === selectedFloat.id ? { ...f, fontSize: sz } : f)));
            }}
            className="w-16 px-2 py-1 bg-white border border-emerald-300 rounded"
          />
          <input
            type="color"
            value={selectedFloat.color}
            onChange={(e) => {
              const c = e.target.value;
              setFloatingTexts((prev) => prev.map((f) => (f.id === selectedFloat.id ? { ...f, color: c } : f)));
            }}
          />
          <button
            onClick={() =>
              setFloatingTexts((prev) => prev.map((f) => (f.id === selectedFloat.id ? { ...f, bold: !f.bold } : f)))
            }
            className={`px-2 py-1 rounded border font-bold cursor-pointer ${
              selectedFloat.bold ? 'bg-slate-900 text-white' : 'bg-white border-emerald-300'
            }`}
          >
            B
          </button>
          <button
            onClick={() => {
              pushUndo();
              setFloatingTexts((prev) => prev.filter((f) => f.id !== selectedFloat.id));
              setSelectedFloatId(null);
            }}
            className="px-2 py-1 rounded bg-red-600 text-white font-bold cursor-pointer"
          >
            Delete
          </button>
        </div>
      )}

      {selectedWordRun && (
        <div className="bg-indigo-50 border-b border-indigo-200 px-3 py-1.5 flex flex-wrap items-center gap-2 text-xs shrink-0">
          <span className="font-extrabold text-indigo-900">
            Word Style ({selectedWordRun.source === 'ocr' ? 'OCR' : 'PDF'}):
          </span>
          <select
            value={selectedWordEdit?.fontFamily ?? selectedWordRun.fontFamily}
            onChange={(e) => void upsertRunEdit(selectedWordRun, { fontFamily: e.target.value }, 'fontFamily')}
            className="px-2 py-1 bg-white border border-indigo-300 rounded text-xs"
          >
            {FONT_FAMILY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
            {!FONT_FAMILY_OPTIONS.some((o) => o.value === (selectedWordEdit?.fontFamily ?? selectedWordRun.fontFamily)) && (
              <option value={selectedWordEdit?.fontFamily ?? selectedWordRun.fontFamily}>
                {(selectedWordEdit?.fontFamily ?? selectedWordRun.fontFamily).split(',')[0]}
              </option>
            )}
          </select>
          <input
            type="number"
            min={6}
            max={64}
            value={Math.round(selectedWordEdit?.fontSizePdf ?? selectedWordRun.fontSizePdf)}
            onChange={(e) => void upsertRunEdit(selectedWordRun, { fontSizePdf: Number(e.target.value) || 11 }, 'fontSizePdf')}
            title="Font size (pt)"
            className="w-14 px-2 py-1 bg-white border border-indigo-300 rounded"
          />
          <button
            onClick={() =>
              void upsertRunEdit(selectedWordRun, { bold: !(selectedWordEdit?.bold ?? selectedWordRun.bold) }, 'bold')
            }
            className={`px-2 py-1 rounded border font-bold cursor-pointer ${
              (selectedWordEdit?.bold ?? selectedWordRun.bold) ? 'bg-slate-900 text-white' : 'bg-white border-indigo-300'
            }`}
          >
            B
          </button>
          <button
            onClick={() =>
              void upsertRunEdit(selectedWordRun, { italic: !(selectedWordEdit?.italic ?? selectedWordRun.italic) }, 'italic')
            }
            className={`px-2 py-1 rounded border italic font-serif cursor-pointer ${
              (selectedWordEdit?.italic ?? selectedWordRun.italic) ? 'bg-slate-900 text-white' : 'bg-white border-indigo-300'
            }`}
          >
            I
          </button>
          <label className="inline-flex items-center gap-1 font-semibold text-indigo-900">
            Ink:
            <input
              type="color"
              value={selectedWordEdit?.color ?? selectedWordRun.color}
              onChange={(e) => void upsertRunEdit(selectedWordRun, { color: e.target.value }, 'color')}
            />
          </label>
          <span
            title="Edited and dragged text has a transparent background and takes the PDF page color underneath directly"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 border border-emerald-300 font-bold text-emerald-900"
          >
            Transparent Bg ✓
          </span>
          <button
            type="button"
            onClick={() => {
              setEditMoveMode((prev) => !prev);
              setEditingRunId(null);
            }}
            className={`px-2 py-1 rounded border font-bold inline-flex items-center gap-1 cursor-pointer ${
              editMoveMode ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white border-indigo-300 text-indigo-900'
            }`}
          >
            <Move className="w-3 h-3" />
            {editMoveMode ? 'Drag Mode: ON' : 'Drag / Move'}
          </button>
          {selectedWordEdit &&
            ((selectedWordEdit.targetPdfX !== undefined && Math.abs(selectedWordEdit.targetPdfX - selectedWordRun.xPdf) > 0.5) ||
              (selectedWordEdit.targetPdfY !== undefined && Math.abs(selectedWordEdit.targetPdfY - selectedWordRun.yPdf) > 0.5)) && (
              <button
                type="button"
                onClick={() =>
                  void upsertRunEdit(selectedWordRun, {
                    targetPdfX: selectedWordRun.xPdf,
                    targetPdfY: selectedWordRun.yPdf,
                    transparentBg: true,
                  })
                }
                className="px-2 py-1 rounded bg-white border border-indigo-300 font-semibold cursor-pointer"
              >
                Reset Pos
              </button>
            )}
          <button
            onClick={() => {
              void upsertRunEdit(selectedWordRun, { deleted: true, newText: '' });
              setSelectedRunId(null);
              setEditingRunId(null);
            }}
            className="px-2 py-1 rounded bg-red-600 text-white font-bold cursor-pointer"
          >
            Delete Word
          </button>
          <button
            onClick={() => {
              setSelectedRunId(null);
              setEditingRunId(null);
            }}
            className="px-2 py-1 rounded bg-white border border-indigo-300 font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      )}

      {ocrLastSummary && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-1.5 flex items-center justify-between text-xs text-emerald-900">
          <span>{ocrLastSummary} ({Object.values(ocrWordsByPage).reduce((a, b) => a + b.length, 0)} total OCR words loaded)</span>
          <button onClick={() => setOcrLastSummary(null)} className="p-0.5 text-emerald-700 hover:bg-emerald-100 rounded cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* BANNERS */}
      {(quotaBanner || offlineBlocked) && (
        <div className="bg-amber-50 border-b border-amber-300 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <span>
            {OFFLINE_LOCK_MESSAGE}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setQuotaBanner(false);
                refreshOfflineGuard();
              }}
              className="px-3 py-1 rounded bg-slate-900 text-white font-bold cursor-pointer"
            >
              Retry Connection
            </button>
            <Link href="/admin" className="px-3 py-1 rounded bg-red-600 text-white font-bold">
              Admin App Login
            </Link>
          </div>
        </div>
      )}

      {sigAudit && (
        <div className="bg-purple-50 border-b border-purple-200 px-4 py-2 flex items-start justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div className="font-extrabold text-purple-900 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-purple-700" />
              Signature Audit: {sigAudit.summary}
            </div>
            {sigAudit.signatures.map((s) => (
              <div key={s.index} className="text-purple-800">
                #{s.index} Signer: <strong>{s.signerName}</strong> • Filter: {s.subFilter} • Covers Whole File:{' '}
                {s.coversWholeFile ? 'Yes' : 'No (Modified After Sign)'} • /ByteRange [{s.byteRange?.join(', ')}]
              </div>
            ))}
          </div>
          <button onClick={() => setSigAudit(null)} className="p-1 text-purple-700 hover:bg-purple-100 rounded cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {ocrProgress && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-1.5 text-xs font-bold text-emerald-800">
          {ocrProgress}
        </div>
      )}

      {ocrError && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2 flex items-center justify-between text-xs font-bold text-red-800">
          <span>{ocrError}</span>
          <button onClick={() => setOcrError(null)} className="p-0.5 hover:bg-red-100 rounded cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* MAIN BODY: LEFT THUMBNAILS + CENTER CANVAS + RIGHT AI PANEL */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Page Thumbnails Sidebar */}
        <aside className="hidden md:flex w-44 bg-white border-r border-slate-200 flex-col p-2.5 gap-2.5 overflow-y-auto shrink-0">
          <div className="text-[11px] font-bold uppercase text-slate-400 px-1">
            Pages ({pages.length})
          </div>
          {pages.map((p) => (
            <button
              key={p.pageNumber}
              onClick={() => {
                setActivePage(p.pageNumber);
                document.getElementById(`pdf-page-${p.pageNumber}`)?.scrollIntoView({ behavior: 'smooth' });
              }}
              className={`rounded-xl border p-1.5 text-center transition-all cursor-pointer ${
                activePage === p.pageNumber ? 'border-blue-600 ring-2 ring-blue-200 bg-blue-50/40' : 'border-slate-200 hover:border-slate-400'
              }`}
            >
              <img src={p.dataUrl} alt={`Page ${p.pageNumber}`} className="w-full h-auto rounded border border-slate-100" />
              <div className="text-[11px] font-bold mt-1 text-slate-700">
                Page {p.pageNumber}
                {rotations[p.pageNumber] ? ` (${rotations[p.pageNumber]}°)` : ''}
              </div>
            </button>
          ))}
        </aside>

        {/* Scrollable PDF Viewport */}
        <div
          className="flex-1 overflow-y-auto p-6 flex flex-col items-center gap-6 bg-slate-200/70"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f && f.name.toLowerCase().endsWith('.pdf')) void handleFileOpen(f);
          }}
        >
          {loadingPdf && pages.length === 0 && (
            <div className="py-24 text-sm font-bold text-slate-500">Rendering PDF document...</div>
          )}

          {pages.map((pageObj) => (
            <div
              key={pageObj.pageNumber}
              id={`pdf-page-${pageObj.pageNumber}`}
              onMouseUp={() => {
                const sel = typeof window !== 'undefined' ? window.getSelection()?.toString().trim() || '' : '';
                if (sel.length > 1) {
                  setSelectedPdfText(sel);
                  setActivePage(pageObj.pageNumber);
                }
              }}
              onClick={(e) => {
                setActivePage(pageObj.pageNumber);
                void handlePageCanvasClick(e, pageObj);
              }}
              style={{ width: pageObj.renderWidth, height: pageObj.renderHeight }}
              className={`relative bg-white shadow-xl rounded-sm overflow-hidden shrink-0 ${
                activeTool === 'add-text' ||
                activeTool === 'add-shape' ||
                activeTool === 'add-link' ||
                activeTool === 'create-forms' ||
                activeTool === 'highlight' ||
                activeTool === 'redact' ||
                activeTool === 'mask-image'
                  ? 'cursor-crosshair'
                  : 'cursor-default'
              }`}
            >
              <img
                src={pageObj.dataUrl}
                alt={`Page ${pageObj.pageNumber}`}
                className="w-full h-full select-none pointer-events-none"
                style={{ transform: rotations[pageObj.pageNumber] ? `rotate(${rotations[pageObj.pageNumber]}deg)` : undefined }}
              />

              {/* Masks */}
              {imageMasks
                .filter((m) => m.pageNumber === pageObj.pageNumber)
                .map((m) => (
                  <div
                    key={m.id}
                    style={{
                      left: `${m.xRatio * 100}%`,
                      top: `${m.yRatio * 100}%`,
                      width: `${m.widthRatio * 100}%`,
                      height: `${m.heightRatio * 100}%`,
                    }}
                    className="absolute bg-white border border-dashed border-slate-300 z-10"
                  />
                ))}

              {/* Highlights */}
              {highlights
                .filter((h) => h.pageNumber === pageObj.pageNumber)
                .map((h) => (
                  <div
                    key={h.id}
                    data-ai-highlight={h.aiGenerated ? 'true' : undefined}
                    title={h.aiGenerated ? `${h.aiLabel || 'AI Highlight'}: Click to view explanation` : undefined}
                    onClick={(ev) => {
                      if (!h.aiGenerated) return;
                      ev.stopPropagation();
                      setClickedAiHighlight({
                        id: h.id,
                        pageNumber: h.pageNumber,
                        aiLabel: h.aiLabel,
                        aiReason: h.aiReason,
                        sourceText: h.sourceText,
                        color: h.color,
                      });
                      setAiOpen(true);
                    }}
                    style={{
                      left: `${h.xRatio * 100}%`,
                      top: `${h.yRatio * 100}%`,
                      width: `${h.widthRatio * 100}%`,
                      height: `${h.heightRatio * 100}%`,
                      backgroundColor: h.color || '#fde047',
                      opacity: 0.42,
                    }}
                    className={`absolute z-10 ${
                      h.aiGenerated && activeTool === 'reader'
                        ? 'pointer-events-auto cursor-pointer hover:outline hover:outline-2 hover:outline-amber-600'
                        : 'pointer-events-none'
                    }`}
                  />
                ))}

              {/* Shapes (Vector Rect, Circle, Line, Arrow) */}
              {shapes
                .filter((sh) => sh.pageNumber === pageObj.pageNumber)
                .map((sh) => (
                  <svg
                    key={sh.id}
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    style={{
                      left: `${sh.xRatio * 100}%`,
                      top: `${sh.yRatio * 100}%`,
                      width: `${sh.widthRatio * 100}%`,
                      height: `${sh.heightRatio * 100}%`,
                    }}
                    className="absolute z-15 pointer-events-none"
                  >
                    {sh.kind === 'circle' ? (
                      <ellipse cx="50" cy="50" rx="48" ry="48" fill={sh.fillColor || 'none'} fillOpacity={sh.fillOpacity ?? 0.14} stroke={sh.strokeColor || '#2563eb'} strokeWidth="4" />
                    ) : sh.kind === 'line' ? (
                      <line x1="2" y1="50" x2="98" y2="50" stroke={sh.strokeColor || '#2563eb'} strokeWidth="5" />
                    ) : sh.kind === 'arrow' ? (
                      <>
                        <line x1="2" y1="50" x2="92" y2="50" stroke={sh.strokeColor || '#2563eb'} strokeWidth="5" />
                        <polyline points="75,20 96,50 75,80" fill="none" stroke={sh.strokeColor || '#2563eb'} strokeWidth="5" />
                      </>
                    ) : (
                      <rect x="2" y="2" width="96" height="96" fill={sh.fillColor || 'none'} fillOpacity={sh.fillOpacity ?? 0.14} stroke={sh.strokeColor || '#2563eb'} strokeWidth="4" />
                    )}
                  </svg>
                ))}

              {/* Clickable Link Overlays */}
              {links
                .filter((lnk) => lnk.pageNumber === pageObj.pageNumber)
                .map((lnk) => (
                  <a
                    key={lnk.id}
                    href={lnk.url}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(ev) => ev.stopPropagation()}
                    style={{
                      left: `${lnk.xRatio * 100}%`,
                      top: `${lnk.yRatio * 100}%`,
                      width: `${lnk.widthRatio * 100}%`,
                      height: `${lnk.heightRatio * 100}%`,
                    }}
                    className="absolute z-20 border border-dashed border-blue-500 bg-blue-500/10 text-[10px] font-bold text-blue-700 px-1 flex items-center truncate rounded"
                  >
                    {lnk.url}
                  </a>
                ))}

              {/* Interactive Fillable AcroForm Previews */}
              {formFields
                .filter((ff) => ff.pageNumber === pageObj.pageNumber)
                .map((ff) => (
                  <div
                    key={ff.id}
                    onClick={(ev) => ev.stopPropagation()}
                    style={{
                      left: `${ff.xRatio * 100}%`,
                      top: `${ff.yRatio * 100}%`,
                      width: `${ff.widthRatio * 100}%`,
                      height: `${ff.heightRatio * 100}%`,
                    }}
                    className="absolute z-25 bg-indigo-50/90 border border-indigo-500 rounded flex items-center px-1"
                  >
                    {ff.type === 'checkbox' ? (
                      <input
                        type="checkbox"
                        checked={Boolean(ff.checked)}
                        onChange={(ev) => {
                          const ck = ev.target.checked;
                          setFormFields((prev) => prev.map((x) => (x.id === ff.id ? { ...x, checked: ck } : x)));
                        }}
                      />
                    ) : ff.type === 'dropdown' ? (
                      <select
                        value={ff.value || 'Option A'}
                        onChange={(ev) => {
                          const val = ev.target.value;
                          setFormFields((prev) => prev.map((x) => (x.id === ff.id ? { ...x, value: val } : x)));
                        }}
                        className="w-full h-full bg-transparent text-[11px] font-semibold outline-none"
                      >
                        {(ff.options || ['Option A', 'Option B', 'Option C']).map((op) => (
                          <option key={op} value={op}>{op}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        value={ff.value || ''}
                        placeholder={ff.name}
                        onChange={(ev) => {
                          const val = ev.target.value;
                          setFormFields((prev) => prev.map((x) => (x.id === ff.id ? { ...x, value: val } : x)));
                        }}
                        className="w-full h-full bg-transparent text-[11px] font-semibold outline-none"
                      />
                    )}
                  </div>
                ))}

              {/* Redactions */}
              {redactions
                .filter((r) => r.pageNumber === pageObj.pageNumber)
                .map((r) => (
                  <div
                    key={r.id}
                    style={{
                      left: `${r.xRatio * 100}%`,
                      top: `${r.yRatio * 100}%`,
                      width: `${r.widthRatio * 100}%`,
                      height: `${r.heightRatio * 100}%`,
                    }}
                    className="absolute bg-black z-20"
                  />
                ))}

              {/* Interactive Word-by-Word In-Place Existing & OCR Text Layer */}
              {pageObj.runs.map((run) => {
                const edit = editedTexts.find((e) => e.id === run.id);
                const isSelected = selectedRunId === run.id;
                const isEditing = editingRunId === run.id;
                const isHit = searchHits.has(run.id);
                const isSyncedInPdf = Boolean(edit && syncedEditSigs[edit.id] === getEditSig(edit));
                if (!edit && !isEditing && !isSelected && activeTool !== 'edit-text' && !isHit && !(aiOpen && activeTool === 'reader')) return null;

                const effFontFamily = edit?.fontFamily ?? run.fontFamily;
                const effFontSize = edit?.fontSizePdf ?? run.fontSizePdf;
                const effBold = edit?.bold ?? run.bold;
                const effItalic = edit?.italic ?? run.italic;
                const effColor = edit?.color ?? run.color;
                const effBg = edit?.bgColor ?? run.bgColor ?? '#ffffff';
                const isDraggingThis = dragPreview?.runId === run.id;
                const effPdfX = isDraggingThis ? dragPreview.xPdf : (edit?.targetPdfX ?? run.xPdf);
                const effPdfY = isDraggingThis ? dragPreview.yPdf : (edit?.targetPdfY ?? run.yPdf);
                const hasMoved = Math.abs(effPdfX - run.xPdf) > 0.5 || Math.abs(effPdfY - run.yPdf) > 0.5;
                const effTransparentBg = edit ? edit.transparentBg !== false || hasMoved || isDraggingThis : true;
                const effXRatio = effPdfX / Math.max(1, pageObj.pdfWidth);
                const effTextTopRatio = Math.max(0, run.textTopRatio - (effPdfY - run.yPdf) / Math.max(1, pageObj.pdfHeight));

                if (edit?.deleted && !isEditing) {
                  if (isSyncedInPdf) return null;
                  return run.maskPatchDataUrl ? (
                    <img
                      key={run.id}
                      src={run.maskPatchDataUrl}
                      alt=""
                      onClick={(e) => {
                        if (activeTool === 'edit-text') {
                          e.stopPropagation();
                          setSelectedRunId(run.id);
                        }
                      }}
                      style={{
                        left: `${run.maskXRatio * 100}%`,
                        top: `${run.maskYRatio * 100}%`,
                        width: `${Math.max(run.maskWRatio * 100, 1.2)}%`,
                        height: `${run.maskHRatio * 100}%`,
                      }}
                      className="absolute z-15 object-fill"
                    />
                  ) : (
                    <div
                      key={run.id}
                      onClick={(e) => {
                        if (activeTool === 'edit-text') {
                          e.stopPropagation();
                          setSelectedRunId(run.id);
                        }
                      }}
                      style={{
                        left: `${run.maskXRatio * 100}%`,
                        top: `${run.maskYRatio * 100}%`,
                        width: `${Math.max(run.maskWRatio * 100, 1.2)}%`,
                        height: `${run.maskHRatio * 100}%`,
                        backgroundColor: effBg,
                      }}
                      className="absolute z-15"
                    />
                  );
                }

                // When already synced & painted directly into the updated PDF bitmap, keep clickable box transparent!
                const showDomWord = Boolean((edit && !isSyncedInPdf) || isDraggingThis);
                const showOrigMask = Boolean(isEditing || (edit && !isSyncedInPdf) || isDraggingThis);

                return (
                  <Fragment key={run.id}>
                    {showOrigMask &&
                      (run.maskPatchDataUrl ? (
                        <img
                          src={run.maskPatchDataUrl}
                          alt=""
                          style={{
                            left: `${run.maskXRatio * 100}%`,
                            top: `${run.maskYRatio * 100}%`,
                            width: `${run.maskWRatio * 100}%`,
                            height: `${run.maskHRatio * 100}%`,
                          }}
                          className="absolute z-15 pointer-events-none object-fill"
                        />
                      ) : (
                        <div
                          style={{
                            left: `${run.maskXRatio * 100}%`,
                            top: `${run.maskYRatio * 100}%`,
                            width: `${run.maskWRatio * 100}%`,
                            height: `${run.maskHRatio * 100}%`,
                            backgroundColor: effBg,
                          }}
                          className="absolute z-15 pointer-events-none"
                        />
                      ))}
                    <div
                      data-word={edit && !edit.deleted ? edit.newText : run.text}
                      data-word-color={effColor}
                      data-moved={hasMoved ? 'true' : 'false'}
                      data-transparent-bg={effTransparentBg ? 'true' : 'false'}
                      onMouseDown={(e) => {
                        if (activeTool === 'edit-text' && editMoveMode && !isEditing) {
                          startDraggingRun(e, run, pageObj);
                        }
                      }}
                      onClick={(e) => {
                        if (activeTool === 'edit-text') {
                          e.stopPropagation();
                          setSelectedRunId(run.id);
                          setSelectedImageId(null);
                          setSelectedFloatId(null);
                          if (!editMoveMode) {
                            setEditingRunId(run.id);
                            setEditingDraft(edit ? edit.newText : run.text);
                          }
                        } else if (aiOpen && activeTool === 'reader') {
                          const domSel = typeof window !== 'undefined' ? window.getSelection()?.toString().trim() || '' : '';
                          if (!domSel) {
                            const lineWords = pageObj.runs
                              .filter((r) => Math.abs(r.yRatio - run.yRatio) < 0.015)
                              .sort((a, b) => a.xPdf - b.xPdf)
                              .map((r) => r.text)
                              .join(' ');
                            if (lineWords) setSelectedPdfText(lineWords);
                          }
                        }
                      }}
                      style={{
                        left: `${effXRatio * 100}%`,
                        top: `${effTextTopRatio * 100}%`,
                        minWidth: `${run.wRatio * 100}%`,
                        minHeight: `${run.hRatio * 100}%`,
                        fontSize: `${effFontSize * zoom}px`,
                        fontFamily: effFontFamily,
                        fontWeight: effBold ? 700 : 400,
                        fontStyle: effItalic ? 'italic' : 'normal',
                        color: showDomWord || isEditing ? effColor : 'transparent',
                        backgroundColor: isHit ? 'rgba(250, 204, 21, 0.35)' : 'transparent',
                      }}
                      className={`absolute z-16 leading-none whitespace-nowrap ${
                        aiOpen && activeTool === 'reader' ? 'select-text cursor-text ' : ''
                      }${
                        activeTool === 'edit-text'
                          ? editMoveMode
                            ? 'ring-1 ring-indigo-500/70 cursor-move'
                            : isSelected
                              ? 'ring-1 ring-blue-600 cursor-text'
                              : run.source === 'ocr'
                                ? 'hover:outline hover:outline-emerald-500 cursor-text'
                                : 'hover:outline hover:outline-blue-500 cursor-text'
                          : ''
                      }`}
                    >
                      {activeTool === 'edit-text' && (isSelected || editMoveMode) && !isEditing && (
                        <button
                          type="button"
                          onMouseDown={(e) => startDraggingRun(e, run, pageObj)}
                          onClick={(e) => e.stopPropagation()}
                          title="Drag word to desired location (transparent background)"
                          className="absolute -left-4 -top-2 w-4 h-4 rounded-full bg-indigo-600 text-white text-[9px] flex items-center justify-center shadow cursor-move z-20"
                        >
                          ✥
                        </button>
                      )}
                      {isEditing ? (
                        <input
                          autoFocus
                          value={editingDraft}
                          onChange={(e) => setEditingDraft(e.target.value)}
                          onBlur={() => void commitInlineEdit(run)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitInlineEdit(run);
                            if (e.key === 'Escape') setEditingRunId(null);
                          }}
                          size={Math.max(2, editingDraft.length || 1)}
                          className="border border-blue-600 rounded-xs px-0 m-0 outline-none text-inherit"
                          style={{
                            fontSize: 'inherit',
                            fontFamily: 'inherit',
                            fontWeight: 'inherit',
                            fontStyle: 'inherit',
                            color: effColor,
                            lineHeight: 1,
                            backgroundColor: 'transparent',
                            width: `${Math.max(run.widthPdf * zoom + 2, editingDraft.length * effFontSize * zoom * 0.52 + 4)}px`,
                          }}
                        />
                      ) : showDomWord ? (
                        <span style={{ backgroundColor: 'transparent' }}>{edit ? edit.newText : run.text}</span>
                      ) : null}
                    </div>
                  </Fragment>
                );
              })}

              {/* Overlay Images (Add/Remove, Drag, 8-Point Resize, Crop, Opacity, Brightness, Front/Behind/Inline) */}
              {images
                .filter((img) => img.pageNumber === pageObj.pageNumber)
                .map((img) => {
                  const isImgSel = selectedImageId === img.id;
                  const wrap = img.wrapMode || 'in-front';
                  const handleDefs: Array<{ dir: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'; cls: string }> = [
                    { dir: 'nw', cls: '-top-1.5 -left-1.5 cursor-nw-resize' },
                    { dir: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-n-resize' },
                    { dir: 'ne', cls: '-top-1.5 -right-1.5 cursor-ne-resize' },
                    { dir: 'e', cls: 'top-1/2 -translate-y-1/2 -right-1.5 cursor-e-resize' },
                    { dir: 'se', cls: '-bottom-1.5 -right-1.5 cursor-se-resize' },
                    { dir: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-s-resize' },
                    { dir: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-sw-resize' },
                    { dir: 'w', cls: 'top-1/2 -translate-y-1/2 -left-1.5 cursor-w-resize' },
                  ];
                  return (
                    <div
                      key={img.id}
                      data-web-image-box={img.id}
                      data-wrap-mode={wrap}
                      onMouseDown={(e) => startDraggingImage(e, img, pageObj)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedImageId(img.id);
                        setSelectedFloatId(null);
                      }}
                      style={{
                        left: `${img.xRatio * 100}%`,
                        top: `${img.yRatio * 100}%`,
                        width: `${img.widthRatio * 100}%`,
                        height: `${img.heightRatio * 100}%`,
                        zIndex: wrap === 'behind-text' ? 5 : wrap === 'in-line' ? 18 : img.zIndex || 35,
                        mixBlendMode: wrap === 'behind-text' ? 'multiply' : 'normal',
                      }}
                      className={`absolute cursor-move select-none ${
                        isImgSel
                          ? 'ring-2 ring-blue-600'
                          : wrap === 'in-line'
                            ? 'outline outline-1 outline-dashed outline-indigo-400/70'
                            : ''
                      }`}
                    >
                      <img
                        src={img.dataUrl}
                        alt="Placed graphic"
                        className="w-full h-full object-fill pointer-events-none"
                        style={{
                          opacity: img.opacity ?? 1,
                          filter: `brightness(${img.brightness ?? 100}%)`,
                          transform: `rotate(${img.rotation || 0}deg) scaleX(${img.flipX ? -1 : 1}) scaleY(${img.flipY ? -1 : 1})`,
                        }}
                      />
                      {isImgSel && (
                        <>
                          {handleDefs.map((h) => (
                            <div
                              key={h.dir}
                              data-resize-dir={h.dir}
                              onMouseDown={(e) => startResizingImage(e, img, h.dir, pageObj)}
                              className={`absolute w-3 h-3 bg-blue-600 border-2 border-white rounded-full z-50 ${h.cls}`}
                            />
                          ))}
                          <button
                            type="button"
                            title="Remove Image"
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              pushUndo();
                              setImages((prev) => prev.filter((x) => x.id !== img.id));
                              setSelectedImageId(null);
                              setStatusMsg('Removed image');
                            }}
                            className="absolute -top-3 -right-3 w-5 h-5 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center shadow z-50 cursor-pointer"
                          >
                            ×
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}

              {/* Floating Added Texts */}
              {floatingTexts
                .filter((ft) => ft.pageNumber === pageObj.pageNumber)
                .map((ft) => (
                  <div
                    key={ft.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedFloatId(ft.id);
                      setSelectedImageId(null);
                    }}
                    style={{
                      left: `${ft.xRatio * 100}%`,
                      top: `${ft.yRatio * 100}%`,
                      fontSize: `${ft.fontSize * zoom}px`,
                      fontFamily: ft.fontFamily,
                      color: ft.color,
                      fontWeight: ft.bold ? 700 : 400,
                      fontStyle: ft.italic ? 'italic' : 'normal',
                    }}
                    className={`absolute z-25 px-1 rounded cursor-pointer select-none bg-transparent ${
                      selectedFloatId === ft.id ? 'ring-2 ring-emerald-600' : 'hover:outline hover:outline-blue-400'
                    }`}
                  >
                    {ft.text}
                  </div>
                ))}

              {/* Signatures */}
              {signatures
                .filter((sig) => sig.pageNumber === pageObj.pageNumber)
                .map((sig) => (
                  <div
                    key={sig.id}
                    style={{
                      left: `${sig.xRatio * 100}%`,
                      top: `${sig.yRatio * 100}%`,
                      width: `${sig.widthRatio * 100}%`,
                      height: `${sig.heightRatio * 100}%`,
                    }}
                    className="absolute z-25 border border-indigo-300 bg-white/80 rounded p-1"
                  >
                    <img src={sig.dataUrl} alt="Signature" className="w-full h-full object-contain" />
                  </div>
                ))}

              {/* Visual Watermark Preview */}
              {watermarks.map((wm, idx) => (
                <div
                  key={idx}
                  className="absolute inset-0 flex items-center justify-center pointer-events-none z-30"
                >
                  <span
                    style={{ opacity: wm.opacity ?? 0.22, color: wm.color || '#dc2626', fontSize: `${(wm.fontSize || 42) * zoom}px` }}
                    className="font-black -rotate-35 select-none"
                  >
                    {wm.text}
                  </span>
                </div>
              ))}
              {imageWatermarks.map((iw, idx) => (
                <div
                  key={`iw_${idx}`}
                  className="absolute inset-0 flex items-center justify-center pointer-events-none z-30"
                >
                  <img
                    src={iw.dataUrl}
                    alt="Image Watermark"
                    style={{ opacity: iw.opacity ?? 0.24, width: `${(iw.widthRatio || 0.36) * 100}%` }}
                    className="object-contain select-none"
                  />
                </div>
              ))}
            </div>
          ))}
        </div>

        {/* AI ASSISTANT SIDE PANEL (100% OFFLINE) */}
        <AiAssistantPanel
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          documentText={fullExtractedText}
          pagesData={pages}
          docTitle={docName}
          activePage={activePage}
          selectedPdfText={selectedPdfText}
          clickedHighlight={clickedAiHighlight}
          aiHighlightCount={highlights.filter((h) => h.aiGenerated).length}
          onApplyAiHighlights={(items) => {
            pushUndo();
            setHighlights((prev) => [...prev.filter((h) => !h.aiGenerated), ...items]);
            setStatusMsg(`Added ${items.length} AI highlight(s) directly onto PDF coordinates.`);
          }}
          onRemoveAiHighlights={() => {
            pushUndo();
            setHighlights((prev) => prev.filter((h) => !h.aiGenerated));
            setClickedAiHighlight(null);
            setStatusMsg('Removed all AI-generated highlights.');
          }}
          onNavigateToPage={(pageNum) => {
            setActivePage(pageNum);
            document.getElementById(`pdf-page-${pageNum}`)?.scrollIntoView({ behavior: 'smooth' });
          }}
        />
      </div>

      {/* MODALS */}
      <SuiteToolDialog
        openTool={suiteModalTool}
        onClose={() => setSuiteModalTool(null)}
        pdfBytes={pdfBytes}
        docName={docName}
        activePage={activePage}
        pages={pages}
        bookmarks={bookmarks}
        setBookmarks={setBookmarks}
        existingFormFields={existingFormFields}
        formValues={formValues}
        setFormValues={setFormValues}
        shapesCount={shapes.length}
        linksCount={links.length}
        createdFormsCount={formFields.length}
        highlightsCount={highlights.length}
        redactionsCount={redactions.length}
        onApplyNewPdf={async (bytes, newName, statusText) => {
          await loadNewPdfBuffer(bytes, newName || docName);
          if (statusText) setStatusMsg(statusText);
        }}
        onConsumeQuota={handleQuotaCheck}
        onTriggerDownload={triggerDownload}
        onRenameOnly={(newName) => {
          setDocName(newName);
          setStatusMsg(`Renamed active document to ${newName}`);
        }}
        onSetWatermark={(textSpec, imageSpec) => {
          pushUndo();
          if (textSpec) setWatermarks([textSpec]);
          if (imageSpec) setImageWatermarks([imageSpec]);
          setStatusMsg('Updated watermark');
        }}
        onClearAllAnnotations={async (stripNative) => {
          pushUndo();
          setHighlights([]);
          setRedactions([]);
          setShapes([]);
          setLinks([]);
          setFormFields([]);
          if (stripNative && pdfBytes) {
            const clean = await applyExtendedPdfOperations(pdfBytes, { removeAllAnnotations: true });
            await loadNewPdfBuffer(clean, docName);
            setRemoveAnnotsOnSave(false);
          }
        }}
        onSwitchCanvasTool={(toolId) => setActiveTool(toolId)}
        onSetStatus={setStatusMsg}
      />
      {/* INTERACTIVE CROP IMAGE MODAL */}
      {cropModalImgId && (() => {
        const targetImg = images.find((im) => im.id === cropModalImgId);
        if (!targetImg) return null;
        const previewSrc = targetImg.rawDataUrl || targetImg.dataUrl;
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <span className="font-extrabold text-sm text-slate-900 inline-flex items-center gap-2">
                  <Crop className="w-4 h-4 text-emerald-600" /> Crop Image Margins
                </span>
                <button onClick={() => setCropModalImgId(null)} className="p-1 hover:bg-slate-200 rounded cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div className="relative mx-auto w-full max-h-64 bg-slate-100 rounded-xl border overflow-hidden flex items-center justify-center">
                  <div className="relative inline-block max-h-60">
                    <img src={previewSrc} alt="Crop preview" className="max-h-60 max-w-full block select-none" />
                    {/* Shaded cut regions */}
                    <div
                      style={{
                        top: `${cropDraft.top * 100}%`,
                        left: `${cropDraft.left * 100}%`,
                        right: `${cropDraft.right * 100}%`,
                        bottom: `${cropDraft.bottom * 100}%`,
                        boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.56)',
                      }}
                      className="absolute border-2 border-dashed border-emerald-400 pointer-events-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs font-semibold text-slate-700">
                  <label>
                    Top ({Math.round(cropDraft.top * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={Math.round(cropDraft.top * 100)}
                      onChange={(e) => setCropDraft((d) => ({ ...d, top: Number(e.target.value) / 100 }))}
                      className="w-full"
                    />
                  </label>
                  <label>
                    Bottom ({Math.round(cropDraft.bottom * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={Math.round(cropDraft.bottom * 100)}
                      onChange={(e) => setCropDraft((d) => ({ ...d, bottom: Number(e.target.value) / 100 }))}
                      className="w-full"
                    />
                  </label>
                  <label>
                    Left ({Math.round(cropDraft.left * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={Math.round(cropDraft.left * 100)}
                      onChange={(e) => setCropDraft((d) => ({ ...d, left: Number(e.target.value) / 100 }))}
                      className="w-full"
                    />
                  </label>
                  <label>
                    Right ({Math.round(cropDraft.right * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={Math.round(cropDraft.right * 100)}
                      onChange={(e) => setCropDraft((d) => ({ ...d, right: Number(e.target.value) / 100 }))}
                      className="w-full"
                    />
                  </label>
                </div>
              </div>
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setCropDraft({ top: 0, right: 0, bottom: 0, left: 0 })}
                  className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  Reset Crop
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCropModalImgId(null)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const baked = await bakeImageCropDataUrl(previewSrc, cropDraft);
                      const curPageObj = pages.find((p) => p.pageNumber === targetImg.pageNumber);
                      const pageAspect = curPageObj ? curPageObj.pdfWidth / Math.max(1, curPageObj.pdfHeight) : 0.75;
                      pushUndo();
                      setImages((prev) =>
                        prev.map((im) =>
                          im.id === targetImg.id
                            ? {
                                ...im,
                                rawDataUrl: previewSrc,
                                dataUrl: baked.dataUrl,
                                crop: { ...cropDraft },
                                heightRatio: Math.max(
                                  0.03,
                                  Math.min(0.85, (im.widthRatio * baked.naturalHeight * pageAspect) / Math.max(1, baked.naturalWidth)),
                                ),
                              }
                            : im,
                        ),
                      );
                      setCropModalImgId(null);
                      setStatusMsg('Applied image crop cleanly');
                    }}
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Apply Crop
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <SignatureModal
        open={signModalOpen}
        onClose={() => setSignModalOpen(false)}
        onApplySignature={async (dataUrl, signerName) => {
          if (!(await handleQuotaCheck('sign'))) return;
          pushUndo();
          setSignatures((prev) => [
            ...prev,
            {
              id: `sig_${Date.now()}`,
              pageNumber: activePage,
              xRatio: 0.58,
              yRatio: 0.78,
              widthRatio: 0.28,
              heightRatio: 0.1,
              dataUrl,
              signerName,
              timestamp: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
            },
          ]);
          setStatusMsg(`Signed Page ${activePage} as ${signerName}`);
        }}
      />

      {offlineBlocked && (
        <div
          data-testid="offline-lock-overlay"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full p-6 text-center space-y-4">
            <img src="/pdfsphere-logo.png" alt="PDFsphere" className="h-8 w-auto mx-auto object-contain" />
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <WifiOff className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-black text-slate-900">{OFFLINE_LOCK_TITLE}</h2>
            <p className="text-xs text-slate-600 leading-relaxed">{OFFLINE_LOCK_MESSAGE}</p>
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="button"
                onClick={() => refreshOfflineGuard()}
                className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                Retry Online Connection
              </button>
              <Link
                href="/admin"
                className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center justify-center"
              >
                Admin App Login
              </Link>
            </div>
          </div>
        </div>
      )}

      {ocrModalText !== null && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="font-extrabold text-sm text-slate-900">OCR Extracted Text Result</span>
              <button onClick={() => setOcrModalText(null)} className="p-1 hover:bg-slate-100 rounded cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5">
              <textarea
                readOnly
                value={ocrModalText}
                rows={10}
                className="w-full p-3 border border-slate-300 rounded-xl font-mono text-xs bg-slate-50"
              />
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap justify-between gap-2">
              {pages.length > 1 && (
                <button
                  onClick={() => {
                    setOcrModalText(null);
                    void handleRunOcr(pages.map((p) => p.pageNumber));
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
                >
                  <ScanText className="w-3.5 h-3.5" /> Scan All {pages.length} Pages
                </button>
              )}
              <div className="flex gap-2 ml-auto">
                <button
                  onClick={() => triggerDownload(ocrModalText, `${docName.replace(/\.pdf$/i, '')}_ocr.txt`, 'text/plain')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download .TXT
                </button>
                <button
                  onClick={() => setOcrModalText(null)}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer"
                >
                  Edit Words on PDF
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
