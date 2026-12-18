'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Bookmark,
  Bot,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Crop,
  Download,
  Eraser,
  FileCheck2,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Layers,
  LayoutGrid,
  Link2,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  PenTool,
  Presentation,
  RotateCw,
  ScanText,
  Scissors,
  Search,
  Shapes,
  ShieldCheck,
  Sparkles,
  SplitSquareHorizontal,
  Stamp,
  Tag,
  Type,
  Unlock,
  Wand2,
  Wrench,
  Zap,
} from 'lucide-react';
import { PDF_TOOLS, TOOL_CATEGORIES, type PdfToolDef, type ToolCategory } from '@/lib/tools-catalog';
import { APP_DOWNLOAD_CATALOG, downloadAppPackage, type AppDownloadMeta } from '@/lib/app-downloads';

const TOOL_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'alternate-mix': ArrowRightLeft,
  merge: Layers,
  organize: LayoutGrid,
  'extract-pages': FileText,
  'split-pages': Scissors,
  split: Scissors,
  'split-bookmarks': Bookmark,
  'split-half': SplitSquareHorizontal,
  'split-size': Minimize2,
  'split-text': Type,
  reader: FileCheck2,
  'edit-text': Type,
  'add-text': Wand2,
  'add-link': Link2,
  'add-shape': Shapes,
  'add-image': FileImage,
  'edit-image': FileImage,
  sign: PenTool,
  'create-forms': CheckSquare,
  'remove-pages': Scissors,
  compress: Zap,
  deskew: RotateCw,
  ocr: ScanText,
  protect: Lock,
  unlock: Unlock,
  'verify-signature': ShieldCheck,
  watermark: Sparkles,
  flatten: Layers,
  redact: Lock,
  'pdf-to-excel': FileSpreadsheet,
  'pdf-to-jpg': FileImage,
  'pdf-to-ppt': Presentation,
  'pdf-to-txt': FileCode2,
  'pdf-to-word': FileText,
  'html-to-pdf': FileCode2,
  'jpg-to-pdf': FileImage,
  'word-to-pdf': FileText,
  bates: Stamp,
  bookmarks: Bookmark,
  crop: Crop,
  resize: Maximize2,
  'page-numbers': Layers,
  rotate: RotateCw,
  rename: Tag,
  repair: Wrench,
  'remove-annotations': Eraser,
  'ai-assistant': Bot,
  'extract-contacts': FileSpreadsheet,
};

const FAQS = [
  {
    q: 'Are all PDFsphere tools really free to use?',
    a: 'Yes! When connected to the internet, every PDFsphere tool—editing text & images, OCR scanning, PDF conversion, digital signature verification, organizing, and AI Assistant—is 100% free with zero daily limits.',
  },
  {
    q: 'Can free users use PDFsphere completely offline right now?',
    a: 'Public offline mode is currently locked for free users and is scheduled to arrive in our upcoming 2-month offline release across Web, Windows Desktop, Mac, Android, and iPhone. Authorized Admin can unlock offline access immediately using the Admin App option.',
  },
  {
    q: 'Does Edit Text shift surrounding words or change the original font?',
    a: 'No. Edit Text runs strict in-place line replacement that samples the original PDF font weight, italic style, size, and color—patching behind only the edited run and leaving all neighboring paragraphs untouched.',
  },
  {
    q: 'Which platforms will PDFsphere support?',
    a: 'PDFsphere runs online in any modern browser and is expanding with unified PDFsphere Desktop (Windows), Mac, Android, and iPhone apps powered by the same high-fidelity PDF engine.',
  },
];

