import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PDFDocument } = require('pdf-lib');
const engine = require('../src');

async function createSamplePdfBytes() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  page.drawText('Hello PDFforWORK Sample Document', { x: 50, y: 720, size: 18 });
  page.drawText('Line two original text', { x: 50, y: 690, size: 12 });
  return doc.save();
}

// Minimal valid 1x1 red PNG
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('exportEditedPdf applies in-place edits, floating text, masked images, highlights, redactions, and watermarks', async () => {
  const srcBytes = await createSamplePdfBytes();
  const outBytes = await engine.exportEditedPdf(srcBytes, {
    editedTexts: [
      {
        pageNum: 1,
        pdfX: 50,
        pdfTop: 98,
        pdfWidth: 160,
        pdfHeight: 16,
        newText: 'Edited Second Line',
        fontFamily: 'Helvetica',
        fontSize: 12,
        colorHex: '#1e293b',
      },
    ],
    floatingTexts: [
      {
        pageNum: 1,
        pdfX: 120,
        pdfTop: 220,
        pdfWidth: 180,
        pdfHeight: 28,
        text: 'Floating Note',
        fontFamily: 'TimesRoman',
        fontSize: 14,
        bold: true,
        colorHex: '#dc2626',
        angleDeg: 15,
      },
    ],
    imageMasks: [
      { pageNum: 1, pdfX: 100, pdfTop: 300, pdfWidth: 120, pdfHeight: 90 },
    ],
    images: [
      {
        pageNum: 1,
        pdfX: 100,
        pdfTop: 300,
        pdfWidth: 120,
        pdfHeight: 90,
        dataUrl: TINY_PNG_DATA_URL,
        angleDeg: 10,
        zIndex: 30,
      },
    ],
    highlights: [
      { pageNum: 1, pdfX: 50, pdfTop: 65, pdfWidth: 200, pdfHeight: 20, colorHex: '#fbbf24' },
    ],
    redactions: [
      { pageNum: 1, pdfX: 300, pdfTop: 65, pdfWidth: 100, pdfHeight: 20 },
    ],
    watermarks: [
      { pageNum: 1, text: 'CONFIDENTIAL' },
    ],
    pageNumbers: [
      { pageNum: 1, text: 'Page 1' },
    ],
  });

  assert.ok(outBytes instanceof Uint8Array);
  assert.ok(outBytes.length > srcBytes.length);

  // Verify output loads back cleanly in pdf-lib
  const reloaded = await PDFDocument.load(outBytes);
  assert.equal(reloaded.getPageCount(), 1);
});

test('inspectPdfSignatures detects unsigned PDF and signed dictionary ByteRange', async () => {
  const srcBytes = await createSamplePdfBytes();
  const unsignedRes = engine.inspectPdfSignatures(srcBytes);
  assert.equal(unsignedRes.signed, false);
  assert.equal(unsignedRes.count, 0);

  // Construct synthetic PDF payload containing /ByteRange spanning full buffer
  const prefix = '%PDF-1.4\n1 0 obj << /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /Name (Vinay Kumar) /Reason (Approved Contract) /M (D:20261216185500Z) ';
  const placeholder = '/ByteRange [0 000 000 000] /Contents <DEADBEEF01234567> >> endobj\n%%EOF';
  const b1 = prefix.length + '/ByteRange ['.length + 14; // split cleanly before <
  const fullPrefix = prefix + '/ByteRange [0 ';
  const mid = ' ' + (fullPrefix.length + 30) + ' 20] /Contents <DEADBEEF> >> endobj';
  // Build deterministic valid ByteRange matching total byte length
  const head = '%PDF-1.4\n1 0 obj << /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /Name (Vinay Kumar) /Reason (Approved) /M (D:20261216185500Z) ';
  const brIdx = head.length;
  const sigHex = '<DEADBEEF12345678>';
  const tailAfterBr = ` /Contents ${sigHex} >> endobj\n%%EOF`;
  // Pad byteRange tag to fixed width
  const b0 = 0;
  const b1Len = brIdx + '/ByteRange [0000 0000 0000 0000] /Contents '.length;
  const b2Off = b1Len + sigHex.length;
  const totalLen = b2Off + ' >> endobj\n%%EOF'.length;
  const b3Len = totalLen - b2Off;
  const brStr = `/ByteRange [${String(b0).padStart(4, '0')} ${String(b1Len).padStart(4, '0')} ${String(b2Off).padStart(4, '0')} ${String(b3Len).padStart(4, '0')}]`;
  const synthetic = Buffer.from(`${head}${brStr} /Contents ${sigHex} >> endobj\n%%EOF`, 'latin1');

  const signedRes = engine.inspectPdfSignatures(synthetic);
  assert.equal(signedRes.signed, true);
  assert.equal(signedRes.count, 1);
  assert.equal(signedRes.signatures[0].signerName, 'Vinay Kumar');
  assert.equal(signedRes.signatures[0].reason, 'Approved');
  assert.equal(signedRes.signatures[0].coversWholeFile, true);
  assert.equal(signedRes.allByteRangesValid, true);
});

