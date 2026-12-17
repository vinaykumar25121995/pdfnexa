'use client';

// eslint-disable-next-line @typescript-eslint/no-require-imports
import offlineAiMod from '../../../packages/pdf-engine/src/offline-ai-engine.js';

export type HighlightCategoryKey = 'concepts' | 'definitions' | 'facts' | 'stats' | 'formulas';
export type NotesMode = 'chapters' | 'topics' | 'concepts' | 'facts-formulas' | 'revision' | 'detailed';
export type SummaryMode = 'entire' | 'chapters' | 'page' | 'selected-text' | 'topics' | 'executive' | 'revision' | 'detailed';
export type ExplainMode = 'simple' | 'detailed' | 'practical' | 'beginner' | 'real-world' | 'terminology' | 'translate' | 'revision-points';

export interface HighlightCategoryConfig {
  key: HighlightCategoryKey;
  label: string;
  color: string;
  enabled: boolean;
}

export interface DocumentStructureItem {
  id: string;
  title: string;
  level?: number;
  kind?: string;
  chapterTitle?: string;
  startPage?: number;
  endPage?: number;
  pageNumber: number;
  yRatio: number;
  rowCount?: number;
  previewRows?: string[];
  term?: string;
  definition?: string;
  text?: string;
}

export interface DocumentSentenceItem {
  id: string;
  pageNumber: number;
  lineId: string;
  text: string;
  chapterTitle: string;
  topicTitle: string;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
}

export interface DocumentModel {
  pages: Array<{ pageNumber: number; pdfWidth: number; pdfHeight: number; imageCount: number }>;
  sentences: DocumentSentenceItem[];
  structure: {
    chapters: DocumentStructureItem[];
    headings: DocumentStructureItem[];
    topics: DocumentStructureItem[];
    tables: DocumentStructureItem[];
    figures: DocumentStructureItem[];
    definitions: DocumentStructureItem[];
    formulas: DocumentStructureItem[];
  };
  stats: {
    pageCount: number;
    wordCount: number;
    sentenceCount: number;
    medianFontSize: number;
  };
}

export interface StudyNoteBullet {
  id: string;
  text: string;
  category: string;
  pageNumber: number;
  sourceQuote: string;
}

export interface StudyNoteSection {
  id: string;
  title: string;
  pageRange: string;
  pageNumber: number;
  bullets: StudyNoteBullet[];
}

export interface StudyNotesResult {
  mode: NotesMode;
  title: string;
  generatedAt: string;
  sections: StudyNoteSection[];
  markdownText: string;
}

export interface SummaryResult {
  mode: SummaryMode;
  title: string;
  summaryText: string;
  sections: Array<{ heading: string; points: string[] }>;
}

export interface AutoHighlightResult {
  id: string;
  pageNumber: number;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
  color: string;
  aiGenerated: true;
  aiCategory: HighlightCategoryKey;
  aiLabel: string;
  aiReason: string;
  sourceText: string;
}

export interface ExplanationResult {
  mode: ExplainMode;
  title: string;
  statedInDocument: string[];
  explanatoryNotes: string[];
  formattedText: string;
}

export interface QaResult {
  mode: string;
  answer: string;
  citations: Array<{ pageNumber: number; text: string; yRatio: number }>;
  extracted: {
    emails: string[];
    phones: string[];
    urls: string[];
    amounts: string[];
    dates: string[];
  };
}

interface RawOfflineAi {
  DEFAULT_HIGHLIGHT_CATEGORIES: Record<HighlightCategoryKey, HighlightCategoryConfig>;
  buildDocumentModel: (pagesInput: Array<{ pageNumber: number; pdfWidth: number; pdfHeight: number; imageCount?: number; runs: unknown[] }>) => DocumentModel;
  generateAiNotes: (docModel: DocumentModel, options?: { mode?: NotesMode }) => StudyNotesResult;
  generateIntelligentSummary: (docModel: DocumentModel, options?: { mode?: SummaryMode; targetPage?: number; selectedText?: string; onnxScores?: Record<number, number> | null }) => SummaryResult;
  detectAutoHighlights: (docModel: DocumentModel, options?: { categories?: Partial<Record<HighlightCategoryKey, boolean>>; colors?: Partial<Record<HighlightCategoryKey, string>> }) => AutoHighlightResult[];
  explainTextOffline: (docModel: DocumentModel, selectionText: string, mode?: ExplainMode, options?: { targetLanguage?: string; pageNumber?: number }) => ExplanationResult;
  answerDocumentQuestionOffline: (docModel: DocumentModel, question: string, onnxScores?: Record<number, number> | null) => QaResult;
}

