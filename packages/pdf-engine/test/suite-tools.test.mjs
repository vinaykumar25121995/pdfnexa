import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { PDFDocument, PDFName } = require('pdf-lib');
const engine = require('../src');

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const TINY_PNG_BYTES = Uint8Array.from(Buffer.from(TINY_PNG_BASE64, 'base64'));
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_BASE64}`;

async function createMultiPagePdf(pageCount = 4) {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([600, 800]);
    page.drawText(`PDFforWORK Page ${i}`, { x: 50, y: 740, size: 18 });
    page.drawText(`Invoice Section ${i <= 2 ? 'Alpha' : 'Beta'} Row ${i}`, { x: 50, y: 700, size: 12 });
  }
  return doc.save();
}

async function loadPdfJs() {
  const candidates = [
    path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.js'),
    path.resolve('../../node_modules/pdfjs-dist/legacy/build/pdf.js'),
    path.resolve('node_modules/pdfjs-dist/build/pdf.js'),
    path.resolve('../../node_modules/pdfjs-dist/build/pdf.js'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return require(p);
    }
  }
  return null;
}

test('ZIP createZipArchive and readZipEntries roundtrip stored and deflated entries', async () => {
  const textBytes = new TextEncoder().encode('Hello PDFforWORK ZIP Engine\n'.repeat(20));
  const zipBytes = engine.createZipArchive([
    { name: 'hello/readme.txt', data: textBytes },
    { name: 'bin/pixel.png', data: TINY_PNG_BYTES },
  ]);
  const entries = await engine.readZipEntries(zipBytes);
  assert.equal(entries.size, 2);
  assert.equal(Buffer.from(entries.get('hello/readme.txt')).toString('utf8'), Buffer.from(textBytes).toString('utf8'));
  assert.deepEqual(Buffer.from(entries.get('bin/pixel.png')), Buffer.from(TINY_PNG_BYTES));
});

test('protectPdfWithPassword encrypts PDF with RC4-128 and rejects wrong/empty passwords', async () => {
  const srcBytes = await createMultiPagePdf(2);
  const protectedBytes = await engine.protectPdfWithPassword(srcBytes, {
    userPassword: 'Secret123',
    ownerPassword: 'Owner456',
    allowPrint: true,
    allowModify: false,
    allowCopy: false,
  });

  const asciiHeader = Buffer.from(protectedBytes).toString('latin1');
  assert.ok(asciiHeader.includes('/Encrypt '), 'PDF must contain /Encrypt dictionary');

  const pdfjsLib = await loadPdfJs();
  assert.ok(pdfjsLib, 'pdfjs-dist should be resolvable to verify encrypted PDF reading');

  // Opening without password should reject with PasswordException
  let caughtNoPw = null;
  try {
    await pdfjsLib.getDocument({ data: protectedBytes.slice(), disableWorker: true }).promise;
  } catch (err) {
    caughtNoPw = err;
  }
  assert.ok(caughtNoPw && caughtNoPw.name === 'PasswordException', `Expected PasswordException, got ${caughtNoPw?.name}`);

  // Opening with user password should succeed and read all pages
  const unlockedDoc = await pdfjsLib.getDocument({
    data: protectedBytes.slice(),
    password: 'Secret123',
    disableWorker: true,
  }).promise;
  assert.equal(unlockedDoc.numPages, 2);
  const page1 = await unlockedDoc.getPage(1);
  const content = await page1.getTextContent();
  const joined = content.items.map((it) => it.str).join(' ');
  assert.ok(joined.includes('PDFforWORK Page 1'), `Expected decrypted text, got: ${joined}`);
});

test('Split tools: ByPages, BySize, ByBookmarks, InHalf, and ByTextChange work accurately', async () => {
  const src4 = await createMultiPagePdf(4);

  // Split by ranges & every:2
  const byRanges = await engine.splitPdfByRanges(src4, '1-2, 4', 'doc');
  assert.equal(byRanges.length, 2);
  assert.equal((await PDFDocument.load(byRanges[0].data)).getPageCount(), 2);
  assert.equal((await PDFDocument.load(byRanges[1].data)).getPageCount(), 1);

  const byEvery = await engine.splitPdfByRanges(src4, 'every:2', 'doc');
  assert.equal(byEvery.length, 2);
  assert.equal((await PDFDocument.load(byEvery[0].data)).getPageCount(), 2);
  assert.equal((await PDFDocument.load(byEvery[1].data)).getPageCount(), 2);

  // Split by size
  const bySize = await engine.splitPdfBySize(src4, Math.floor(src4.length * 0.7), 'chunk');
  assert.ok(bySize.length >= 2);
  let totalPages = 0;
  for (const part of bySize) {
    totalPages += (await PDFDocument.load(part.data)).getPageCount();
  }
  assert.equal(totalPages, 4);

  // Split by bookmarks
  const byBm = await engine.splitPdfByBookmarks(
    src4,
    [
      { title: 'Chapter One', pageNumber: 1 },
      { title: 'Chapter Two', pageNumber: 3 },
    ],
    'book'
  );
  assert.equal(byBm.length, 2);
  assert.equal((await PDFDocument.load(byBm[0].data)).getPageCount(), 2);
  assert.equal((await PDFDocument.load(byBm[1].data)).getPageCount(), 2);

  // Split in half (vertical 600x800 -> two 300x800 pages per page = 8 pages, horizontal -> 600x400)
  const halfVert = await engine.splitPdfInHalf(src4, 'vertical');
  const vertDoc = await PDFDocument.load(halfVert);
  assert.equal(vertDoc.getPageCount(), 8);
  assert.equal(Math.round(vertDoc.getPage(0).getSize().width), 300);

  const halfHoriz = await engine.splitPdfInHalf(src4, 'horizontal');
  const horizDoc = await PDFDocument.load(halfHoriz);
  assert.equal(horizDoc.getPageCount(), 8);
  assert.equal(Math.round(horizDoc.getPage(0).getSize().height), 400);

  // Split by text change (keyword & line-change)
  const texts = [
    'Client: Acme\nBody 1',
    'Client: Acme\nBody 2',
    'Client: Globex\nBody 3',
    'Client: Globex\nBody 4',
  ];
  const byLineChange = await engine.splitPdfByTextChange(src4, texts, { mode: 'line-change' }, 'split');
  assert.equal(byLineChange.length, 2);
  assert.equal((await PDFDocument.load(byLineChange[0].data)).getPageCount(), 2);
  assert.equal((await PDFDocument.load(byLineChange[1].data)).getPageCount(), 2);

  const byKeyword = await engine.splitPdfByTextChange(
    src4,
    ['Intro A', 'Intro B', 'CHAPTER_BREAK Globex', 'Details'],
    { mode: 'keyword', keyword: 'CHAPTER_BREAK' },
    'kw'
  );
  assert.equal(byKeyword.length, 2);
});

test('alternateAndMixPdfs, reorderAndModifyPdf, cropPdfPages, resizePdfPages, and applyBatesNumbering', async () => {
  const docA = await createMultiPagePdf(2);
  const docB = await createMultiPagePdf(2);

  const mixed = await engine.alternateAndMixPdfs([docA, docB], true);
  assert.equal((await PDFDocument.load(mixed)).getPageCount(), 4);

  const reordered = await engine.reorderAndModifyPdf(mixed, [
    { sourcePageIndex: 3, rotationDeg: 90 },
    { sourcePageIndex: 0, rotationDeg: 0 },
    { sourcePageIndex: 0, rotationDeg: 180 }, // duplicate + rotate
  ]);
  const reorderedDoc = await PDFDocument.load(reordered);
  assert.equal(reorderedDoc.getPageCount(), 3);
  assert.equal(reorderedDoc.getPage(0).getRotation().angle, 90);
  assert.equal(reorderedDoc.getPage(2).getRotation().angle, 180);

  const cropped = await engine.cropPdfPages(docA, { top: 20, right: 30, bottom: 20, left: 30 }, [1]);
  const croppedDoc = await PDFDocument.load(cropped);
  const cropBox = croppedDoc.getPage(0).getCropBox();
  assert.equal(Math.round(cropBox.x), 30);
  assert.equal(Math.round(cropBox.y), 20);
  assert.equal(Math.round(cropBox.width), 540);
  assert.equal(Math.round(cropBox.height), 760);

  const resized = await engine.resizePdfPages(docA, { preset: 'A4', marginPt: 18 });
  const resizedDoc = await PDFDocument.load(resized);
  assert.equal(Math.round(resizedDoc.getPage(0).getSize().width), Math.round(engine.PAGE_SIZE_PRESETS.A4[0]));

  const bates = await engine.applyBatesNumbering(docA, {
    prefix: 'CASE-',
    suffix: '-PROD',
    startNumber: 41,
    digits: 6,
    fontSize: 10,
    position: 'bottom-right',
  });
  assert.equal(bates.nextStartNumber, 43);
  assert.equal((await PDFDocument.load(bates.bytes)).getPageCount(), 2);
});

test('applyExtendedPdfOperations creates shapes, links, AcroForms (extract/fill/flatten), bookmarks, image watermarks, and removes annotations', async () => {
  const src2 = await createMultiPagePdf(2);

  // Create shapes, links, fillable AcroForm fields, bookmarks, image watermark
  const extended = await engine.applyExtendedPdfOperations(src2, {
    shapes: [
      { pageNumber: 1, kind: 'rect', xRatio: 0.08, yRatio: 0.12, widthRatio: 0.2, heightRatio: 0.08, strokeColor: '#2563eb', fillColor: '#dbeafe', fillOpacity: 0.4, strokeWidth: 2 },
      { pageNumber: 1, kind: 'arrow', xRatio: 0.35, yRatio: 0.12, widthRatio: 0.15, heightRatio: 0.05, strokeColor: '#dc2626', strokeWidth: 2 },
    ],
    links: [
      { pageNumber: 1, xRatio: 0.08, yRatio: 0.06, widthRatio: 0.3, heightRatio: 0.03, url: 'https://pdfforwork.example/docs' },
    ],
    formFields: [
      { pageNumber: 1, type: 'text', name: 'full_name', xRatio: 0.1, yRatio: 0.35, widthRatio: 0.32, heightRatio: 0.035, value: 'Vinay Kumar' },
      { pageNumber: 1, type: 'checkbox', name: 'agree_terms', xRatio: 0.1, yRatio: 0.42, widthRatio: 0.04, heightRatio: 0.03, checked: true },
      { pageNumber: 1, type: 'dropdown', name: 'role_select', xRatio: 0.1, yRatio: 0.48, widthRatio: 0.3, heightRatio: 0.035, options: ['Admin', 'Editor', 'Viewer'], value: 'Editor' },
    ],
    bookmarks: [
      { title: 'Cover Page', pageNumber: 1 },
      { title: 'Summary', pageNumber: 2 },
    ],
    imageWatermarks: [
      { pageNumber: 1, dataUrl: TINY_PNG_DATA_URL, widthRatio: 0.25, opacity: 0.25 },
    ],
  });

  // Extract form fields & verify all 3 exist
  const extracted = await engine.extractExistingFormFields(extended);
  assert.equal(extracted.length, 3);
  const nameField = extracted.find((f) => f.name === 'full_name');
  assert.equal(nameField.type, 'text');
  assert.equal(nameField.value, 'Vinay Kumar');
  const cbField = extracted.find((f) => f.name === 'agree_terms');
  assert.equal(cbField.type, 'checkbox');
  assert.equal(cbField.value, true);
  const ddField = extracted.find((f) => f.name === 'role_select');
  assert.equal(ddField.type, 'dropdown');
  assert.equal(ddField.value, 'Editor');

  // Verify Outlines (Bookmarks) and /Annots exist in PDF
  const docWithAnnots = await PDFDocument.load(extended);
  assert.ok(docWithAnnots.catalog.lookup(PDFName.of('Outlines')), 'PDF should contain /Outlines bookmark tree');
  assert.ok(docWithAnnots.getPage(0).node.lookup(PDFName.of('Annots')), 'Page 1 should contain Link & Widget /Annots');

  // Fill + Flatten makes form read-only
  const flattened = await engine.applyExtendedPdfOperations(extended, {
    formValues: { full_name: 'Updated Signer', agree_terms: true, role_select: 'Admin' },
    flatten: true,
  });
  const afterFlattenFields = await engine.extractExistingFormFields(flattened);
  assert.equal(afterFlattenFields.length, 0);

  // Remove Annotations clears /Annots completely
  const stripped = await engine.applyExtendedPdfOperations(extended, { removeAllAnnotations: true });
  const docStripped = await PDFDocument.load(stripped);
  assert.equal(docStripped.getPage(0).node.lookup(PDFName.of('Annots')), undefined);
});

test('repairPdfBytes recovers junk-prefixed PDF, suggestSmartFilename builds clean names, estimateSkewAngleDeg detects tilt', async () => {
  const src2 = await createMultiPagePdf(2);
  const junk = Buffer.from('JUNK_HEADER_GARBAGE_BYTES_000000', 'ascii');
  const corrupt = new Uint8Array(junk.length + src2.length);
  corrupt.set(junk, 0);
  corrupt.set(src2, junk.length);

  const repaired = await engine.repairPdfBytes(corrupt);
  assert.equal(repaired.pageCount, 2);
  assert.equal((await PDFDocument.load(repaired.bytes)).getPageCount(), 2);

  const smartName = engine.suggestSmartFilename(
    ['Quarterly Cloud Architecture Report\nInvoice #INV-2026-041 Date: 2026-06-30'],
    '{heading}_{id}_{date}'
  );
  assert.ok(smartName.includes('Quarterly_Cloud'), `Got smartName=${smartName}`);
  assert.ok(smartName.includes('2026-06-30'), `Got smartName=${smartName}`);

  // Synthetic 120x120 image with horizontal dark line tilted ~6 degrees
  const w = 120;
  const h = 120;
  const rgba = new Uint8ClampedArray(w * h * 4);
  rgba.fill(255);
  const slope = Math.tan((6 * Math.PI) / 180);
  for (let rowOffset = -20; rowOffset <= 20; rowOffset += 15) {
    for (let x = 15; x < w - 15; x++) {
      const y = Math.round(60 + rowOffset + (x - 60) * slope);
      if (y >= 1 && y < h - 1) {
        for (let dy = -1; dy <= 1; dy++) {
          const idx = ((y + dy) * w + x) * 4;
          rgba[idx] = 20;
          rgba[idx + 1] = 20;
          rgba[idx + 2] = 20;
        }
      }
    }
  }
  const skew = engine.estimateSkewAngleDeg(rgba, w, h);
  assert.ok(Math.abs(skew) > 3 && Math.abs(skew) < 10, `Expected tilt ~6 deg correction, got ${skew}`);
});

test('convertDocxBytesToPdf, convertHtmlToPdf, and buildPptxFromPageImages generate valid Office/PDF outputs', async () => {
  // Build minimal valid DOCX zip
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Project Proposal</w:t></w:r></w:p>
    <w:p><w:r><w:t>This Word document is converted completely offline inside PDFforWORK.</w:t></w:r></w:p>
  </w:body>
</w:document>`;
  const docxBytes = engine.createZipArchive([
    { name: 'word/document.xml', data: new TextEncoder().encode(docXml) },
  ]);
  const docxPdf = await engine.convertDocxBytesToPdf(docxBytes);
  assert.equal((await PDFDocument.load(docxPdf)).getPageCount(), 1);

  const htmlPdf = await engine.convertHtmlToPdf(
    '<html><head><title>Web Report</title></head><body><h1>HTML Title</h1><p>Paragraph content for offline conversion.</p><ul><li>First item</li><li>Second item</li></ul></body></html>'
  );
  assert.equal((await PDFDocument.load(htmlPdf)).getPageCount(), 1);

  const pptxBytes = engine.buildPptxFromPageImages('DemoDeck', [
    { pngBytes: TINY_PNG_BYTES, widthPx: 800, heightPx: 600 },
    { pngBytes: TINY_PNG_BYTES, widthPx: 800, heightPx: 600 },
  ]);
  const pptxEntries = await engine.readZipEntries(pptxBytes);
  assert.ok(pptxEntries.has('ppt/presentation.xml'));
  assert.ok(pptxEntries.has('ppt/slides/slide1.xml'));
  assert.ok(pptxEntries.has('ppt/slides/slide2.xml'));
  assert.ok(pptxEntries.has('ppt/media/image1.png'));
  assert.ok(pptxEntries.has('ppt/media/image2.png'));
});
