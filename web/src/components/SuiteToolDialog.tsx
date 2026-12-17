'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Copy,
  Crop,
  Download,
  Eraser,
  FileCode2,
  FileImage,
  FileText,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Presentation,
  RotateCw,
  Scissors,
  Sparkles,
  SplitSquareHorizontal,
  Stamp,
  Tag,
  Trash2,
  Unlock,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  PAGE_SIZE_PRESETS,
  alternateAndMixPdfs,
  applyBatesNumbering,
  applyExtendedPdfOperations,
  compressPdfWithPreset,
  convertDocxBytesToPdf,
  convertHtmlToPdf,
  convertPdfToPptxViaCanvas,
  createZipArchive,
  cropPdfPages,
  deskewPdfViaCanvas,
  exportPdfPagesAsImagesZip,
  protectPdfWithPassword,
  reorderAndModifyPdf,
  repairPdfBytes,
  resizePdfPages,
  splitPdfByBookmarks,
  splitPdfByRanges,
  splitPdfBySize,
  splitPdfByTextChange,
  splitPdfInHalf,
  suggestSmartFilename,
  type BookmarkItem,
  type ExistingFormFieldInfo,
  type ImageWatermarkItem,
} from '@/lib/pdf-suite-tools';

export interface SuitePagePreview {
  pageNumber: number;
  dataUrl: string;
  runs: Array<{ text: string }>;
}

interface SuiteToolDialogProps {
  openTool: string | null;
  onClose: () => void;
  pdfBytes: Uint8Array | null;
  docName: string;
  activePage: number;
  pages: SuitePagePreview[];
  bookmarks: BookmarkItem[];
  setBookmarks: React.Dispatch<React.SetStateAction<BookmarkItem[]>>;
  existingFormFields: ExistingFormFieldInfo[];
  formValues: Record<string, string | boolean>;
  setFormValues: React.Dispatch<React.SetStateAction<Record<string, string | boolean>>>;
  shapesCount: number;
  linksCount: number;
  createdFormsCount: number;
  highlightsCount: number;
  redactionsCount: number;
  onApplyNewPdf: (bytes: Uint8Array, newName?: string, statusText?: string) => Promise<void>;
  onConsumeQuota: (toolId: string) => Promise<boolean>;
  onTriggerDownload: (data: Uint8Array | string, filename: string, mimeType: string) => void;
  onRenameOnly: (newName: string) => void;
  onSetWatermark: (textSpec: { text: string; opacity: number; fontSize: number; color: string } | null, imageSpec?: ImageWatermarkItem | null) => void;
  onClearAllAnnotations: (stripNativePdfAnnots: boolean) => Promise<void>;
  onSwitchCanvasTool: (toolId: 'add-shape' | 'add-link' | 'create-forms' | 'edit-text' | 'redact' | 'highlight') => void;
  onSetStatus: (msg: string) => void;
}