const raw = ((offlineAiMod as unknown as { default?: RawOfflineAi }).default ?? offlineAiMod) as RawOfflineAi;

export const DEFAULT_HIGHLIGHT_CATEGORIES = raw.DEFAULT_HIGHLIGHT_CATEGORIES;
export const buildDocumentModel = raw.buildDocumentModel;
export const generateAiNotes = raw.generateAiNotes;
export const generateIntelligentSummary = raw.generateIntelligentSummary;
export const detectAutoHighlights = raw.detectAutoHighlights;
export const explainTextOffline = raw.explainTextOffline;
export const answerDocumentQuestionOffline = raw.answerDocumentQuestionOffline;

/* ==================== LOCAL ONNX MODEL MANAGER & RUNTIME (100% OFFLINE AFTER INSTALL) ==================== */

const CACHE_NAME = 'pdfforwork-offline-ai-models-v1';
const META_STORAGE_KEY = 'pdfforwork_local_onnx_models_meta_v1';
const ONNX_MODEL_URL = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/onnx/model_quantized.onnx';
const ONNX_VOCAB_URL = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/tokenizer.json';

export interface LocalModelStatus {
  coreEngineReady: true;
  onnxRuntimeBundled: boolean;
  installedModelName: string | null;
  installedSizeMb: number;
  installedSource: 'cache' | 'custom-file' | null;
  online: boolean;
}

function readModelMeta(): { name: string; sizeBytes: number; source: 'cache' | 'custom-file'; hasTokenizer?: boolean } | null {
  if (typeof window === 'undefined') return null;
  try {
    const s = window.localStorage.getItem(META_STORAGE_KEY);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

export async function detectLocalAiEnvironment(): Promise<LocalModelStatus> {
  const meta = readModelMeta();
  let wasmBundled = false;
  let cacheHasModel = false;

  if (typeof window !== 'undefined') {
    try {
      const headRes = await fetch('/onnx/ort.min.js', { method: 'HEAD' });
      wasmBundled = headRes.ok;
    } catch {
      wasmBundled = false;
    }
    try {
      if ('caches' in window) {
        const cache = await caches.open(CACHE_NAME);
        const match = await cache.match('/local-models/minilm-l6-v2.onnx');
        cacheHasModel = Boolean(match);
      }
    } catch {
      cacheHasModel = false;
    }
  }

  return {
    coreEngineReady: true,
    onnxRuntimeBundled: wasmBundled,
    installedModelName: meta && (cacheHasModel || meta.source === 'custom-file') ? meta.name : null,
    installedSizeMb: meta ? Number((meta.sizeBytes / (1024 * 1024)).toFixed(1)) : 0,
    installedSource: meta && (cacheHasModel || meta.source === 'custom-file') ? meta.source : null,
    online: typeof navigator !== 'undefined' ? navigator.onLine : false,
  };
}

let ortScriptPromise: Promise<unknown> | null = null;
async function ensureLocalOrtLoaded(): Promise<Record<string, unknown> | null> {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { ort?: Record<string, unknown> };
  if (win.ort) return win.ort;
  if (!ortScriptPromise) {
    ortScriptPromise = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = '/onnx/ort.min.js';
      script.onload = () => {
        if (win.ort && (win.ort as { env?: { wasm?: { wasmPaths?: string } } }).env?.wasm) {
          ((win.ort as { env: { wasm: { wasmPaths: string; numThreads: number } } }).env.wasm).wasmPaths = '/onnx/';
          ((win.ort as { env: { wasm: { wasmPaths: string; numThreads: number } } }).env.wasm).numThreads = 1;
        }
        resolve(win.ort || null);
      };
      script.onerror = () => resolve(null);
      document.head.appendChild(script);
    });
  }
  return (await ortScriptPromise) as Record<string, unknown> | null;
}

