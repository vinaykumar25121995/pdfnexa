'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ADMIN_EMAIL,
  OFFLINE_LOCK_MESSAGE,
  useOfflineAccessGuard,
} from '@/lib/admin-offline-auth';
import {
  BookOpen,
  Bot,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  HardDrive,
  Highlighter,
  Layers,
  Lightbulb,
  ListChecks,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import {
  DEFAULT_HIGHLIGHT_CATEGORIES,
  answerDocumentQuestionOffline,
  buildDocumentModel,
  detectAutoHighlights,
  detectLocalAiEnvironment,
  downloadAndInstallLocalOnnxModel,
  explainTextOffline,
  generateAiNotes,
  generateIntelligentSummary,
  importLocalOnnxModelFile,
  loadSavedNotesForDoc,
  removeLocalOnnxModel,
  saveNotesForDoc,
  type AutoHighlightResult,
  type ExplainMode,
  type HighlightCategoryKey,
  type LocalModelStatus,
  type NotesMode,
  type StudyNotesResult,
  type SummaryMode,
} from '@/lib/offline-ai-client';

export interface AiPageInput {
  pageNumber: number;
  pdfWidth: number;
  pdfHeight: number;
  imageCount?: number;
  runs: Array<{
    id: string;
    text: string;
    xPdf: number;
    yPdf: number;
    widthPdf: number;
    heightPdf: number;
    textTopRatio?: number;
    fontSizePdf: number;
    bold?: boolean;
    italic?: boolean;
  }>;
}

export interface ClickedAiHighlight {
  id: string;
  pageNumber: number;
  aiLabel?: string;
  aiReason?: string;
  sourceText?: string;
  color?: string;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  mode?: string;
  citations?: Array<{ pageNumber: number; yRatio: number; text: string }>;
}

interface AiAssistantPanelProps {
  open: boolean;
  onClose: () => void;
  documentText: string;
  pagesData: AiPageInput[];
  docTitle: string;
  activePage: number;
  selectedPdfText: string;
  clickedHighlight: ClickedAiHighlight | null;
  aiHighlightCount: number;
  onApplyAiHighlights: (items: AutoHighlightResult[]) => void;
  onRemoveAiHighlights: () => void;
  onNavigateToPage: (pageNumber: number, yRatio?: number) => void;
  onConsumeQuota?: (tool: string) => Promise<boolean>;
}

type AiTab = 'chat' | 'notes' | 'summary' | 'highlights' | 'explain';

export default function AiAssistantPanel({
  open,
  onClose,
  pagesData,
  docTitle,
  activePage,
  selectedPdfText,
  clickedHighlight,
  aiHighlightCount,
  onApplyAiHighlights,
  onRemoveAiHighlights,
  onNavigateToPage,
}: AiAssistantPanelProps) {
  const { isOnline, isAdminOfflineUnlocked, offlineBlocked } = useOfflineAccessGuard();
  const [activeTab, setActiveTab] = useState<AiTab>('chat');
  const [showModelManager, setShowModelManager] = useState(false);
  const [modelStatus, setModelStatus] = useState<LocalModelStatus>({
    coreEngineReady: true,
    onnxRuntimeBundled: false,
    installedModelName: null,
    installedSizeMb: 0,
    installedSource: null,
    online: false,
  });
  const [modelProgress, setModelProgress] = useState<string | null>(null);
  const onnxFileInputRef = useRef<HTMLInputElement | null>(null);

  // Build structural + semantic model 100% locally whenever pages change
  const docModel = useMemo(() => buildDocumentModel(pagesData), [pagesData]);

  // Chat state
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text: 'PDFsphere AI Assistant ready. Free unlimited AI notes, summaries, highlights, explanations & TOC while online (Admin offline pass supported via Admin App).',
    },
  ]);

  // Notes state
  const [notesMode, setNotesMode] = useState<NotesMode>('chapters');
  const [notesData, setNotesData] = useState<StudyNotesResult | null>(null);
  const [newBulletDraft, setNewBulletDraft] = useState('');

  // Summary state
  const [summaryMode, setSummaryMode] = useState<SummaryMode>('entire');
  const [summaryPageNum, setSummaryPageNum] = useState(activePage);
  const [summaryCustomText, setSummaryCustomText] = useState('');
  const [summaryOutput, setSummaryOutput] = useState<string>('');

  // Highlights state
  const [hlEnabled, setHlEnabled] = useState<Record<HighlightCategoryKey, boolean>>({
    concepts: true,
    definitions: true,
    facts: true,
    stats: true,
    formulas: true,
  });
  const [hlColors, setHlColors] = useState<Record<HighlightCategoryKey, string>>({
    concepts: DEFAULT_HIGHLIGHT_CATEGORIES.concepts.color,
    definitions: DEFAULT_HIGHLIGHT_CATEGORIES.definitions.color,
    facts: DEFAULT_HIGHLIGHT_CATEGORIES.facts.color,
    stats: DEFAULT_HIGHLIGHT_CATEGORIES.stats.color,
    formulas: DEFAULT_HIGHLIGHT_CATEGORIES.formulas.color,
  });

  // Explain & Navigation state
  const [explainInput, setExplainInput] = useState('');
  const [explainLang, setExplainLang] = useState('Hindi');
  const [explainOutput, setExplainOutput] = useState<string>('');
  const [structureFilter, setStructureFilter] = useState<'chapters' | 'topics' | 'tables' | 'figures' | 'definitions' | 'formulas'>('chapters');

  useEffect(() => {
    void detectLocalAiEnvironment().then(setModelStatus);
  }, [open]);

  useEffect(() => {
    setSummaryPageNum(activePage);
  }, [activePage]);

  useEffect(() => {
    if (selectedPdfText && selectedPdfText.trim().length > 2) {
      setExplainInput(selectedPdfText.trim());
      setSummaryCustomText(selectedPdfText.trim());
    }
  }, [selectedPdfText]);

  useEffect(() => {
    if (clickedHighlight) {
      setActiveTab('highlights');
      if (clickedHighlight.sourceText) {
        setExplainInput(clickedHighlight.sourceText);
      }
    }
  }, [clickedHighlight]);

  useEffect(() => {
    const saved = loadSavedNotesForDoc(docTitle);
    if (saved) setNotesData(saved);
    else setNotesData(null);
  }, [docTitle]);

  if (!open) return null;

  const downloadTextFile = (content: string, ext: 'md' | 'txt') => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${docTitle.replace(/\.pdf$/i, '')}_notes.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleChatAsk = (promptText: string, preset?: 'contacts' | 'invoices' | 'summary') => {
    if (!docModel.sentences.length) {
      setMessages((prev) => [...prev, { role: 'assistant', text: 'Open a PDF with readable text (or run Offline OCR) first.' }]);
      return;
    }
    setMessages((prev) => [...prev, { role: 'user', text: promptText }]);
    if (preset === 'summary') {
      const sum = generateIntelligentSummary(docModel, { mode: 'entire' });
      setMessages((prev) => [...prev, { role: 'assistant', text: sum.summaryText, mode: 'offline-local-nlp' }]);
      return;
    }
    const qa = answerDocumentQuestionOffline(docModel, preset === 'contacts' ? 'email phone contact' : preset === 'invoices' ? 'total invoice amount due date' : promptText);
    let reply = qa.answer;
    if (preset === 'contacts') {
      reply = `Offline Contacts Extraction:\n• Emails: ${qa.extracted.emails.join(', ') || 'None'}\n• Phones: ${qa.extracted.phones.join(', ') || 'None'}\n• Links: ${qa.extracted.urls.join(', ') || 'None'}`;
    } else if (preset === 'invoices') {
      reply = `Offline Financial Extraction:\n• Amounts: ${qa.extracted.amounts.join(', ') || 'None'}\n• Dates: ${qa.extracted.dates.join(', ') || 'None'}`;
    }
    setMessages((prev) => [...prev, { role: 'assistant', text: reply, mode: qa.mode, citations: qa.citations }]);
  };

  const handleGenerateNotes = (targetMode = notesMode) => {
    const generated = generateAiNotes(docModel, { mode: targetMode });
    setNotesData(generated);
    saveNotesForDoc(docTitle, generated);
  };

  const updateBulletText = (secId: string, bulletId: string, nextText: string) => {
    if (!notesData) return;
    const nextSections = notesData.sections.map((s) =>
      s.id !== secId ? s : { ...s, bullets: s.bullets.map((b) => (b.id === bulletId ? { ...b, text: nextText } : b)) },
    );
    const rebuiltMd = rebuildNotesMarkdown(notesData.mode, nextSections);
    const updated = { ...notesData, sections: nextSections, markdownText: rebuiltMd };
    setNotesData(updated);
    saveNotesForDoc(docTitle, updated);
  };

  const deleteBullet = (secId: string, bulletId: string) => {
    if (!notesData) return;
    const nextSections = notesData.sections
      .map((s) => (s.id !== secId ? s : { ...s, bullets: s.bullets.filter((b) => b.id !== bulletId) }))
      .filter((s) => s.bullets.length > 0);
    const updated = { ...notesData, sections: nextSections, markdownText: rebuildNotesMarkdown(notesData.mode, nextSections) };
    setNotesData(updated);
    saveNotesForDoc(docTitle, updated);
  };

  const addCustomBullet = () => {
    const txt = newBulletDraft.trim();
    if (!txt) return;
    setNewBulletDraft('');
    const baseNotes = notesData || generateAiNotes(docModel, { mode: notesMode });
    const nextSections =
      baseNotes.sections.length > 0
        ? baseNotes.sections.map((s, idx) =>
            idx === 0
              ? {
                  ...s,
                  bullets: [
                    ...s.bullets,
                    { id: `custom_${Date.now()}`, text: `${txt} [Page ${activePage}]`, category: 'custom', pageNumber: activePage, sourceQuote: '' },
                  ],
                }
              : s,
          )
        : [
            {
              id: 'sec_custom',
              title: 'My Study Notes',
              pageRange: `Page ${activePage}`,
              pageNumber: activePage,
              bullets: [{ id: `custom_${Date.now()}`, text: `${txt} [Page ${activePage}]`, category: 'custom', pageNumber: activePage, sourceQuote: '' }],
            },
          ];
    const updated = { ...baseNotes, sections: nextSections, markdownText: rebuildNotesMarkdown(baseNotes.mode, nextSections) };
    setNotesData(updated);
    saveNotesForDoc(docTitle, updated);
  };

  const handleRunSummary = (targetMode = summaryMode) => {
    const res = generateIntelligentSummary(docModel, {
      mode: targetMode,
      targetPage: summaryPageNum,
      selectedText: summaryCustomText || selectedPdfText,
    });
    setSummaryOutput(res.summaryText);
  };

  const handleRunAutoHighlights = () => {
    const items = detectAutoHighlights(docModel, {
      categories: hlEnabled,
      colors: hlColors,
    });
    onApplyAiHighlights(items);
  };

  const handleExplainLine = (mode: ExplainMode) => {
    const target = explainInput.trim() || selectedPdfText.trim();
    const res = explainTextOffline(docModel, target, mode, {
      targetLanguage: explainLang,
      pageNumber: activePage,
    });
    setExplainOutput(res.formattedText);
  };

  const activeStructureItems = docModel.structure[structureFilter] || [];

  return (
    <aside
      data-testid="ai-assistant-panel"
      className="w-full md:w-[440px] bg-white border-l border-slate-200 flex flex-col h-full shrink-0 shadow-2xl z-30"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <Bot className="w-4 h-4 text-violet-400 shrink-0" />
          <div className="min-w-0">
            <div className="font-bold text-sm truncate">PDFsphere AI Assistant</div>
            <div className="text-[10px] text-emerald-300 font-semibold flex items-center gap-1">
              <WifiOff className="w-3 h-3" />{' '}
              {!isOnline
                ? isAdminOfflineUnlocked
                  ? `Admin Offline Unlocked (${ADMIN_EMAIL})`
                  : 'Offline Locked (2-Month Update)'
                : 'Free Online • Local Privacy Engine'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowModelManager((v) => !v)}
            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-sky-300 inline-flex items-center gap-1 cursor-pointer"
          >
            <HardDrive className="w-3 h-3" />
            Models
          </button>
          <button onClick={onClose} aria-label="Close AI Panel" className="p-1 hover:bg-slate-800 rounded cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Offline Lock Gate inside AI Panel for Free Users */}
      {offlineBlocked ? (
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center space-y-4 bg-slate-50">
          <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center font-black">
            <WifiOff className="w-6 h-6" />
          </div>
          <div className="font-black text-base text-slate-900">Offline Mode Locked (2-Month Release)</div>
          <p className="text-xs text-slate-600 leading-relaxed max-w-xs">{OFFLINE_LOCK_MESSAGE}</p>
          <Link
            href="/admin"
            className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
          >
            Admin App Login
          </Link>
        </div>
      ) : (
        <>
          {/* Offline Engine & ONNX Model Status Drawer */}
      {showModelManager && (
        <div className="p-3 bg-slate-950 text-slate-100 border-b border-slate-800 text-xs space-y-2">
          <div className="flex items-center justify-between font-bold text-[11px]">
            <span className="text-emerald-400 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Built-in Local Engine: Ready
            </span>
            <span className={modelStatus.onnxRuntimeBundled ? 'text-sky-300' : 'text-amber-300'}>
              ONNX Runtime WASM: {modelStatus.onnxRuntimeBundled ? 'Bundled' : 'Not detected'}
            </span>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold">Local ONNX Neural Model:</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${modelStatus.installedModelName ? 'bg-emerald-900 text-emerald-200' : 'bg-slate-800 text-slate-300'}`}>
                {modelStatus.installedModelName ? `Installed (${modelStatus.installedSizeMb} MB)` : 'Not Installed (Optional)'}
              </span>
            </div>
            {modelProgress && <div className="text-[11px] text-sky-300">{modelProgress}</div>}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={!modelStatus.online}
                onClick={async () => {
                  try {
                    const st = await downloadAndInstallLocalOnnxModel(setModelProgress);
                    setModelStatus(st);
                  } catch (e) {
                    setModelProgress(`Error: ${(e as Error).message}`);
                  }
                }}
                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" /> {modelStatus.online ? 'Download MiniLM ONNX (~23 MB)' : 'Internet Needed to Download'}
              </button>
              <button
                type="button"
                onClick={() => onnxFileInputRef.current?.click()}
                className="px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3" /> Load .onnx From Disk
              </button>
              {modelStatus.installedModelName && (
                <button
                  type="button"
                  onClick={async () => {
                    const st = await removeLocalOnnxModel();
                    setModelStatus(st);
                    setModelProgress('Removed local ONNX model.');
                  }}
                  className="px-2 py-1 rounded bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  Remove
                </button>
              )}
              <input
                ref={onnxFileInputRef}
                type="file"
                accept=".onnx"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    setModelProgress(`Installing ${f.name} locally...`);
                    const st = await importLocalOnnxModelFile(f);
                    setModelStatus(st);
                    setModelProgress(`Installed ${f.name} locally for offline inference.`);
                  } catch (err) {
                    setModelProgress(`Load failed: ${(err as Error).message}`);
                  }
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* 5 Feature Tabs */}
      <div className="grid grid-cols-5 border-b border-slate-200 bg-slate-100 text-[11px] font-bold">
        {[
          { id: 'chat', label: 'Ask AI', icon: Bot },
          { id: 'notes', label: 'Notes', icon: BookOpen },
          { id: 'summary', label: 'Summary', icon: Sparkles },
          { id: 'highlights', label: 'Highlight', icon: Highlighter },
          { id: 'explain', label: 'Explain & TOC', icon: Lightbulb },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as AiTab)}
              className={`py-2 px-1 flex flex-col items-center gap-0.5 cursor-pointer border-b-2 transition-colors ${
                active ? 'border-violet-600 bg-white text-violet-700' : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ASK AI & Q&A */}
      {activeTab === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 border-b border-slate-100 flex flex-wrap gap-1.5 bg-slate-50">
            <button
              onClick={() => handleChatAsk('Summarize entire document', 'summary')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-100 hover:bg-violet-200 text-violet-800 text-xs font-bold cursor-pointer"
            >
              <Sparkles className="w-3 h-3" /> Quick Summary
            </button>
            <button
              onClick={() => handleChatAsk('Extract contacts and links', 'contacts')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-100 hover:bg-cyan-200 text-cyan-800 text-xs font-bold cursor-pointer"
            >
              <UserCheck className="w-3 h-3" /> Contacts
            </button>
            <button
              onClick={() => handleChatAsk('Extract amounts & dates', 'invoices')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-xs font-bold cursor-pointer"
            >
              <FileSpreadsheet className="w-3 h-3" /> Amounts & Dates
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-slate-50/40">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`p-3 rounded-xl text-xs whitespace-pre-wrap leading-relaxed ${
                  m.role === 'user' ? 'bg-blue-600 text-white ml-8' : 'bg-white border border-slate-200 text-slate-800 mr-2 shadow-xs'
                }`}
              >
                <div>{m.text}</div>
                {m.citations && m.citations.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {m.citations.map((c, ci) => (
                      <button
                        key={ci}
                        type="button"
                        onClick={() => onNavigateToPage(c.pageNumber, c.yRatio)}
                        className="px-2 py-0.5 rounded bg-violet-50 hover:bg-violet-100 border border-violet-200 text-[10px] font-bold text-violet-700 cursor-pointer"
                      >
                        Jump to Page {c.pageNumber}
                      </button>
                    ))}
                  </div>
                )}
                {m.mode && <div className="text-[10px] opacity-60 mt-1">Engine: {m.mode}</div>}
              </div>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!question.trim()) return;
              const q = question.trim();
              setQuestion('');
              handleChatAsk(q);
            }}
            className="p-3 border-t border-slate-200 flex gap-2 bg-white"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask anything grounded in this PDF..."
              className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            <button type="submit" className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white cursor-pointer">
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: AI-GENERATED STUDY NOTES (EDITABLE, COPYABLE, EXPORTABLE) */}
      {activeTab === 'notes' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-3 border-b border-slate-200 bg-slate-50 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'chapters', label: 'Chapters' },
                { id: 'topics', label: 'Topics' },
                { id: 'concepts', label: 'Concepts & Defs' },
                { id: 'facts-formulas', label: 'Facts/Stats/Formulas' },
                { id: 'revision', label: 'Short Revision' },
                { id: 'detailed', label: 'Detailed Notes' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setNotesMode(m.id as NotesMode);
                    handleGenerateNotes(m.id as NotesMode);
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    notesMode === m.id ? 'bg-violet-600 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleGenerateNotes(notesMode)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Generate Notes
              </button>
              {notesData && (
                <>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(notesData.markdownText)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile(notesData.markdownText, 'md')}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> .MD
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile(notesData.markdownText.replace(/[#*`]/g, ''), 'txt')}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> .TXT
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {!notesData ? (
              <div className="text-xs text-slate-500 p-4 text-center border border-dashed rounded-xl">
                Choose a note format above and click <strong>Generate Notes</strong> to create editable study notes with page references completely offline.
              </div>
            ) : (
              notesData.sections.map((sec) => (
                <div key={sec.id} className="border border-slate-200 rounded-xl p-3 bg-white space-y-2 shadow-xs">
                  <div className="flex items-center justify-between border-b pb-1.5">
                    <h4 className="font-extrabold text-xs text-slate-900">{sec.title}</h4>
                    <button
                      type="button"
                      onClick={() => onNavigateToPage(sec.pageNumber)}
                      className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      {sec.pageRange}
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {sec.bullets.map((b) => (
                      <div key={b.id} className="flex items-start gap-1.5 group">
                        <textarea
                          rows={2}
                          value={b.text}
                          onChange={(e) => updateBulletText(sec.id, b.id, e.target.value)}
                          className="flex-1 text-xs p-1.5 border border-slate-200 rounded-lg bg-slate-50 focus:bg-white outline-none resize-y"
                        />
                        <div className="flex flex-col gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onNavigateToPage(b.pageNumber)}
                            title={`Jump to Page ${b.pageNumber}`}
                            className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-blue-100 text-[10px] font-bold text-slate-700 cursor-pointer"
                          >
                            P{b.pageNumber}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteBullet(sec.id, b.id)}
                            title="Delete note"
                            className="p-1 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-2.5 border-t bg-slate-50 flex gap-1.5">
            <input
              value={newBulletDraft}
              onChange={(e) => setNewBulletDraft(e.target.value)}
              placeholder={`Add note for Page ${activePage}...`}
              className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            />
            <button
              type="button"
              onClick={addCustomBullet}
              className="px-2.5 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: INTELLIGENT SUMMARIZER (8 MODES) */}
      {activeTab === 'summary' && (
        <div className="flex-1 flex flex-col min-h-0 p-3 space-y-3 overflow-y-auto">
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'entire', label: 'Entire PDF' },
                { id: 'chapters', label: 'Chapter-wise' },
                { id: 'page', label: 'Selected Page' },
                { id: 'selected-text', label: 'Selected Text' },
                { id: 'topics', label: 'Topic-wise' },
                { id: 'executive', label: '1-Page Executive' },
                { id: 'revision', label: 'Quick Revision' },
                { id: 'detailed', label: 'Detailed Explain' },
              ] as Array<{ id: SummaryMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setSummaryMode(opt.id);
                  handleRunSummary(opt.id);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold text-left cursor-pointer ${
                  summaryMode === opt.id ? 'bg-violet-600 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {summaryMode === 'page' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold">Page #</span>
              <input
                type="number"
                min={1}
                max={Math.max(1, docModel.stats.pageCount)}
                value={summaryPageNum}
                onChange={(e) => setSummaryPageNum(Number(e.target.value) || 1)}
                className="w-20 px-2 py-1 border rounded"
              />
              <button type="button" onClick={() => handleRunSummary('page')} className="px-3 py-1 rounded bg-slate-900 text-white font-bold cursor-pointer">
                Summarize Page
              </button>
            </div>
          )}

          {summaryMode === 'selected-text' && (
            <div className="space-y-1.5">
              <textarea
                rows={3}
                value={summaryCustomText}
                onChange={(e) => setSummaryCustomText(e.target.value)}
                placeholder="Highlight text on PDF or paste excerpt here..."
                className="w-full p-2 text-xs border border-slate-300 rounded-lg"
              />
              <button type="button" onClick={() => handleRunSummary('selected-text')} className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-bold cursor-pointer">
                Summarize Excerpt
              </button>
            </div>
          )}

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => handleRunSummary(summaryMode)}
              className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <ListChecks className="w-3.5 h-3.5" /> Generate Summary
            </button>
            {summaryOutput && (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(summaryOutput)}
                  className="px-2.5 py-1 rounded border text-xs font-bold cursor-pointer"
                >
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile(summaryOutput, 'txt')}
                  className="px-2.5 py-1 rounded bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Export
                </button>
              </div>
            )}
          </div>

          <textarea
            readOnly
            rows={12}
            value={summaryOutput || 'Click "Generate Summary" above to synthesize non-repetitive, page-cited points in simple English cleanly offline.'}
            className="w-full flex-1 p-3 text-xs border border-slate-200 rounded-xl bg-slate-50 leading-relaxed resize-none"
          />
        </div>
      )}

      {/* TAB 4: AUTOMATIC IMPORTANT LINE HIGHLIGHTER */}
      {activeTab === 'highlights' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="font-extrabold text-slate-900">Highlight Categories & Custom Colors</div>
            {(Object.keys(DEFAULT_HIGHLIGHT_CATEGORIES) as HighlightCategoryKey[]).map((key) => {
              const def = DEFAULT_HIGHLIGHT_CATEGORIES[key];
              return (
                <div key={key} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                  <label className="flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hlEnabled[key]}
                      onChange={(e) => setHlEnabled((prev) => ({ ...prev, [key]: e.target.checked }))}
                    />
                    <span>{def.label}</span>
                  </label>
                  <input
                    type="color"
                    value={hlColors[key]}
                    onChange={(e) => setHlColors((prev) => ({ ...prev, [key]: e.target.value }))}
                    className="w-7 h-6 rounded border-0 cursor-pointer"
                  />
                </div>
              );
            })}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleRunAutoHighlights}
                className="flex-1 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Highlighter className="w-3.5 h-3.5" /> Auto-Highlight PDF
              </button>
              <button
                type="button"
                onClick={onRemoveAiHighlights}
                disabled={aiHighlightCount === 0}
                className="px-3 py-2 rounded-lg bg-rose-600 disabled:opacity-40 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear ({aiHighlightCount})
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Highlights map onto actual PDF coordinates and save permanently when you click <strong>Save PDF</strong>. Click any highlighted sentence on the page to inspect its explanation below.
            </p>
          </div>

          {clickedHighlight && (
            <div className="p-3 rounded-xl border-2 border-amber-300 bg-amber-50/70 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-900">{clickedHighlight.aiLabel || 'AI Highlight'} • Page {clickedHighlight.pageNumber}</span>
                <span className="w-4 h-4 rounded-full border" style={{ backgroundColor: clickedHighlight.color || '#fde047' }} />
              </div>
              {clickedHighlight.sourceText && (
                <div className="p-2 rounded bg-white border border-amber-200 italic text-slate-800">
                  &ldquo;{clickedHighlight.sourceText}&rdquo;
                </div>
              )}
              {clickedHighlight.aiReason && (
                <div className="text-slate-700 font-semibold">{clickedHighlight.aiReason}</div>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('explain');
                  handleExplainLine('simple');
                }}
                className="px-3 py-1 rounded bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
              >
                Understand This Highlight in Simple English
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: AI EXPLANATION (8 MODES) + INTERACTIVE CHAPTER / TOPIC / TABLE / FIGURE NAVIGATOR */}
      {activeTab === 'explain' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
          {/* Line Explainer */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
              <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
              Understand Any Line (Select on PDF or Paste)
            </div>
            <textarea
              rows={2}
              value={explainInput}
              onChange={(e) => setExplainInput(e.target.value)}
              placeholder="Select text on any PDF page or type a line/concept here..."
              className="w-full p-2 border border-slate-300 rounded-lg bg-white text-xs"
            />
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'simple', label: 'Simple English' },
                  { id: 'detailed', label: 'Detailed' },
                  { id: 'practical', label: 'Practical Example' },
                  { id: 'beginner', label: 'Beginner Friendly' },
                  { id: 'real-world', label: 'Real-World Example' },
                  { id: 'terminology', label: 'Technical Terms' },
                  { id: 'revision-points', label: 'Revision Points' },
                ] as Array<{ id: ExplainMode; label: string }>
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => handleExplainLine(b.id)}
                  className="px-2 py-1 rounded bg-white border border-slate-300 hover:border-violet-500 hover:bg-violet-50 font-semibold text-[11px] cursor-pointer"
                >
                  {b.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={explainLang}
                onChange={(e) => setExplainLang(e.target.value)}
                className="px-2 py-1 border border-slate-300 rounded bg-white text-xs font-semibold"
              >
                {['Hindi', 'Spanish', 'French', 'German', 'Portuguese', 'Arabic'].map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleExplainLine('translate')}
                className="px-2.5 py-1 rounded bg-violet-600 text-white font-bold text-[11px] cursor-pointer"
              >
                Translate Offline
              </button>
            </div>
            {explainOutput && (
              <pre className="whitespace-pre-wrap font-sans text-xs p-2.5 rounded-lg bg-white border border-violet-200 text-slate-800 max-h-48 overflow-y-auto leading-relaxed">
                {explainOutput}
              </pre>
            )}
          </div>

          {/* Interactive Document Structure Navigator */}
          <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
            <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-blue-600" />
              Detected Document Structure Navigator
            </div>
            <div className="flex flex-wrap gap-1">
              {[
                { id: 'chapters', label: `Chapters (${docModel.structure.chapters.length})` },
                { id: 'topics', label: `Topics (${docModel.structure.topics.length})` },
                { id: 'tables', label: `Tables (${docModel.structure.tables.length})` },
                { id: 'figures', label: `Diagrams (${docModel.structure.figures.length})` },
                { id: 'definitions', label: `Defs (${docModel.structure.definitions.length})` },
                { id: 'formulas', label: `Formulas (${docModel.structure.formulas.length})` },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStructureFilter(st.id as typeof structureFilter)}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                    structureFilter === st.id ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            <div className="space-y-1 max-h-56 overflow-y-auto">
              {activeStructureItems.length === 0 ? (
                <div className="text-[11px] text-slate-400 italic py-2">No items detected in this category on loaded PDF.</div>
              ) : (
                activeStructureItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigateToPage(item.startPage || item.pageNumber || 1, item.yRatio)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg border border-slate-100 hover:border-blue-300 hover:bg-blue-50 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="font-semibold text-slate-800 truncate">
                      {item.title || item.definition || item.text}
                    </span>
                    <span className="text-[10px] font-bold text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded shrink-0">
                      P{item.startPage || item.pageNumber}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </aside>
  );
}

function rebuildNotesMarkdown(mode: NotesMode, sections: StudyNotesResult['sections']): string {
  const lines = [`# PDFsphere Study Notes (${mode})`];
  for (const sec of sections) {
    lines.push(`\n## ${sec.title} (${sec.pageRange})`);
    for (const b of sec.bullets) {
      lines.push(`- ${b.text}`);
    }
  }
  return lines.join('\n');
}
