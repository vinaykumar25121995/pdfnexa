export type ToolCategory =
  | 'Merge & Organize'
  | 'Split'
  | 'Edit & Sign'
  | 'Compress & Scans'
  | 'PDF Security'
  | 'Convert From PDF'
  | 'Convert To PDF'
  | 'Others & AI';

export interface PdfToolDef {
  id: string;
  name: string;
  description: string;
  category: ToolCategory;
  accent: string;
  badge?: string;
}

export const TOOL_CATEGORIES: ToolCategory[] = [
  'Merge & Organize',
  'Split',
  'Edit & Sign',
  'Compress & Scans',
  'PDF Security',
  'Convert From PDF',
  'Convert To PDF',
  'Others & AI',
];

export const PDF_TOOLS: PdfToolDef[] = [
  // Merge & Organize
  { id: 'alternate-mix', name: 'Alternate & Mix', description: 'Mix pages from 2 or more PDFs alternating between them.', category: 'Merge & Organize', accent: 'bg-emerald-600' },
  { id: 'merge', name: 'Merge PDF', description: 'Combine multiple PDFs and images into one document.', category: 'Merge & Organize', accent: 'bg-orange-500' },
  { id: 'organize', name: 'Organize Pages', description: 'Arrange, reorder, rotate, and duplicate PDF pages.', category: 'Merge & Organize', accent: 'bg-teal-600' },

  // Split
  { id: 'extract-pages', name: 'Extract Pages', description: 'Get a new document containing only the desired pages.', category: 'Split', accent: 'bg-lime-600' },
  { id: 'split-pages', name: 'Split By Pages', description: 'Split specific page ranges or extract every page.', category: 'Split', accent: 'bg-emerald-600' },
  { id: 'split-bookmarks', name: 'Split By Bookmarks', description: 'Extract chapters into separate documents by bookmarks.', category: 'Split', accent: 'bg-amber-600' },
  { id: 'split-half', name: 'Split In Half', description: 'Split 2-page scans (A3 to double A4 / vertical / horizontal).', category: 'Split', accent: 'bg-green-600' },
  { id: 'split-size', name: 'Split By Size', description: 'Divide large PDFs into chunks within target file sizes.', category: 'Split', accent: 'bg-teal-600' },
  { id: 'split-text', name: 'Split By Text', description: 'Extract documents whenever text or headings change.', category: 'Split', accent: 'bg-lime-700' },

  // Edit & Sign
  { id: 'reader', name: 'PDF Reader', description: 'Always free & unlimited crisp vector PDF reading.', category: 'Edit & Sign', accent: 'bg-sky-600', badge: 'Unlimited' },
  { id: 'edit-text', name: 'Edit Text', description: 'Edit existing PDF text word-by-word preserving exact style.', category: 'Edit & Sign', accent: 'bg-red-600', badge: 'Pro' },
  { id: 'add-text', name: 'Add Text', description: 'Insert transparent text with Copy Nearby Style.', category: 'Edit & Sign', accent: 'bg-blue-600', badge: 'Smart' },
  { id: 'add-link', name: 'Add Links', description: 'Add clickable hyperlink annotations anywhere on pages.', category: 'Edit & Sign', accent: 'bg-indigo-500' },
  { id: 'add-shape', name: 'Add Shapes', description: 'Draw rectangles, circles, lines, and vector arrows.', category: 'Edit & Sign', accent: 'bg-cyan-600' },
  { id: 'add-image', name: 'Add Image', description: 'Place images with MS Word-style Layout Options.', category: 'Edit & Sign', accent: 'bg-emerald-600' },
  { id: 'edit-image', name: 'Edit Image', description: 'Mask, replace, resize, flip, or rotate embedded images.', category: 'Edit & Sign', accent: 'bg-teal-600' },
  { id: 'sign', name: 'Fill & Sign', description: 'Add signatures and fill interactive PDF AcroForm fields.', category: 'Edit & Sign', accent: 'bg-blue-700', badge: 'Forms' },
  { id: 'create-forms', name: 'Create Forms', description: 'Make PDFs fillable with text, checkbox & dropdown fields.', category: 'Edit & Sign', accent: 'bg-indigo-600' },
  { id: 'remove-pages', name: 'Delete Pages', description: 'Remove unwanted pages cleanly from a PDF document.', category: 'Edit & Sign', accent: 'bg-rose-600' },

  // Compress & Scans
  { id: 'compress', name: 'Compress', description: 'Reduce PDF file size with stream & quality optimization.', category: 'Compress & Scans', accent: 'bg-rose-500' },
  { id: 'deskew', name: 'Deskew', description: 'Automatically detect tilt and straighten scanned pages.', category: 'Compress & Scans', accent: 'bg-pink-600' },
  { id: 'ocr', name: 'OCR', description: 'Convert PDF scans into searchable & editable text runs.', category: 'Compress & Scans', accent: 'bg-red-500' },

  // PDF Security
  { id: 'protect', name: 'Protect', description: 'Encrypt PDF with RC4-128 password and permission locks.', category: 'PDF Security', accent: 'bg-sky-700' },
  { id: 'unlock', name: 'Unlock', description: 'Remove restrictions and password from PDF files.', category: 'PDF Security', accent: 'bg-blue-700' },
  { id: 'verify-signature', name: 'Verify Signature', description: 'Inspect cryptographic /ByteRange & signer certificate.', category: 'PDF Security', accent: 'bg-purple-700' },
  { id: 'watermark', name: 'Watermark', description: 'Stamp custom image or text watermarks across pages.', category: 'PDF Security', accent: 'bg-indigo-600' },
  { id: 'flatten', name: 'Flatten', description: 'Make fillable forms & annotations permanently read-only.', category: 'PDF Security', accent: 'bg-cyan-700' },
  { id: 'redact', name: 'Redact', description: 'Permanently black out text, images, and sensitive info.', category: 'PDF Security', accent: 'bg-slate-900' },

  // Convert From PDF
  { id: 'pdf-to-excel', name: 'PDF To Excel', description: 'Extract tables & rows cleanly into CSV/Excel spreadsheets.', category: 'Convert From PDF', accent: 'bg-emerald-700' },
  { id: 'pdf-to-jpg', name: 'PDF To JPG', description: 'Convert PDF pages to high-DPI JPG or PNG images.', category: 'Convert From PDF', accent: 'bg-amber-600' },
  { id: 'pdf-to-ppt', name: 'PDF To PPT', description: 'Convert PDF slides into downloadable .pptx decks.', category: 'Convert From PDF', accent: 'bg-orange-600' },
  { id: 'pdf-to-txt', name: 'PDF To Text', description: 'Extract reading-order plain text from PDF documents.', category: 'Convert From PDF', accent: 'bg-slate-600' },
  { id: 'pdf-to-word', name: 'PDF To Word', description: 'Convert PDF headings and body text to .doc files.', category: 'Convert From PDF', accent: 'bg-blue-600' },

  // Convert To PDF
  { id: 'html-to-pdf', name: 'HTML To PDF', description: 'Convert web markup or HTML files into clean PDFs.', category: 'Convert To PDF', accent: 'bg-violet-600' },
  { id: 'jpg-to-pdf', name: 'JPG To PDF', description: 'Convert PNG, JPG, and WebP images into a PDF.', category: 'Convert To PDF', accent: 'bg-purple-600' },
  { id: 'word-to-pdf', name: 'Word To PDF', description: 'Convert Microsoft Word .docx documents into PDF offline.', category: 'Convert To PDF', accent: 'bg-indigo-600' },

  // Others & AI
  { id: 'bates', name: 'Bates Numbering', description: 'Apply Bates stamps across single or multiple PDF files.', category: 'Others & AI', accent: 'bg-fuchsia-600' },
  { id: 'bookmarks', name: 'Create Bookmarks', description: 'Build & embed real PDF /Outlines navigation bookmarks.', category: 'Others & AI', accent: 'bg-pink-600' },
  { id: 'crop', name: 'Crop', description: 'Trim PDF page margins cleanly without distortion.', category: 'Others & AI', accent: 'bg-rose-600' },
  { id: 'resize', name: 'Resize', description: 'Add page padding/margins or change page size presets.', category: 'Others & AI', accent: 'bg-purple-600' },
  { id: 'page-numbers', name: 'Page Numbers', description: 'Insert numbered footers and headers across PDF pages.', category: 'Others & AI', accent: 'bg-violet-600' },
  { id: 'rotate', name: 'Rotate', description: 'Rotate and save PDF pages permanently in 90° steps.', category: 'Others & AI', accent: 'bg-fuchsia-700' },
  { id: 'rename', name: 'Rename', description: 'Smart-rename PDFs from extracted headings, dates, or IDs.', category: 'Others & AI', accent: 'bg-pink-700' },
  { id: 'repair', name: 'Repair', description: 'Recover valid pages from damaged or malformed PDFs.', category: 'Others & AI', accent: 'bg-teal-600' },
  { id: 'remove-annotations', name: 'Remove Annotations', description: 'Batch strip highlights, links, shapes, and comments.', category: 'Others & AI', accent: 'bg-rose-700' },
  { id: 'ai-assistant', name: 'PDFsphere AI Assistant', description: 'Free online study notes, summaries, line highlights, explanations & TOC (Admin offline unlocked).', category: 'Others & AI', accent: 'bg-violet-700', badge: 'AI' },
  { id: 'extract-contacts', name: 'Extract Contacts', description: 'Pull emails, phone numbers, and amounts automatically.', category: 'Others & AI', accent: 'bg-cyan-600' },
];