export default function LandingClient() {
  const [selectedCategory, setSelectedCategory] = useState<'All' | ToolCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [downloadNotice, setDownloadNotice] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const handleDownloadApp = async (item: AppDownloadMeta) => {
    if (downloadingId) return;
    setDownloadingId(item.id);
    setDownloadNotice(item.note);
    try {
      const bytes = await downloadAppPackage(item, (pct, rec, tot) => {
        const recMb = (rec / (1024 * 1024)).toFixed(1);
        const totMb = tot > 0 ? ` / ${(tot / (1024 * 1024)).toFixed(1)} MB` : ' MB';
        setDownloadNotice(`Downloading ${item.filename}: ${pct !== null ? `${pct}% ` : ''}(${recMb}${totMb})...`);
      });
      const finalMb = (bytes / (1024 * 1024)).toFixed(1);
      setDownloadNotice(`Download ready: ${item.filename} (${finalMb} MB) saved to your downloads folder.`);
    } catch (err) {
      setDownloadNotice(err instanceof Error ? err.message : `Could not download ${item.filename}`);
    } finally {
      setDownloadingId(null);
    }
  };

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return PDF_TOOLS.filter((tool: PdfToolDef) => {
      const catOk = selectedCategory === 'All' || tool.category === selectedCategory;
      const textOk =
        !q ||
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q);
      return catOk && textOk;
    });
  }, [selectedCategory, searchQuery]);

  return (
    <main className="bg-slate-50 text-slate-900">
      {/* HERO */}
      <section className="relative overflow-hidden bg-gradient-to-b from-white via-slate-50 to-slate-100 border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 py-16 md:py-22 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Next-generation PDF platform • {PDF_TOOLS.length} Free Online Tools</span>
            </div>

            <h1 className="text-4xl md:text-5xl lg:text-6xl font-black tracking-tight text-slate-900 leading-[1.08]">
              Next-generation{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-red-600 via-rose-600 to-slate-900">
                PDF platform.
              </span>
            </h1>

            <p className="text-lg text-slate-600 max-w-2xl leading-relaxed">
              Use every PDFsphere tool <strong>100% free online</strong> — read vector PDFs cleanly, edit existing text &amp; images in place preserving exact layout, run OCR on scans, sign &amp; audit cryptographic signatures, or use the smart PDF AI Assistant. Free offline access arrives in 2 months (Admin offline access available now).
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/workspace"
                className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white font-bold px-6 py-3.5 rounded-xl shadow-md hover:shadow-lg transition-all"
              >
                <span>Open PDF Workspace Free</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#desktop-download"
                className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold px-5 py-3.5 rounded-xl shadow-sm transition-all"
              >
                <Monitor className="w-4 h-4 text-sky-400" />
                <span>Desktop, Mac &amp; Mobile Apps</span>
              </a>
              <Link
                href="/admin"
                className="inline-flex items-center gap-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold px-5 py-3.5 rounded-xl transition-all"
              >
                <ShieldCheck className="w-4 h-4 text-red-600" />
                <span>Admin App</span>
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-2 text-xs font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Every PDF Tool 100% Free Online
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-amber-600" />
                Free Offline Release in 2 Months
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-red-600" />
                Admin Offline Access Enabled
              </span>
            </div>
          </div>

          {/* Right Quick Action Card featuring Uploaded PDFsphere Image */}
          <div className="lg:col-span-5">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-xl p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4 gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src="/pdfsphere-logo.png"
                    alt="PDFsphere — Next-generation PDF platform"
                    className="h-10 w-auto object-contain"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900 truncate">Instant Online Studio</p>
                    <p className="text-[11px] text-slate-500 truncate">Next-generation PDF platform</p>
                  </div>
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                  100% Free Online
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {[
                  { id: 'edit-text', label: 'Edit Existing Text', sub: 'In-place & style match', color: 'border-red-200 bg-red-50/70 text-red-700' },
                  { id: 'ocr', label: 'OCR Text Scanner', sub: 'Extract scanned pages', color: 'border-emerald-200 bg-emerald-50/70 text-emerald-700' },
                  { id: 'pdf-to-word', label: 'PDF to Word (.doc)', sub: 'Structured export', color: 'border-blue-200 bg-blue-50/70 text-blue-700' },
                  { id: 'verify-signature', label: 'Verify Signatures', sub: 'Cryptographic /ByteRange', color: 'border-purple-200 bg-purple-50/70 text-purple-700' },
                  { id: 'merge', label: 'Merge & Split PDF', sub: 'Reorder & combine', color: 'border-amber-200 bg-amber-50/70 text-amber-800' },
                  { id: 'ai-assistant', label: 'PDFsphere AI Assistant', sub: 'Notes, summaries & highlights', color: 'border-violet-200 bg-violet-50/70 text-violet-700' },
                ].map((item) => (
                  <Link
                    key={item.id}
                    href={`/workspace?tool=${item.id}`}
                    className={`p-3 rounded-xl border ${item.color} hover:scale-[1.02] transition-transform block`}
                  >
                    <div className="text-xs font-extrabold">{item.label}</div>
                    <div className="text-[11px] opacity-80 mt-0.5">{item.sub}</div>
                  </Link>
                ))}
              </div>

              <Link
                href="/workspace"
                className="w-full py-3 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <span>Drop a PDF in Workspace</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ALL 28 TOOLS GRID */}
      <section id="tools" className="max-w-7xl mx-auto px-4 py-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="text-3xl font-black text-slate-900">All {PDF_TOOLS.length} PDF Tools</h2>
            <p className="text-slate-600 mt-1 text-sm">
              Every essential document tool organized cleanly by workflow. Click any tool to open it immediately.
            </p>
          </div>
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tools (e.g. OCR, Word, Sign)..."
              className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-2 mb-8">
          <button
            onClick={() => setSelectedCategory('All')}
            className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
              selectedCategory === 'All'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            All Tools ({PDF_TOOLS.length})
          </button>
          {TOOL_CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-red-600 text-white'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {filteredTools.map((tool) => {
            const Icon = TOOL_ICONS[tool.id] || FileText;
            return (
              <Link
                key={tool.id}
                href={`/workspace?tool=${tool.id}`}
                className="group bg-white border border-slate-200 hover:border-blue-400 rounded-2xl p-5 shadow-xs hover:shadow-lg transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className={`w-10 h-10 rounded-xl ${tool.accent} text-white flex items-center justify-center shadow-sm group-hover:scale-110 transition-transform`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    {tool.badge && (
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {tool.badge}
                      </span>
                    )}
                  </div>
                  <h3 className="font-extrabold text-slate-900 text-base group-hover:text-blue-600 transition-colors">
                    {tool.name}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    {tool.description}
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold text-slate-400 group-hover:text-blue-600">
                  <span>{tool.category}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="bg-white border-y border-slate-200 py-16">
        <div className="max-w-7xl mx-auto px-4">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-3xl font-black text-slate-900">Engineered Against Every PDF Pain Point</h2>
            <p className="text-slate-600 mt-2 text-sm">
              Built from scratch so editing never corrupts fonts, overlapping text never leaks garbage glyphs, and signatures are genuinely inspected.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-red-600 text-white flex items-center justify-center">
                <Type className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900">Strict In-Place Text & Font Match</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Double-click any existing PDF line to edit inline while matching bold, italic, size, and color — without shifting adjacent words. New text boxes support one-click &quot;Copy Nearby Style&quot;.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center">
                <FileImage className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900">MS Word-Style Image Controls</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Insert, mask, or replace embedded PDF images with 8-point resize handles, 90° rotate, flip horizontal/vertical, send backward/forward layers, and wrapping modes.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900">Full-File /ByteRange Audit & OCR</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Verify digital signature dictionaries across the entire binary buffer to flag post-sign tampering, sign via Draw/Type/Upload, and run offline OCR for scanned documents.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* CROSS-PLATFORM & ADMIN APP SHOWCASE */}
      <section id="desktop-download" className="bg-slate-900 text-white py-16">
        <div className="max-w-7xl mx-auto px-4 grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/20 text-red-300 text-xs font-bold border border-red-500/30">
              <Monitor className="w-3.5 h-3.5" />
              Next-generation PDF platform • Multi-Device Suite
            </span>
            <h2 className="text-3xl md:text-4xl font-black leading-tight">
              Built for Web, Desktop, Mac, Android &amp; iPhone Apps
            </h2>
            <p className="text-slate-300 text-sm leading-relaxed max-w-2xl">
              <strong>PDFsphere Desktop &amp; Cross-Platform Suite</strong> delivers crisp Fluent multi-tab PDF reading, in-place word editing, OCR, and AI document intelligence. Public offline mode launches across Desktop, Mac, Android &amp; iPhone in 2 months — while Authorized Admin can log in to use the Admin App offline right now.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-bold">
              {APP_DOWNLOAD_CATALOG.map((appItem) => (
                <button
                  key={appItem.id}
                  type="button"
                  data-download-id={appItem.id}
                  disabled={Boolean(downloadingId)}
                  onClick={() => void handleDownloadApp(appItem)}
                  className="bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-slate-700 hover:border-red-500 rounded-xl px-3 py-2.5 text-center text-slate-200 transition-colors flex flex-col items-center justify-center gap-1 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    <span>{appItem.label}</span>
                  </span>
                  <span className="text-[10px] font-medium text-slate-400">
                    {downloadingId === appItem.id ? 'Downloading...' : appItem.sub}
                  </span>
                </button>
              ))}
            </div>
            {downloadNotice && (
              <div className="text-xs text-emerald-300 bg-emerald-950/60 border border-emerald-700/50 rounded-lg px-3 py-2">
                {downloadNotice}
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <Link
                href="/workspace"
                className="bg-red-600 hover:bg-red-500 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-colors"
              >
                Use Web Tools Free Online
              </Link>
              <Link
                href="/admin"
                className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-colors"
              >
                Open Admin App Option
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5 bg-slate-800 border border-slate-700 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="bg-white rounded-xl px-2.5 py-1">
                <img src="/pdfsphere-logo.png" alt="PDFsphere" className="h-8 w-auto object-contain" />
              </div>
              <div>
                <div className="font-extrabold text-base">PDFsphere Admin &amp; App Core</div>
                <div className="text-xs text-slate-400">Next-generation PDF platform • Multi-OS Ready</div>
              </div>
            </div>
            <ul className="space-y-2 text-xs text-slate-300">
              <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> 100% Free Online Tools with zero daily quotas</li>
              <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" /> Public Offline Access unlocks in our 2-month update</li>
              <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" /> Authorized Admin Login enables full offline mode now</li>
              <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> Unified icon &amp; codebase architecture for Android, Desktop, iPhone &amp; Mac</li>
            </ul>
          </div>
        </div>
      </section>

      {/* FREE ACCESS & OFFLINE ROADMAP */}
      <section id="pricing" className="max-w-7xl mx-auto px-4 py-16">
        <div className="text-center max-w-xl mx-auto mb-12">
          <h2 className="text-3xl font-black text-slate-900">100% Free Online • Offline Roadmap</h2>
          <p className="text-slate-600 text-sm mt-2">
            Use every PDFsphere tool completely free online today. Free offline usage arrives after our 2-month update.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {[
            {
              name: 'PDFsphere Free Online',
              price: 'Free',
              period: 'forever online',
              sub: 'No daily limit across all PDF tools while online',
              features: [
                'All 56 PDF Editing, Conversion & OCR Tools',
                'Unlimited Online Edits, Merges, Splits & Exports',
                'AI Assistant Notes, Summaries, Highlights & Q&A',
                'Zero Daily Caps or Forced Paid Subscriptions',
              ],
              cta: 'Open Free Workspace',
              href: '/workspace',
              highlight: true,
            },
            {
              name: 'Public Offline Release',
              price: '2 Months',
              period: 'upcoming update',
              sub: 'Currently locked for offline free use',
              features: [
                'Offline mode disabled for free users until release',
                'Full Offline Engine coming for Desktop, Mac, Android & iPhone',
                'Connect to internet anytime to use all tools free now',
                'Transparent release countdown across workspace',
              ],
              cta: 'Use Free Online Now',
              href: '/workspace',
              highlight: false,
            },
            {
              name: 'PDFsphere Admin App',
              price: 'Admin',
              period: 'offline unlocked',
              sub: 'Dedicated offline option for Authorized Admin',
              features: [
                'Sign in via Admin App (Email / Mobile / YouTube / LinkedIn)',
                'Full offline access on Desktop & cached Browser',
                '90-Day Signed Offline Admin Pass + License Export',
                'Platform Telemetry, Library & Audit Logs',
              ],
              cta: 'Open Admin App',
              href: '/admin',
              highlight: false,
            },
          ].map((plan) => (
            <div
              key={plan.name}
              className={`rounded-2xl p-6 flex flex-col justify-between ${
                plan.highlight
                  ? 'bg-slate-900 text-white border-2 border-red-500 shadow-2xl'
                  : 'bg-white text-slate-900 border border-slate-200 shadow-xs'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="font-extrabold text-lg">{plan.name}</h3>
                  {plan.highlight && (
                    <span className="text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-red-600 text-white">
                      Active Now
                    </span>
                  )}
                </div>
                <div className="mt-4 flex items-baseline gap-1.5">
                  <span className="text-4xl font-black">{plan.price}</span>
                  <span className={`text-xs ${plan.highlight ? 'text-slate-400' : 'text-slate-500'}`}>/ {plan.period}</span>
                </div>
                <p className={`text-xs mt-1 mb-6 ${plan.highlight ? 'text-slate-400' : 'text-slate-500'}`}>{plan.sub}</p>
                <ul className="space-y-2.5 text-sm">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <CheckCircle2 className={`w-4 h-4 shrink-0 ${plan.highlight ? 'text-emerald-400' : 'text-emerald-600'}`} />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Link
                href={plan.href}
                className={`mt-8 py-3 rounded-xl text-center font-bold text-sm transition-colors ${
                  plan.highlight
                    ? 'bg-red-600 hover:bg-red-500 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-900'
                }`}
              >
                {plan.cta}
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="max-w-3xl mx-auto px-4 pb-16">
        <h2 className="text-2xl font-black text-slate-900 text-center mb-6">Frequently Asked Questions</h2>
        <div className="space-y-3">
          {FAQS.map((item, idx) => {
            const open = openFaqIdx === idx;
            return (
              <div key={item.q} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <button
                  onClick={() => setOpenFaqIdx(open ? null : idx)}
                  className="w-full px-5 py-4 flex items-center justify-between text-left font-bold text-sm text-slate-900 hover:bg-slate-50 cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && <div className="px-5 pb-4 text-sm text-slate-600 leading-relaxed">{item.a}</div>}
              </div>
            );
          })}
        </div>
      </section>

      {/* FOOTER */}
      <footer className="bg-white border-t border-slate-200 py-10">
        <div className="max-w-7xl mx-auto px-4 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2.5 font-bold text-slate-800">
            <img src="/pdfsphere-logo.png" alt="PDFsphere" className="h-6 w-auto object-contain" />
            <span>PDFsphere — Next-generation PDF platform</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/workspace" className="hover:text-slate-900">Workspace</Link>
            <Link href="/workspace?tool=ai-assistant" className="hover:text-slate-900">AI Assistant</Link>
            <Link href="/admin" className="hover:text-red-600 font-bold text-red-600">Admin App</Link>
            <Link href="/dashboard" className="hover:text-slate-900">Account &amp; Library</Link>
            <a href="/sitemap.xml" className="hover:text-slate-900">Sitemap</a>
            <a href="/robots.txt" className="hover:text-slate-900">Robots</a>
          </div>
        </div>
      </footer>
    </main>
  );
}