export default function SuiteToolDialog({
  openTool,
  onClose,
  pdfBytes,
  docName,
  activePage,
  pages,
  bookmarks,
  setBookmarks,
  existingFormFields,
  formValues,
  setFormValues,
  shapesCount,
  linksCount,
  createdFormsCount,
  highlightsCount,
  redactionsCount,
  onApplyNewPdf,
  onConsumeQuota,
  onTriggerDownload,
  onRenameOnly,
  onSetWatermark,
  onClearAllAnnotations,
  onSwitchCanvasTool,
  onSetStatus,
}: SuiteToolDialogProps) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const runEpochRef = useRef(0);

  // Split states
  const [splitTab, setSplitTab] = useState<'pages' | 'size' | 'bookmarks' | 'half' | 'text'>('pages');
  const [splitSpec, setSplitSpec] = useState('1-2, 3');
  const [splitMaxMb, setSplitMaxMb] = useState('1');
  const [splitHalfDir, setSplitHalfDir] = useState<'vertical' | 'horizontal'>('vertical');
  const [splitTextMode, setSplitTextMode] = useState<'line-change' | 'keyword'>('line-change');
  const [splitKeyword, setSplitKeyword] = useState('INVOICE');

  // Alternate & Mix
  const [mixFiles, setMixFiles] = useState<Array<{ name: string; data: Uint8Array }>>([]);
  const [reverseSecondMix, setReverseSecondMix] = useState(false);

  // Organize Pages
  const [orgItems, setOrgItems] = useState<Array<{ key: string; origIndex: number; pageNumber: number; rot: number; dataUrl: string }>>([]);

  // Crop & Resize
  const [cropTop, setCropTop] = useState(24);
  const [cropRight, setCropRight] = useState(24);
  const [cropBottom, setCropBottom] = useState(24);
  const [cropLeft, setCropLeft] = useState(24);
  const [cropAllPages, setCropAllPages] = useState(true);
  const [resizePreset, setResizePreset] = useState<string>('A4');
  const [resizeMargin, setResizeMargin] = useState(18);

  // Compress & Deskew
  const [compressPreset, setCompressPreset] = useState<'low' | 'medium' | 'high'>('medium');
  const [deskewAllPages, setDeskewAllPages] = useState(true);
  const [manualDeskewDeg, setManualDeskewDeg] = useState<string>('');

  // Protect & Unlock
  const [protectPw, setProtectPw] = useState('');
  const [ownerPw, setOwnerPw] = useState('');
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowCopy, setAllowCopy] = useState(false);
  const [allowModify, setAllowModify] = useState(false);

  // Watermark
  const [wmMode, setWmMode] = useState<'text' | 'image'>('text');
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmColor, setWmColor] = useState('#dc2626');
  const [wmOpacity, setWmOpacity] = useState(0.24);
  const [wmFontSize, setWmFontSize] = useState(44);
  const [wmImgDataUrl, setWmImgDataUrl] = useState<string>('');

  // Bates
  const [batesPrefix, setBatesPrefix] = useState('DOC-');
  const [batesSuffix, setBatesSuffix] = useState('');
  const [batesStart, setBatesStart] = useState(1);
  const [batesDigits, setBatesDigits] = useState(6);
  const [batesPos, setBatesPos] = useState<'bottom-right' | 'bottom-left' | 'top-right'>('bottom-right');
  const [batesBatchFiles, setBatesBatchFiles] = useState<Array<{ name: string; data: Uint8Array }>>([]);

  // Bookmarks
  const [newBmTitle, setNewBmTitle] = useState('');
  const [newBmPage, setNewBmPage] = useState(activePage);

  // Rename
  const [renamePattern, setRenamePattern] = useState('{heading}_{date}');
  const [customFilename, setCustomFilename] = useState('');

  // HTML to PDF
  const [htmlSource, setHtmlSource] = useState(
    '<html><head><title>PDFsphere HTML Export</title></head><body><h1>Project Report</h1><p>Next-generation PDF platform.</p><ul><li>Clean typography export</li><li>Clean readable pagination</li></ul></body></html>'
  );

  // Images Export
  const [imgFormat, setImgFormat] = useState<'jpeg' | 'png'>('jpeg');

  useEffect(() => {
    runEpochRef.current += 1;
    setFeedback(null);
    setBusy(false);
    if (!openTool) return;
    if (openTool === 'split-size') setSplitTab('size');
    else if (openTool === 'split-bookmarks') setSplitTab('bookmarks');
    else if (openTool === 'split-half') setSplitTab('half');
    else if (openTool === 'split-text') setSplitTab('text');
    else if (openTool === 'split-pages' || openTool === 'split') setSplitTab('pages');
    setNewBmPage(activePage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTool]);

  useEffect(() => {
    if (!openTool) return;
    if (openTool === 'organize' || openTool === 'remove-pages' || openTool === 'rotate') {
      setOrgItems(
        pages.map((p, idx) => ({
          key: `org_${p.pageNumber}_${idx}`,
          origIndex: idx,
          pageNumber: p.pageNumber,
          rot: 0,
          dataUrl: p.dataUrl,
        }))
      );
    }
    if (openTool === 'rename') {
      const pageStrings = pages.map((p) => p.runs.map((r) => r.text).join(' '));
      setCustomFilename(suggestSmartFilename(pageStrings, renamePattern));
    }
  }, [openTool, pages, renamePattern]);

  if (!openTool) return null;

  const baseName = docName.replace(/\.pdf$/i, '');

  const runSafe = async (fn: () => Promise<void>) => {
    setBusy(true);
    setFeedback(null);
    try {
      await fn();
    } catch (err) {
      setFeedback(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-black text-slate-900 uppercase tracking-wide">{openTool.replace(/-/g, ' ')}</h3>
              <p className="text-[11px] text-slate-500">Runs 100% locally inside your browser — no external upload required</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs text-slate-700">
          {feedback && (
            <div className="px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {/* SPLIT STUDIO */}
          {(openTool === 'split-pages' ||
            openTool === 'split' ||
            openTool === 'split-size' ||
            openTool === 'split-bookmarks' ||
            openTool === 'split-half' ||
            openTool === 'split-text') && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'pages', label: 'Split By Pages' },
                  { id: 'size', label: 'Split By Size' },
                  { id: 'bookmarks', label: 'Split By Bookmarks' },
                  { id: 'half', label: 'Split In Half' },
                  { id: 'text', label: 'Split By Text' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSplitTab(t.id as typeof splitTab)}
                    className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                      splitTab === t.id ? 'bg-blue-600 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {splitTab === 'pages' && (
                <div className="space-y-2">
                  <label className="block font-bold">Page Ranges or Every N Pages (e.g. "1-2, 3-5" or "every:1"):</label>
                  <input
                    value={splitSpec}
                    onChange={(e) => setSplitSpec(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-xs"
                  />
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('split-pages'))) return;
                        const chunks = await splitPdfByRanges(pdfBytes, splitSpec, baseName);
                        if (chunks.length === 1) {
                          onTriggerDownload(chunks[0].data, chunks[0].name, 'application/pdf');
                        } else {
                          onTriggerDownload(createZipArchive(chunks), `${baseName}_split_pages.zip`, 'application/zip');
                        }
                        setFeedback(`Created ${chunks.length} split document(s) from ${pages.length} total page(s).`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5" /> Split & Download
                  </button>
                </div>
              )}

              {splitTab === 'size' && (
                <div className="space-y-2">
                  <label className="block font-bold">Maximum Chunk Size (MB, e.g. 0.5 or 2):</label>
                  <input
                    value={splitMaxMb}
                    onChange={(e) => setSplitMaxMb(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-xs"
                  />
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('split-size'))) return;
                        const maxBytes = Math.max(2048, Math.floor(Number(splitMaxMb || 1) * 1024 * 1024));
                        const chunks = await splitPdfBySize(pdfBytes, maxBytes, baseName);
                        if (chunks.length === 1) {
                          onTriggerDownload(chunks[0].data, chunks[0].name, 'application/pdf');
                        } else {
                          onTriggerDownload(createZipArchive(chunks), `${baseName}_split_size.zip`, 'application/zip');
                        }
                        setFeedback(`Split into ${chunks.length} PDF file(s) <= ${splitMaxMb} MB.`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-teal-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Minimize2 className="w-3.5 h-3.5" /> Split By Size
                  </button>
                </div>
              )}

              {splitTab === 'bookmarks' && (
                <div className="space-y-2">
                  <p className="text-slate-600">
                    Active bookmarks: <strong>{bookmarks.length}</strong>. (Use Create Bookmarks tool first if you want custom chapters, otherwise splits cleanly per chapter start page.)
                  </p>
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('split-bookmarks'))) return;
                        const fallbackBm =
                          bookmarks.length > 0
                            ? bookmarks
                            : pages.map((p) => ({ title: `Section_${p.pageNumber}`, pageNumber: p.pageNumber }));
                        const chunks = await splitPdfByBookmarks(pdfBytes, fallbackBm, baseName);
                        if (chunks.length === 1) {
                          onTriggerDownload(chunks[0].data, chunks[0].name, 'application/pdf');
                        } else {
                          onTriggerDownload(createZipArchive(chunks), `${baseName}_chapters.zip`, 'application/zip');
                        }
                        setFeedback(`Extracted ${chunks.length} chapter PDF(s) by bookmarks.`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-amber-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Bookmark className="w-3.5 h-3.5" /> Split By Bookmarks
                  </button>
                </div>
              )}

              {splitTab === 'half' && (
                <div className="space-y-3">
                  <div className="flex gap-3">
                    <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                      <input type="radio" checked={splitHalfDir === 'vertical'} onChange={() => setSplitHalfDir('vertical')} />
                      Vertical Split (Left + Right — A3 / 2-up Spreads)
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                      <input type="radio" checked={splitHalfDir === 'horizontal'} onChange={() => setSplitHalfDir('horizontal')} />
                      Horizontal Split (Top + Bottom)
                    </label>
                  </div>
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('split-half'))) return;
                        const out = await splitPdfInHalf(pdfBytes, splitHalfDir);
                        await onApplyNewPdf(out, `${baseName}_split_half.pdf`, 'Split all pages in half cleanly');
                        onTriggerDownload(out, `${baseName}_split_half.pdf`, 'application/pdf');
                        setFeedback(`Split every page ${splitHalfDir}ly into separate pages.`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-green-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <SplitSquareHorizontal className="w-3.5 h-3.5" /> Split In Half & Open
                  </button>
                </div>
              )}

              {splitTab === 'text' && (
                <div className="space-y-2.5">
                  <div className="flex gap-3">
                    <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                      <input type="radio" checked={splitTextMode === 'line-change'} onChange={() => setSplitTextMode('line-change')} />
                      Split When Top Heading Changes
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                      <input type="radio" checked={splitTextMode === 'keyword'} onChange={() => setSplitTextMode('keyword')} />
                      Split Before Matching Keyword
                    </label>
                  </div>
                  {splitTextMode === 'keyword' && (
                    <input
                      value={splitKeyword}
                      onChange={(e) => setSplitKeyword(e.target.value)}
                      placeholder="Keyword (e.g. INVOICE #)"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                    />
                  )}
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('split-text'))) return;
                        const pTexts = pages.map((p) => p.runs.map((r) => r.text).join('\n'));
                        const chunks = await splitPdfByTextChange(
                          pdfBytes,
                          pTexts,
                          { mode: splitTextMode, keyword: splitKeyword },
                          baseName
                        );
                        if (chunks.length === 1) {
                          onTriggerDownload(chunks[0].data, chunks[0].name, 'application/pdf');
                        } else {
                          onTriggerDownload(createZipArchive(chunks), `${baseName}_text_splits.zip`, 'application/zip');
                        }
                        setFeedback(`Created ${chunks.length} PDF(s) by text boundaries.`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-lime-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5" /> Split By Text
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ALTERNATE & MIX */}
          {openTool === 'alternate-mix' && (
            <div className="space-y-3">
              <p>Select 2 or more PDF files to interleave pages (1-from-DocA, 1-from-DocB, 2-from-DocA, ...). Great for single-sided front + back duplex scans.</p>
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-dashed border-emerald-400 bg-emerald-50 font-bold text-emerald-800 cursor-pointer">
                <Upload className="w-4 h-4" /> Select 2+ PDFs
                <input
                  type="file"
                  multiple
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={async (e) => {
                    const list = Array.from(e.target.files || []);
                    const loaded = [];
                    for (const f of list) {
                      loaded.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
                    }
                    setMixFiles(loaded);
                  }}
                />
              </label>
              {mixFiles.length > 0 && (
                <div className="text-xs font-semibold text-slate-700">
                  Selected ({mixFiles.length}): {mixFiles.map((f) => f.name).join(', ')}
                </div>
              )}
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input type="checkbox" checked={reverseSecondMix} onChange={(e) => setReverseSecondMix(e.target.checked)} />
                Reverse page order of 2nd document (standard duplex back-scan order)
              </label>
              <button
                disabled={busy || mixFiles.length < 2}
                onClick={() =>
                  runSafe(async () => {
                    if (!(await onConsumeQuota('alternate-mix'))) return;
                    const mixed = await alternateAndMixPdfs(
                      mixFiles.map((m) => m.data),
                      reverseSecondMix
                    );
                    await onApplyNewPdf(mixed, 'Alternate_Mixed.pdf', `Interleaved ${mixFiles.length} PDFs`);
                    onTriggerDownload(mixed, 'Alternate_Mixed.pdf', 'application/pdf');
                    setFeedback('Merged and interleaved all pages cleanly!');
                  })
                }
                className="px-4 py-2 rounded-lg bg-emerald-600 disabled:opacity-40 text-white font-bold cursor-pointer"
              >
                Alternate & Mix & Open
              </button>
            </div>
          )}

          {/* ORGANIZE / REMOVE PAGES / ROTATE */}
          {(openTool === 'organize' || openTool === 'remove-pages' || openTool === 'rotate') && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[46vh] overflow-y-auto p-1">
                {orgItems.map((item, idx) => (
                  <div key={item.key} className="border border-slate-200 rounded-xl p-2 bg-slate-50 flex flex-col items-center gap-2">
                    <div className="w-full h-28 bg-white rounded border border-slate-200 overflow-hidden flex items-center justify-center">
                      <img
                        src={item.dataUrl}
                        alt={`Page ${item.pageNumber}`}
                        style={{ transform: `rotate(${item.rot}deg)` }}
                        className="max-h-full max-w-full object-contain transition-transform"
                      />
                    </div>
                    <span className="font-bold text-[11px]">Pos #{idx + 1} (Orig P{item.pageNumber})</span>
                    <div className="flex items-center gap-1">
                      <button
                        title="Move Left"
                        onClick={() => {
                          if (idx === 0) return;
                          setOrgItems((prev) => {
                            const next = [...prev];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            return next;
                          });
                        }}
                        className="p-1 rounded bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        title="Rotate 90°"
                        onClick={() =>
                          setOrgItems((prev) => prev.map((x, i) => (i === idx ? { ...x, rot: (x.rot + 90) % 360 } : x)))
                        }
                        className="p-1 rounded bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                      >
                        <RotateCw className="w-3 h-3 text-purple-600" />
                      </button>
                      <button
                        title="Duplicate Page"
                        onClick={() =>
                          setOrgItems((prev) => {
                            const next = [...prev];
                            next.splice(idx + 1, 0, { ...item, key: `${item.key}_dup_${Date.now()}` });
                            return next;
                          })
                        }
                        className="p-1 rounded bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                      >
                        <Copy className="w-3 h-3 text-blue-600" />
                      </button>
                      <button
                        title="Delete Page"
                        onClick={() => {
                          if (orgItems.length <= 1) return;
                          setOrgItems((prev) => prev.filter((_, i) => i !== idx));
                        }}
                        className="p-1 rounded bg-white border border-rose-200 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3 text-rose-600" />
                      </button>
                      <button
                        title="Move Right"
                        onClick={() => {
                          if (idx === orgItems.length - 1) return;
                          setOrgItems((prev) => {
                            const next = [...prev];
                            [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                            return next;
                          });
                        }}
                        className="p-1 rounded bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <button
                disabled={busy || !pdfBytes}
                onClick={() =>
                  runSafe(async () => {
                    if (!pdfBytes || !(await onConsumeQuota(openTool))) return;
                    const out = await reorderAndModifyPdf(
                      pdfBytes,
                      orgItems.map((it) => ({ sourcePageIndex: it.origIndex, rotationDeg: it.rot }))
                    );
                    await onApplyNewPdf(out, `${baseName}_organized.pdf`, `Applied ${orgItems.length}-page organized layout`);
                    onTriggerDownload(out, `${baseName}_organized.pdf`, 'application/pdf');
                    setFeedback(`Rebuilt document cleanly with ${orgItems.length} page(s).`);
                  })
                }
                className="px-4 py-2 rounded-lg bg-teal-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" /> Apply Organized Pages
              </button>
            </div>
          )}

          {/* CROP & RESIZE */}
          {(openTool === 'crop' || openTool === 'resize') && (
            <div className="space-y-4">
              {openTool === 'crop' ? (
                <>
                  <p>Trim page margins cleanly without distortion (points, 72 pt = 1 inch):</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <label className="font-semibold">Top (pt)<input type="number" value={cropTop} onChange={(e) => setCropTop(Number(e.target.value))} className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded-lg" /></label>
                    <label className="font-semibold">Right (pt)<input type="number" value={cropRight} onChange={(e) => setCropRight(Number(e.target.value))} className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded-lg" /></label>
                    <label className="font-semibold">Bottom (pt)<input type="number" value={cropBottom} onChange={(e) => setCropBottom(Number(e.target.value))} className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded-lg" /></label>
                    <label className="font-semibold">Left (pt)<input type="number" value={cropLeft} onChange={(e) => setCropLeft(Number(e.target.value))} className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded-lg" /></label>
                  </div>
                  <label className="flex items-center gap-2 font-semibold cursor-pointer">
                    <input type="checkbox" checked={cropAllPages} onChange={(e) => setCropAllPages(e.target.checked)} />
                    Apply crop margins to all pages (uncheck for Page {activePage} only)
                  </label>
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('crop'))) return;
                        const out = await cropPdfPages(
                          pdfBytes,
                          { top: cropTop, right: cropRight, bottom: cropBottom, left: cropLeft },
                          cropAllPages ? null : [activePage]
                        );
                        await onApplyNewPdf(out, `${baseName}_cropped.pdf`, 'Applied PDF page crop');
                        setFeedback('Cropped PDF pages cleanly.');
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-rose-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Crop className="w-3.5 h-3.5" /> Crop PDF
                  </button>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="font-semibold">
                      Target Page Preset
                      <select
                        value={resizePreset}
                        onChange={(e) => setResizePreset(e.target.value)}
                        className="mt-1 w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                      >
                        {Object.keys(PAGE_SIZE_PRESETS).map((k) => (
                          <option key={k} value={k}>
                            {k} ({Math.round(PAGE_SIZE_PRESETS[k][0])} × {Math.round(PAGE_SIZE_PRESETS[k][1])} pt)
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="font-semibold">
                      Outer Padding Margin (pt)
                      <input type="number" value={resizeMargin} onChange={(e) => setResizeMargin(Number(e.target.value))} className="mt-1 w-full px-2.5 py-2 border border-slate-300 rounded-lg" />
                    </label>
                  </div>
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('resize'))) return;
                        const out = await resizePdfPages(pdfBytes, { preset: resizePreset, marginPt: resizeMargin });
                        await onApplyNewPdf(out, `${baseName}_${resizePreset}.pdf`, `Resized all pages to ${resizePreset}`);
                        setFeedback(`Resized pages to ${resizePreset} with ${resizeMargin}pt margin.`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-purple-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" /> Resize Pages
                  </button>
                </>
              )}
            </div>
          )}

          {/* COMPRESS */}
          {openTool === 'compress' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'low', label: 'Lossless Stream', desc: 'Crisp vector text preserved' },
                  { id: 'medium', label: 'Balanced (72%)', desc: 'Best size + sharp text' },
                  { id: 'high', label: 'Maximum (52%)', desc: 'Smallest upload size' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => setCompressPreset(opt.id as typeof compressPreset)}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      compressPreset === opt.id ? 'border-rose-500 bg-rose-50' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-extrabold text-slate-900">{opt.label}</div>
                    <div className="text-[11px] text-slate-500">{opt.desc}</div>
                  </button>
                ))}
              </div>
              <button
                disabled={busy || !pdfBytes}
                onClick={() =>
                  runSafe(async () => {
                    if (!pdfBytes || !(await onConsumeQuota('compress'))) return;
                    const res = await compressPdfWithPreset(pdfBytes, compressPreset);
                    const epochAtStart = runEpochRef.current;
                    const pct = Math.max(0, Math.round((1 - res.compressedBytes / Math.max(1, res.originalBytes)) * 100));
                    await onApplyNewPdf(res.bytes, `${baseName}_compressed.pdf`, `Compressed (${pct}% saved)`);
                    onTriggerDownload(res.bytes, `${baseName}_compressed.pdf`, 'application/pdf');
                    if (runEpochRef.current === epochAtStart) {
                      setFeedback(
                        `Original: ${(res.originalBytes / 1024).toFixed(1)} KB -> Compressed: ${(res.compressedBytes / 1024).toFixed(1)} KB (${pct}% saved)`
                      );
                    }
                  })
                }
                className="px-4 py-2 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
              >
                Compress & Download PDF
              </button>
            </div>
          )}

          {/* DESKEW */}
          {openTool === 'deskew' && (
            <div className="space-y-3">
              <p>Automatically measures skew angle on skewed scans via projection variance sweep and straightens each page cleanly.</p>
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input type="checkbox" checked={deskewAllPages} onChange={(e) => setDeskewAllPages(e.target.checked)} />
                Deskew all {pages.length} page(s) (uncheck for Page {activePage} only)
              </label>
              <label className="block font-semibold">
                Optional manual fine angle override (deg, leave blank for automatic detection):
                <input
                  value={manualDeskewDeg}
                  onChange={(e) => setManualDeskewDeg(e.target.value)}
                  placeholder="e.g. -2.5 (leave empty for Auto)"
                  className="mt-1 w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </label>
              <button
                disabled={busy || !pdfBytes}
                onClick={() =>
                  runSafe(async () => {
                    if (!pdfBytes || !(await onConsumeQuota('deskew'))) return;
                    const manualNum = manualDeskewDeg.trim() ? Number(manualDeskewDeg) : undefined;
                    const res = await deskewPdfViaCanvas(pdfBytes, deskewAllPages ? undefined : [activePage], manualNum);
                    await onApplyNewPdf(res.bytes, `${baseName}_deskewed.pdf`, 'Deskewed pages cleanly');
                    onTriggerDownload(res.bytes, `${baseName}_deskewed.pdf`, 'application/pdf');
                    const summary = res.detectedAngles.map((a) => `P${a.pageNumber}: ${a.angleDeg.toFixed(1)}°`).join(', ');
                    setFeedback(`Straightened pages (${summary}).`);
                  })
                }
                className="px-4 py-2 rounded-lg bg-pink-600 text-white font-bold cursor-pointer"
              >
                Auto-Deskew PDF
              </button>
            </div>
          )}

          {/* PROTECT & UNLOCK */}
          {(openTool === 'protect' || openTool === 'unlock') && (
            <div className="space-y-3">
              {openTool === 'protect' ? (
                <>
                  <p>Encrypts the PDF with RC4-128 standard encryption (/Encrypt V=2 R=3) — password is required in Adobe Reader, Chrome, Edge, and PDFforWORK.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="font-semibold">
                      Open User Password *
                      <input type="password" value={protectPw} onChange={(e) => setProtectPw(e.target.value)} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg" />
                    </label>
                    <label className="font-semibold">
                      Owner Permissions Password (optional)
                      <input type="password" value={ownerPw} onChange={(e) => setOwnerPw(e.target.value)} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg" />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-4 font-semibold">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={allowPrint} onChange={(e) => setAllowPrint(e.target.checked)} /> Allow Printing</label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} /> Allow Copying Text</label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={allowModify} onChange={(e) => setAllowModify(e.target.checked)} /> Allow Editing</label>
                  </div>
                  <button
                    disabled={busy || !pdfBytes || !protectPw}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('protect'))) return;
                        const encrypted = await protectPdfWithPassword(pdfBytes, {
                          userPassword: protectPw,
                          ownerPassword: ownerPw || `${protectPw}_owner`,
                          allowPrint,
                          allowCopy,
                          allowModify,
                        });
                        onTriggerDownload(encrypted, `${baseName}_protected.pdf`, 'application/pdf');
                        setFeedback(`Encrypted ${baseName}_protected.pdf with RC4-128 password protection.`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-sky-700 disabled:opacity-40 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" /> Encrypt & Download Protected PDF
                  </button>
                </>
              ) : (
                <>
                  <p>Strips owner permission flags and rewrites a clean unrestricted copy of the PDF.</p>
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('unlock'))) return;
                        const rep = await repairPdfBytes(pdfBytes);
                        await onApplyNewPdf(rep.bytes, `${baseName}_unlocked.pdf`, 'Removed PDF restrictions cleanly');
                        onTriggerDownload(rep.bytes, `${baseName}_unlocked.pdf`, 'application/pdf');
                        setFeedback(`Unlocked PDF restrictions cleanly (${rep.pageCount} pages).`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-blue-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" /> Unlock & Save Clean PDF
                  </button>
                </>
              )}
            </div>
          )}

          {/* WATERMARK (TEXT OR IMAGE) */}
          {openTool === 'watermark' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <button onClick={() => setWmMode('text')} className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${wmMode === 'text' ? 'bg-indigo-600 text-white' : 'bg-slate-100'}`}>Text Watermark</button>
                <button onClick={() => setWmMode('image')} className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${wmMode === 'image' ? 'bg-indigo-600 text-white' : 'bg-slate-100'}`}>Image / Logo Watermark</button>
              </div>
              {wmMode === 'text' ? (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <label className="col-span-2 font-semibold">Watermark Text<input value={wmText} onChange={(e) => setWmText(e.target.value)} className="mt-1 w-full px-3 py-1.5 border border-slate-300 rounded-lg" /></label>
                  <label className="font-semibold">Size (pt)<input type="number" min={12} max={120} value={wmFontSize} onChange={(e) => setWmFontSize(Number(e.target.value))} className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded-lg" /></label>
                  <label className="font-semibold">Color<input type="color" value={wmColor} onChange={(e) => setWmColor(e.target.value)} className="mt-1 w-full h-9 p-0.5 border border-slate-300 rounded-lg" /></label>
                  <label className="font-semibold">Opacity ({wmOpacity})<input type="range" min="0.08" max="0.8" step="0.04" value={wmOpacity} onChange={(e) => setWmOpacity(Number(e.target.value))} className="mt-2 w-full" /></label>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-dashed border-indigo-400 bg-indigo-50 font-bold text-indigo-800 cursor-pointer">
                    <FileImage className="w-4 h-4" /> Choose Watermark Logo PNG/JPG
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const r = new FileReader();
                        r.onload = () => setWmImgDataUrl(String(r.result || ''));
                        r.readAsDataURL(f);
                      }}
                    />
                  </label>
                  {wmImgDataUrl && <img src={wmImgDataUrl} alt="Watermark Preview" className="h-16 object-contain border rounded p-1" />}
                </div>
              )}
              <button
                onClick={async () => {
                  if (!(await onConsumeQuota('watermark'))) return;
                  if (wmMode === 'text') {
                    onSetWatermark({ text: wmText, opacity: wmOpacity, fontSize: wmFontSize, color: wmColor }, null);
                    setFeedback(`Applied text watermark "${wmText}".`);
                  } else if (wmImgDataUrl) {
                    onSetWatermark(null, { dataUrl: wmImgDataUrl, opacity: wmOpacity, widthRatio: 0.36 });
                    setFeedback('Applied image logo watermark across all pages.');
                  }
                }}
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Apply Watermark
              </button>
            </div>
          )}

          {/* CREATE FORMS & FILL EXISTING ACROFORMS & FLATTEN */}
          {(openTool === 'create-forms' || openTool === 'flatten') && (
            <div className="space-y-4">
              {openTool === 'create-forms' ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                    <div>
                      <div className="font-extrabold text-indigo-900">Place Fillable AcroForm Fields on Canvas</div>
                      <div className="text-[11px] text-indigo-700">Currently placed on canvas: {createdFormsCount} fillable field(s).</div>
                    </div>
                    <button
                      onClick={() => {
                        onSwitchCanvasTool('create-forms');
                        onClose();
                      }}
                      className="px-3.5 py-2 rounded-lg bg-indigo-600 text-white font-bold cursor-pointer"
                    >
                      Place Form Fields on Page
                    </button>
                  </div>
                  {existingFormFields.length > 0 && (
                    <div className="space-y-2 border-t pt-3">
                      <div className="font-bold text-slate-900">Fill Detected Existing AcroForm Fields ({existingFormFields.length}):</div>
                      {existingFormFields.map((f) => (
                        <div key={f.name} className="flex items-center gap-3">
                          <span className="w-36 font-semibold truncate">{f.name}</span>
                          {f.type === 'checkbox' ? (
                            <input
                              type="checkbox"
                              checked={Boolean(formValues[f.name] ?? f.value)}
                              onChange={(e) => setFormValues((prev) => ({ ...prev, [f.name]: e.target.checked }))}
                            />
                          ) : f.type === 'dropdown' ? (
                            <select
                              value={String(formValues[f.name] ?? f.value ?? '')}
                              onChange={(e) => setFormValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
                              className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                            >
                              {f.options.map((op) => (
                                <option key={op} value={op}>{op}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              value={String(formValues[f.name] ?? f.value ?? '')}
                              onChange={(e) => setFormValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
                              className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p>Flattens all interactive AcroForm fields, checkboxes, and overlays into permanently non-editable read-only content.</p>
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('flatten'))) return;
                        const flat = await applyExtendedPdfOperations(pdfBytes, { formValues, flatten: true });
                        await onApplyNewPdf(flat, `${baseName}_flattened.pdf`, 'Flattened forms & annotations to read-only PDF');
                        onTriggerDownload(flat, `${baseName}_flattened.pdf`, 'application/pdf');
                        setFeedback('Flattened all form fields permanently.');
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-cyan-700 text-white font-bold cursor-pointer"
                  >
                    Flatten & Save Read-Only PDF
                  </button>
                </>
              )}
            </div>
          )}

          {/* PDF TO JPG / PPT */}
          {(openTool === 'pdf-to-jpg' || openTool === 'pdf-to-ppt') && (
            <div className="space-y-3">
              {openTool === 'pdf-to-jpg' ? (
                <>
                  <div className="flex gap-3">
                    <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer"><input type="radio" checked={imgFormat === 'jpeg'} onChange={() => setImgFormat('jpeg')} /> High-DPI JPEG (.jpg)</label>
                    <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer"><input type="radio" checked={imgFormat === 'png'} onChange={() => setImgFormat('png')} /> Lossless PNG (.png)</label>
                  </div>
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('pdf-to-jpg'))) return;
                        const out = await exportPdfPagesAsImagesZip(pdfBytes, baseName, imgFormat, 2);
                        if (out.singleFile) {
                          onTriggerDownload(out.singleFile.data, out.singleFile.name, out.singleFile.mime);
                        } else if (out.zipData && out.zipName) {
                          onTriggerDownload(out.zipData, out.zipName, 'application/zip');
                        }
                        setFeedback(`Exported all ${pages.length} page(s) as ${imgFormat.toUpperCase()}.`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-amber-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Export All Pages ({pages.length > 1 ? '.ZIP' : `.${imgFormat}`})
                  </button>
                </>
              ) : (
                <>
                  <p>Renders every PDF page cleanly into a genuine PowerPoint `.pptx` presentation archive.</p>
                  <button
                    disabled={busy || !pdfBytes}
                    onClick={() =>
                      runSafe(async () => {
                        if (!pdfBytes || !(await onConsumeQuota('pdf-to-ppt'))) return;
                        const pptx = await convertPdfToPptxViaCanvas(pdfBytes, baseName);
                        onTriggerDownload(pptx, `${baseName}.pptx`, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
                        setFeedback(`Generated ${baseName}.pptx (${pages.length} slides).`);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-orange-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Presentation className="w-3.5 h-3.5" /> Download .PPTX PowerPoint
                  </button>
                </>
              )}
            </div>
          )}

          {/* HTML TO PDF & WORD TO PDF */}
          {(openTool === 'html-to-pdf' || openTool === 'word-to-pdf') && (
            <div className="space-y-3">
              {openTool === 'html-to-pdf' ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-bold">Paste HTML or Upload `.html` / `.htm` File:</span>
                    <label className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 font-bold cursor-pointer">
                      Load .html File
                      <input
                        type="file"
                        accept=".html,.htm,text/html"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (f) setHtmlSource(await f.text());
                        }}
                      />
                    </label>
                  </div>
                  <textarea
                    rows={7}
                    value={htmlSource}
                    onChange={(e) => setHtmlSource(e.target.value)}
                    className="w-full p-3 border border-slate-300 rounded-xl font-mono text-xs bg-slate-50"
                  />
                  <button
                    disabled={busy}
                    onClick={() =>
                      runSafe(async () => {
                        if (!(await onConsumeQuota('html-to-pdf'))) return;
                        const pdfOut = await convertHtmlToPdf(htmlSource);
                        await onApplyNewPdf(pdfOut, 'HTML_Document.pdf', 'Converted HTML markup to PDF');
                        onTriggerDownload(pdfOut, 'HTML_Document.pdf', 'application/pdf');
                        setFeedback('Converted HTML into structured PDF & opened in workspace.');
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-violet-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5" /> Convert HTML to PDF
                  </button>
                </>
              ) : (
                <>
                  <p>Upload any Microsoft Word `.docx` document to parse paragraphs and headings cleanly into PDF — 100% offline.</p>
                  <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-indigo-400 bg-indigo-50 text-indigo-800 font-bold cursor-pointer">
                    <FileText className="w-4 h-4" /> Choose .docx File to Convert
                    <input
                      type="file"
                      accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        await runSafe(async () => {
                          if (!(await onConsumeQuota('word-to-pdf'))) return;
                          const out = await convertDocxBytesToPdf(new Uint8Array(await f.arrayBuffer()));
                          const outName = f.name.replace(/\.docx$/i, '') + '.pdf';
                          await onApplyNewPdf(out, outName, `Converted ${f.name} to PDF`);
                          onTriggerDownload(out, outName, 'application/pdf');
                          setFeedback(`Converted ${f.name} -> ${outName}.`);
                        });
                      }}
                    />
                  </label>
                </>
              )}
            </div>
          )}

          {/* BATES NUMBERING */}
          {openTool === 'bates' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="font-semibold">Prefix<input value={batesPrefix} onChange={(e) => setBatesPrefix(e.target.value)} className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded-lg" /></label>
                <label className="font-semibold">Suffix<input value={batesSuffix} onChange={(e) => setBatesSuffix(e.target.value)} className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded-lg" /></label>
                <label className="font-semibold">Start #<input type="number" value={batesStart} onChange={(e) => setBatesStart(Number(e.target.value))} className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded-lg" /></label>
                <label className="font-semibold">
                  Position
                  <select value={batesPos} onChange={(e) => setBatesPos(e.target.value as typeof batesPos)} className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded-lg bg-white">
                    <option value="bottom-right">Bottom Right</option>
                    <option value="bottom-left">Bottom Left</option>
                    <option value="top-right">Top Right</option>
                  </select>
                </label>
              </div>
              <div>
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-dashed border-fuchsia-400 bg-fuchsia-50 font-bold text-fuchsia-800 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> Optional Batch Upload Multiple PDFs ({batesBatchFiles.length} queued)
                  <input
                    type="file"
                    multiple
                    accept=".pdf"
                    className="hidden"
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []);
                      const loaded = [];
                      for (const f of files) loaded.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
                      setBatesBatchFiles(loaded);
                    }}
                  />
                </label>
              </div>
              <button
                disabled={busy || (!pdfBytes && batesBatchFiles.length === 0)}
                onClick={() =>
                  runSafe(async () => {
                    if (!(await onConsumeQuota('bates'))) return;
                    if (batesBatchFiles.length > 0) {
                      let nextNum = batesStart;
                      const outEntries = [];
                      for (const item of batesBatchFiles) {
                        const res = await applyBatesNumbering(item.data, {
                          prefix: batesPrefix,
                          suffix: batesSuffix,
                          startNumber: nextNum,
                          digits: batesDigits,
                          position: batesPos,
                        });
                        nextNum = res.nextStartNumber;
                        outEntries.push({ name: item.name.replace(/\.pdf$/i, '_bates.pdf'), data: res.bytes });
                      }
                      onTriggerDownload(createZipArchive(outEntries), 'Bates_Stamped_Batch.zip', 'application/zip');
                      setFeedback(`Batch-stamped ${outEntries.length} files up to #${nextNum - 1}.`);
                    } else if (pdfBytes) {
                      const res = await applyBatesNumbering(pdfBytes, {
                        prefix: batesPrefix,
                        suffix: batesSuffix,
                        startNumber: batesStart,
                        digits: batesDigits,
                        position: batesPos,
                      });
                      await onApplyNewPdf(res.bytes, `${baseName}_bates.pdf`, `Applied Bates stamps (${batesPrefix}${String(batesStart).padStart(batesDigits, '0')}...)`);
                      onTriggerDownload(res.bytes, `${baseName}_bates.pdf`, 'application/pdf');
                      setFeedback(`Applied continuous Bates stamps through #${res.nextStartNumber - 1}.`);
                    }
                  })
                }
                className="px-4 py-2 rounded-lg bg-fuchsia-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Stamp className="w-3.5 h-3.5" /> Apply Bates Stamping
              </button>
            </div>
          )}

          {/* CREATE BOOKMARKS */}
          {openTool === 'bookmarks' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  value={newBmTitle}
                  onChange={(e) => setNewBmTitle(e.target.value)}
                  placeholder="Bookmark Title (e.g. Executive Summary)"
                  className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, pages.length)}
                  value={newBmPage}
                  onChange={(e) => setNewBmPage(Number(e.target.value))}
                  className="w-20 px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <button
                  onClick={() => {
                    if (!newBmTitle.trim()) return;
                    setBookmarks((prev) => [...prev, { id: `bm_${Date.now()}`, title: newBmTitle.trim(), pageNumber: newBmPage }]);
                    setNewBmTitle('');
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-pink-600 text-white font-bold cursor-pointer"
                >
                  Add
                </button>
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {bookmarks.map((bm, i) => (
                  <div key={bm.id || i} className="flex items-center justify-between px-3 py-1.5 bg-slate-50 rounded-lg border">
                    <span className="font-semibold">{bm.title} — Page {bm.pageNumber}</span>
                    <button onClick={() => setBookmarks((prev) => prev.filter((_, idx) => idx !== i))} className="text-rose-600 font-bold cursor-pointer">Remove</button>
                  </div>
                ))}
              </div>
              <button
                disabled={busy || !pdfBytes || bookmarks.length === 0}
                onClick={() =>
                  runSafe(async () => {
                    if (!pdfBytes || !(await onConsumeQuota('bookmarks'))) return;
                    const out = await applyExtendedPdfOperations(pdfBytes, { bookmarks });
                    await onApplyNewPdf(out, docName, `Embedded ${bookmarks.length} real PDF /Outlines bookmark(s)`);
                    onTriggerDownload(out, `${baseName}_bookmarked.pdf`, 'application/pdf');
                    setFeedback(`Embedded ${bookmarks.length} PDF /Outlines bookmark(s).`);
                  })
                }
                className="px-4 py-2 rounded-lg bg-slate-900 disabled:opacity-40 text-white font-bold cursor-pointer"
              >
                Embed Bookmarks Into PDF
              </button>
            </div>
          )}

          {/* SMART RENAME */}
          {openTool === 'rename' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {['{heading}_{date}', '{heading}_{id}_{date}', '{id}_{heading}'].map((pat) => (
                  <button
                    key={pat}
                    onClick={() => {
                      setRenamePattern(pat);
                      const pageStrings = pages.map((p) => p.runs.map((r) => r.text).join(' '));
                      setCustomFilename(suggestSmartFilename(pageStrings, pat));
                    }}
                    className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold cursor-pointer ${
                      renamePattern === pat ? 'bg-pink-600 text-white' : 'bg-slate-100'
                    }`}
                  >
                    {pat}
                  </button>
                ))}
              </div>
              <label className="block font-bold">
                Target PDF Filename:
                <input
                  value={customFilename}
                  onChange={(e) => setCustomFilename(e.target.value)}
                  className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg font-semibold"
                />
              </label>
              <button
                disabled={!pdfBytes || !customFilename.trim()}
                onClick={async () => {
                  if (!pdfBytes || !(await onConsumeQuota('rename'))) return;
                  const finalName = customFilename.trim().toLowerCase().endsWith('.pdf')
                    ? customFilename.trim()
                    : `${customFilename.trim()}.pdf`;
                  onRenameOnly(finalName);
                  onTriggerDownload(pdfBytes, finalName, 'application/pdf');
                  setFeedback(`Renamed & downloaded as ${finalName}`);
                }}
                className="px-4 py-2 rounded-lg bg-pink-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5" /> Apply & Download Renamed PDF
              </button>
            </div>
          )}

          {/* REPAIR */}
          {openTool === 'repair' && (
            <div className="space-y-3">
              <p>Strips malformed headers, recovers orphan objects, and rebuilds clean cross-references from damaged PDFs.</p>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={busy || !pdfBytes}
                  onClick={() =>
                    runSafe(async () => {
                      if (!pdfBytes || !(await onConsumeQuota('repair'))) return;
                      const res = await repairPdfBytes(pdfBytes);
                      await onApplyNewPdf(res.bytes, `${baseName}_repaired.pdf`, `Repaired ${res.pageCount} page(s)`);
                      onTriggerDownload(res.bytes, `${baseName}_repaired.pdf`, 'application/pdf');
                      setFeedback(`Repaired current PDF (${res.pageCount} pages restored).`);
                    })
                  }
                  className="px-4 py-2 rounded-lg bg-teal-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" /> Repair Current PDF
                </button>
                <label className="px-4 py-2 rounded-lg border border-teal-500 text-teal-700 font-bold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> Upload Damaged .PDF File
                  <input
                    type="file"
                    accept=".pdf"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      await runSafe(async () => {
                        if (!(await onConsumeQuota('repair'))) return;
                        const res = await repairPdfBytes(new Uint8Array(await f.arrayBuffer()));
                        const outName = f.name.replace(/\.pdf$/i, '') + '_repaired.pdf';
                        await onApplyNewPdf(res.bytes, outName, `Recovered ${res.pageCount} pages`);
                        onTriggerDownload(res.bytes, outName, 'application/pdf');
                        setFeedback(`Recovered ${res.pageCount} pages from ${f.name}.`);
                      });
                    }}
                  />
                </label>
              </div>
            </div>
          )}

          {/* REMOVE ANNOTATIONS */}
          {openTool === 'remove-annotations' && (
            <div className="space-y-3">
              <p>
                Active canvas overlays detected: <strong>{highlightsCount}</strong> highlight(s), <strong>{redactionsCount}</strong> redaction(s), <strong>{shapesCount}</strong> shape(s), <strong>{linksCount}</strong> link(s), plus any native PDF <code>/Annots</code>.
              </p>
              <button
                disabled={busy || !pdfBytes}
                onClick={() =>
                  runSafe(async () => {
                    if (!(await onConsumeQuota('remove-annotations'))) return;
                    await onClearAllAnnotations(true);
                    onSetStatus('Removed all highlights, links, shapes, and native PDF annotations');
                    setFeedback('Stripped all annotations cleanly.');
                  })
                }
                className="px-4 py-2 rounded-lg bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" /> Remove All Annotations
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
