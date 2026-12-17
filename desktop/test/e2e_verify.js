const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');

const desktopDir = path.resolve(__dirname, '..');
const samplePdfPath = 'C:\\Users\\HP\\.gemini\\antigravity\\brain\\498ab252-93e5-4cdd-90a3-15358564fb6d\\scratch\\sample_test.pdf';
const screenshotPath = 'C:\\Users\\HP\\.gemini\\antigravity\\brain\\498ab252-93e5-4cdd-90a3-15358564fb6d\\scratch\\desktop_verified.png';
const resultPath = 'C:\\Users\\HP\\.gemini\\antigravity\\brain\\498ab252-93e5-4cdd-90a3-15358564fb6d\\scratch\\e2e_result.json';

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1380,
    height: 880,
    show: false,
    webPreferences: {
      preload: path.join(desktopDir, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const consoleErrors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) consoleErrors.push(msg);
  });

  const sampleBytes = fs.readFileSync(samplePdfPath);
  ipcMain.handle('renderer-ready', () => [
    { filePath: samplePdfPath, fileName: 'sample_test.pdf', bytes: new Uint8Array(sampleBytes) },
  ]);

  await win.loadFile(path.join(desktopDir, 'renderer', 'index.html'));

  const result = await win.webContents.executeJavaScript(`
    (async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const { AppState, getActiveDoc } = window.PDFForWorkState;

      // Wait for PDF.js render
      for (let i = 0; i < 40; i++) {
        if (getActiveDoc() && getActiveDoc().pdfDoc && document.querySelectorAll('#existingTextLayer .existing-text-item').length >= 2) break;
        await wait(150);
      }

      const doc = getActiveDoc();
      if (!doc || !doc.pdfDoc) throw new Error('PDF failed to load');
      const canvas = document.getElementById('pdfCanvas');
      if (canvas.width <= 0 || canvas.height <= 0) throw new Error('Canvas did not render');

      // 1. Test Edit Text
      document.querySelector('button[data-tool-btn="edit-text"]').click();
      await wait(100);
      const firstSpan = document.querySelector('#existingTextLayer .existing-text-item');
      if (!firstSpan) throw new Error('No existing text spans rendered');
      firstSpan.click();
      await wait(50);
      const exBar = document.getElementById('existingTextToolbar');
      if (!exBar || exBar.style.display === 'none') throw new Error('Existing text toolbar did not open');
      document.getElementById('exEditBtn').click();
      await wait(50);
      if (firstSpan.contentEditable !== 'true') throw new Error('Text span did not enter contentEditable');
      firstSpan.innerText = 'EDITED NAME';
      firstSpan.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await wait(80);
      if (doc.edits.editedTexts.length !== 1 || doc.edits.editedTexts[0].newText !== 'EDITED NAME') {
        throw new Error('Edit text commit failed: ' + JSON.stringify(doc.edits.editedTexts));
      }

      // 2. Test Add Text + Copy Nearby Font & Style
      document.querySelector('button[data-tool-btn="add-text"]').click();
      await wait(50);
      const overlayBox = document.getElementById('pageOverlayBox');
      const rect = overlayBox.getBoundingClientRect();
      overlayBox.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: rect.left + 120, clientY: rect.top + 180 }));
      await wait(100);
      if (doc.edits.floatingTexts.length !== 1) throw new Error('Add Text failed to create floating box');
      const copyChip = document.querySelector('#floatingTextLayer button');
      if (!copyChip || copyChip.classList.contains('hidden')) throw new Error('Copy Nearby Font & Style chip did not appear');
      copyChip.click();
      await wait(50);

      // 3. Test Add Image + Word Layout Options
      const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
      await window.PDFForWorkImageTools.handlePickedImageDataUrl(tinyPng);
      await wait(80);
      if (doc.edits.images.length !== 1) throw new Error('Add Image failed');
      const behindBtn = document.querySelector('button[data-mode="Behind Text"]');
      if (!behindBtn) throw new Error('Word Layout Options menu missing');
      behindBtn.click();
      await wait(50);
      if (doc.edits.images[0].layoutMode !== 'Behind Text') throw new Error('Word Layout Option failed');

      // 4. Test Edit Image (Mask)
      window.PDFForWorkImageTools.showEditImageMarqueePrompt(60, 260, 120, 80);
      await wait(50);
      document.getElementById('btnMaskOnly').click();
      await wait(50);
      if (doc.edits.imageMasks.length !== 1) throw new Error('Edit Image mask failed');

      // 5. Test Search (Ctrl+F)
      const searchInput = document.getElementById('searchInput');
      searchInput.value = 'Analyst';
      searchInput.dispatchEvent(new Event('input'));
      await wait(350);
      const matchCountText = document.getElementById('searchCount').textContent;
      if (!matchCountText.startsWith('1/')) throw new Error('Search failed: ' + matchCountText);

      // 6. Test Verify Signature (unsigned sample -> modal visible)
      window.PDFForWorkSigOcr.verifyActivePdfSignature();
      await wait(80);
      const verifyBadge = document.getElementById('verifyStatusBadge').textContent;
      document.getElementById('verifyModal').classList.add('hidden');
      if (!verifyBadge.includes('NO CRYPTOGRAPHIC SIGNATURE')) throw new Error('Verify Signature unexpected: ' + verifyBadge);

      // 7. Test Undo & Redo
      const editsBeforeUndo = doc.edits.imageMasks.length;
      window.PDFForWorkState.undoEdit();
      await wait(50);
      if (doc.edits.imageMasks.length !== editsBeforeUndo - 1) throw new Error('Undo failed');
      window.PDFForWorkState.redoEdit();
      await wait(50);
      if (doc.edits.imageMasks.length !== editsBeforeUndo) throw new Error('Redo failed');

      // 8. Test Offline OCR (Tesseract.js Wasm)
      window.PDFForWorkSigOcr.openOcrScanner();
      await window.PDFForWorkSigOcr.runOcrOnPages([1]);
      const ocrText = document.getElementById('ocrTextOutput').value;
      document.getElementById('ocrModal').classList.add('hidden');
      if (!ocrText || ocrText.includes('OCR Error')) throw new Error('Offline OCR failed: ' + ocrText);

      // 9. Test Real PDF Export via pdf-lib
      const exported = await window.PDFForWorkSerializer.exportEditedPdf(doc.sourceBytes, doc.edits);
      const reloaded = await PDFLib.PDFDocument.load(exported);

      return {
        ok: true,
        canvasW: canvas.width,
        canvasH: canvas.height,
        editedTexts: doc.edits.editedTexts.length,
        floatingTexts: doc.edits.floatingTexts.length,
        images: doc.edits.images.length,
        imageMasks: doc.edits.imageMasks.length,
        searchCount: matchCountText,
        verifyBadge,
        ocrSnippet: ocrText.slice(0, 120),
        exportedBytes: exported.length,
        reloadedPages: reloaded.getPageCount(),
      };
    })();
  `);

  // Capture visual screenshot
  const img = await win.webContents.capturePage();
  fs.writeFileSync(screenshotPath, img.toPNG());
  fs.writeFileSync(resultPath, JSON.stringify({ result, consoleErrors }, null, 2));

  console.log('E2E RESULT:', JSON.stringify(result, null, 2));
  console.log('CONSOLE ERRORS:', consoleErrors);
  assert.equal(result.ok, true);
  assert.equal(consoleErrors.length, 0, 'Unexpected console errors: ' + consoleErrors.join('; '));
  app.quit();
}).catch((err) => {
  fs.writeFileSync(resultPath, JSON.stringify({ error: err.stack || err.message || String(err) }, null, 2));
  console.error('E2E FAILED:', err);
  app.exit(1);
});