export async function downloadAndInstallLocalOnnxModel(
  onProgress?: (msg: string) => void,
): Promise<LocalModelStatus> {
  onProgress?.('Connecting once to fetch quantized MiniLM-L6-v2 ONNX weights (~23 MB)...');
  const [modelRes, tokRes] = await Promise.all([fetch(ONNX_MODEL_URL), fetch(ONNX_VOCAB_URL)]);
  if (!modelRes.ok) throw new Error(`Download failed (HTTP ${modelRes.status}). Verify internet access.`);
  const modelBuf = await modelRes.arrayBuffer();
  const tokText = tokRes.ok ? await tokRes.text() : '{}';

  onProgress?.('Verifying model session cleanly inside local ONNX Runtime WASM...');
  const ort = await ensureLocalOrtLoaded();
  if (ort && typeof (ort as { InferenceSession?: { create?: (b: Uint8Array) => Promise<unknown> } }).InferenceSession?.create === 'function') {
    await (ort as { InferenceSession: { create: (b: Uint8Array) => Promise<{ release?: () => void }> } }).InferenceSession.create(new Uint8Array(modelBuf));
  }

  if ('caches' in window) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put('/local-models/minilm-l6-v2.onnx', new Response(modelBuf, { headers: { 'Content-Type': 'application/octet-stream' } }));
    await cache.put('/local-models/tokenizer.json', new Response(tokText, { headers: { 'Content-Type': 'application/json' } }));
  }

  window.localStorage.setItem(
    META_STORAGE_KEY,
    JSON.stringify({
      name: 'all-MiniLM-L6-v2 (Quantized ONNX)',
      sizeBytes: modelBuf.byteLength,
      source: 'cache',
      hasTokenizer: tokRes.ok,
    }),
  );
  onProgress?.('Installed locally! All future inference runs 100% offline.');
  return await detectLocalAiEnvironment();
}

export async function importLocalOnnxModelFile(file: File): Promise<LocalModelStatus> {
  const buf = await file.arrayBuffer();
  const ort = await ensureLocalOrtLoaded();
  if (ort && typeof (ort as { InferenceSession?: { create?: (b: Uint8Array) => Promise<unknown> } }).InferenceSession?.create === 'function') {
    await (ort as { InferenceSession: { create: (b: Uint8Array) => Promise<unknown> } }).InferenceSession.create(new Uint8Array(buf));
  }
  if ('caches' in window) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put('/local-models/minilm-l6-v2.onnx', new Response(buf, { headers: { 'Content-Type': 'application/octet-stream' } }));
  }
  window.localStorage.setItem(
    META_STORAGE_KEY,
    JSON.stringify({
      name: `${file.name} (Local Disk ONNX)`,
      sizeBytes: buf.byteLength,
      source: 'custom-file',
      hasTokenizer: false,
    }),
  );
  return await detectLocalAiEnvironment();
}

export async function removeLocalOnnxModel(): Promise<LocalModelStatus> {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(META_STORAGE_KEY);
    if ('caches' in window) {
      await caches.delete(CACHE_NAME);
    }
  }
  return await detectLocalAiEnvironment();
}

/* ==================== LOCAL NOTES STORAGE (100% CLIENT SIDE) ==================== */
export function loadSavedNotesForDoc(docTitle: string): StudyNotesResult | null {
  if (typeof window === 'undefined') return null;
  try {
    const key = `pdfforwork_notes_${docTitle.replace(/[^a-z0-9]/gi, '_').slice(0, 60)}`;
    const rawStr = window.localStorage.getItem(key);
    return rawStr ? JSON.parse(rawStr) : null;
  } catch {
    return null;
  }
}

export function saveNotesForDoc(docTitle: string, notes: StudyNotesResult): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `pdfforwork_notes_${docTitle.replace(/[^a-z0-9]/gi, '_').slice(0, 60)}`;
    window.localStorage.setItem(key, JSON.stringify(notes));
  } catch {
    // ignore storage quota
  }
}