test('mergePdfDocuments and extractPdfPages preserve page counts', async () => {
  const a = await createSamplePdfBytes();
  const b = await createSamplePdfBytes();
  const mergedBytes = await engine.mergePdfDocuments([a, b]);
  const mergedDoc = await PDFDocument.load(mergedBytes);
  assert.equal(mergedDoc.getPageCount(), 2);

  const extractedBytes = await engine.extractPdfPages(mergedBytes, [2]);
  const extractedDoc = await PDFDocument.load(extractedBytes);
  assert.equal(extractedDoc.getPageCount(), 1);
});

test('converters build Word HTML, CSV rows, and plain text', () => {
  const items = [
    { str: 'Invoice Header', transform: [18, 0, 0, 18, 50, 700], height: 18, width: 120 },
    { str: 'Item', transform: [12, 0, 0, 12, 50, 650], height: 12, width: 30 },
    { str: 'Amount', transform: [12, 0, 0, 12, 220, 650], height: 12, width: 50 },
  ];
  const docHtml = engine.buildWordDocFromPages('Invoice', [items]);
  assert.ok(docHtml.includes('Invoice Header'));
  assert.ok(docHtml.includes('xmlns:w="urn:schemas-microsoft-com:office:word"'));

  const csv = engine.buildCsvFromPages([items]);
  assert.ok(csv.includes('"Item","Amount"'));
});

test('style-matcher splits multi-word PDF runs into words and samples ink/bg colors', () => {
  const words = engine.splitPdfTextItemIntoWords({
    str: 'Invoice Total $1,480.00',
    transform: [12, 0, 0, 12, 48, 700],
    width: 150,
    height: 12,
    fontName: 'F1',
  });
  assert.equal(words.length, 3);
  assert.equal(words[0].str, 'Invoice');
  assert.equal(words[1].str, 'Total');
  assert.equal(words[2].str, '$1,480.00');
  assert.ok(words[1].transform[4] > words[0].transform[4]);
  assert.ok(words[2].transform[4] > words[1].transform[4]);

  // Synthetic 20x20 RGBA image: navy background (#1e293b) with white ink in center box
  const rgba = new Uint8ClampedArray(20 * 20 * 4);
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 20; x++) {
      const idx = (y * 20 + x) * 4;
      const isInk = x >= 6 && x <= 14 && y >= 7 && y <= 13;
      rgba[idx] = isInk ? 255 : 30;
      rgba[idx + 1] = isInk ? 255 : 41;
      rgba[idx + 2] = isInk ? 255 : 59;
      rgba[idx + 3] = 255;
    }
  }
  const app = engine.sampleRegionAppearanceFromRgba(rgba, 20, 20, 4, 5, 12, 10);
  assert.equal(app.bgHex, '#1e293b');
  assert.equal(app.inkHex, '#ffffff');
  assert.equal(app.inferredBold, true);

  // Ensure 'sans-serif' CSS hint maps to Helvetica, never TimesRoman
  const sansMeta = engine.mapPdfFontMeta('g_d0_f1', 'sans-serif');
  assert.equal(sansMeta.pdfStandardFamily, 'Helvetica');
  const serifMeta = engine.mapPdfFontMeta('g_d0_f2', 'serif');
  assert.equal(serifMeta.pdfStandardFamily, 'TimesRoman');

  // Ensure background style reconciler auto-corrects faded ink/wrong serif/bold drift to line peer consensus
  const peers = [
    { id: 'w1', yPdf: 652, fontSizePdf: 11, fontFamily: 'Helvetica, Arial, sans-serif', bold: false, italic: false, color: '#262e40', bgColor: '#ffffff' },
    { id: 'w2', yPdf: 652, fontSizePdf: 11, fontFamily: 'Helvetica, Arial, sans-serif', bold: false, italic: false, color: '#283042', bgColor: '#ffffff' },
    { id: 'w3', yPdf: 652, fontSizePdf: 11, fontFamily: 'Helvetica, Arial, sans-serif', bold: false, italic: false, color: '#db2626', bgColor: '#ffffff' }, // red price ignored by dark cohort
  ];
  const driftEdit = {
    id: 'w4',
    yPdf: 652,
    fontSizePdf: 11,
    fontFamily: 'Times New Roman, Georgia, serif',
    bold: true,
    italic: false,
    color: '#414858', // faded gray anti-aliased drift
    bgColor: '#ffffff',
  };
  const { corrected, adjustments } = engine.reconcileEditStyleConsistency(driftEdit, peers);
  assert.equal(corrected.color, '#262e40');
  assert.equal(corrected.fontFamily, 'Helvetica, Arial, sans-serif');
  assert.equal(corrected.bold, false);
  assert.ok(adjustments.includes('color') && adjustments.includes('font') && adjustments.includes('weight'));
});
