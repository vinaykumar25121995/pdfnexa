/**
 * PDFforWORK Offline OCR Engine (Tesseract.js), Sign PDF (Draw/Type/Upload), & Verify Signature
 */
(function () {
  const { AppState, getActiveDoc, pushHistoryAction } = window.PDFForWorkState;
  const { genId, renderActivePage } = window.PDFForWorkViewer;
  const { inspectPdfSignatures } = window.PDFForWorkSignatures;

  let ocrWorker = null;
  let sigPadDrawing = false;
  let sigPadHasInk = false;
  let sigActiveTab = 'draw';
  let uploadedSigDataUrl = '';

  /* ==================== 1. REAL OFFLINE OCR (TESSERACT.JS) ==================== */
  async function getOcrWorker(statusEl) {
    if (ocrWorker) return ocrWorker;
    if (typeof Tesseract === 'undefined') {
      throw new Error('Offline OCR library not loaded.');
    }
    const baseHref = window.location.href;
    const workerUrl = new URL('./vendor/tesseract/worker.min.js', baseHref).href;
    const coreUrl = new URL('./vendor/tesseract/tesseract-core-simd-lstm.wasm.js', baseHref).href;
    const langUrl = new URL('./vendor/tesseract/lang', baseHref).href;

    if (statusEl) statusEl.textContent = 'Initializing offline Tesseract Wasm engine...';
    ocrWorker = await Tesseract.createWorker('eng', 1, {
      workerPath: workerUrl,
      corePath: coreUrl,
      langPath: langUrl,
      workerBlobURL: false,
      gzip: true,
      cacheMethod: 'none',
    });
    return ocrWorker;
  }

  async function renderPdfPageToOffscreenCanvas(doc, pageNum, renderScale = 2.0) {
    const page = await doc.pdfDoc.getPage(pageNum);
    const rot = doc.edits.rotations[pageNum] || 0;
    const vp1 = page.getViewport({ scale: 1.0, rotation: (page.rotate + rot) % 360 });
    const vp = page.getViewport({ scale: renderScale, rotation: (page.rotate + rot) % 360 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return { canvas, ctx, vp1, vp, renderScale };
  }

  async function runOcrOnPages(pageNumbers) {
    const doc = getActiveDoc();
    if (!doc || !doc.pdfDoc) return;
    const output = document.getElementById('ocrTextOutput');
    const status = document.getElementById('ocrStatusText');
    const runBtn = document.getElementById('btnRunOcrPage');
    const runAllBtn = document.getElementById('btnRunOcrAll');
    const sampleAppearance = window.PDFForWorkStyles.sampleRegionAppearanceFromRgba;

    if (runBtn) runBtn.disabled = true;
    if (runAllBtn) runAllBtn.disabled = true;

    try {
      const worker = await getOcrWorker(status);
      const chunks = [];
      let totalConf = 0;
      let totalWords = 0;

      for (let i = 0; i < pageNumbers.length; i++) {
        const pNum = pageNumbers[i];
        status.textContent = `Scanning page ${pNum} (${i + 1}/${pageNumbers.length}) word-by-word...`;
        const { canvas, ctx, vp1, renderScale } = await renderPdfPageToOffscreenCanvas(doc, pNum, 2.0);
        const result = await worker.recognize(canvas, {}, { text: true, blocks: true });
        const data = result.data || {};
        totalConf += data.confidence || 0;

        let words = Array.isArray(data.words) ? data.words : [];
        if (words.length === 0 && Array.isArray(data.lines)) {
          for (const ln of data.lines) {
            if (Array.isArray(ln.words)) words.push(...ln.words);
          }
        }
        if (words.length === 0 && Array.isArray(data.blocks)) {
          for (const blk of data.blocks) {
            for (const para of blk.paragraphs || []) {
              for (const ln of para.lines || []) {
                if (Array.isArray(ln.words)) words.push(...ln.words);
              }
            }
          }
        }

        // Convert recognized words into exact positioned items preserving font, style, color & background
        const ocrItems = [];
        const pageH = vp1.height;
        const measureCanvas = document.createElement('canvas');
        const measureCtx = measureCanvas.getContext('2d');
        const measureVisual = window.PDFForWorkStyles?.measureVisualWordMetrics;
        const mapFont = window.PDFForWorkStyles?.mapPdfFontMeta;
        const outScale = renderScale;
        for (const w of words) {
          const txt = (w.text || '').replace(/\r?\n/g, ' ').trim();
          if (!txt || !w.bbox) continue;
          const bw = Math.max(2, w.bbox.x1 - w.bbox.x0);
          const bh = Math.max(4, w.bbox.y1 - w.bbox.y0);

          let appearance = { inkHex: '#1e293b', bgHex: '#ffffff', inferredBold: false, coreBottomPx: bh, coreHeightPx: bh, strokeWidthPx: 0 };
          let rx0 = Math.floor(w.bbox.x0);
          let ry0 = Math.floor(w.bbox.y0);
          if (typeof sampleAppearance === 'function' && ctx) {
            const pad = Math.max(3, Math.round(bh * 0.2));
            rx0 = Math.max(0, Math.floor(w.bbox.x0) - pad);
            ry0 = Math.max(0, Math.floor(w.bbox.y0) - pad);
            const rx1 = Math.min(canvas.width, Math.ceil(w.bbox.x1) + pad);
            const ry1 = Math.min(canvas.height, Math.ceil(w.bbox.y1) + pad);
            if (rx1 > rx0 && ry1 > ry0) {
              const imgData = ctx.getImageData(rx0, ry0, rx1 - rx0, ry1 - ry0);
              appearance = sampleAppearance(
                imgData.data,
                rx1 - rx0,
                ry1 - ry0,
                Math.floor(w.bbox.x0) - rx0,
                Math.floor(w.bbox.y0) - ry0,
                bw,
                bh,
              );
            }
          }

          const xPdf = w.bbox.x0 / outScale;
          const fallbackFontH = Math.max(7, bh / outScale);
          const coreHeightPdf = (appearance.coreHeightPx || bh) / outScale;
          const strokeWidthPdf = (appearance.strokeWidthPx || 0) / outScale;
          const guessedMeta = typeof mapFont === 'function'
            ? mapFont(w.font_name || (w.is_monospace ? 'Courier New' : w.is_serif ? 'Times New Roman' : 'Arial'), w.is_monospace ? 'monospace' : w.is_serif ? 'serif' : 'sans-serif')
            : { cssFamily: 'Arial, Helvetica, sans-serif', isItalic: false };
          const fontFam = guessedMeta.cssFamily;
          const isItalic = Boolean(w.is_italic) || Boolean(guessedMeta.isItalic);

          let fontH = fallbackFontH;
          let descentFrac = 0;
          let strokeBold = false;
          if (typeof measureVisual === 'function' && measureCtx) {
            const pass1 = measureVisual(measureCtx, txt, fontFam, Boolean(w.is_bold), isItalic, coreHeightPdf, strokeWidthPdf, fallbackFontH);
            fontH = Math.max(6, Math.min(fallbackFontH * 2.2, pass1.visualFontSizePdf));
            const pass2 = measureVisual(measureCtx, txt, fontFam, Boolean(w.is_bold) || pass1.strokeBold, isItalic, coreHeightPdf, strokeWidthPdf, fontH);
            descentFrac = pass2.descentFrac;
            strokeBold = pass2.strokeBold;
          }

          const yBottomViewportPdf = (ry0 + (appearance.coreBottomPx ?? (Math.floor(w.bbox.y0) - ry0 + bh))) / outScale;
          const widthPdf = Math.max(6, bw / outScale);
          const pdfBaselineY = pageH - yBottomViewportPdf + descentFrac * fontH;

          ocrItems.push({
            str: txt,
            transform: [fontH, 0, 0, fontH, xPdf, pdfBaselineY],
            height: fontH,
            width: widthPdf,
            fontName: fontFam,
            fontFamily: fontFam,
            colorHex: appearance.inkHex,
            bgColorHex: appearance.bgHex,
            isBold: Boolean(w.is_bold) || strokeBold || appearance.inferredBold,
            isItalic,
            fontKnown: false,
            weightExplicit: false,
            source: 'ocr',
          });
          totalWords++;
        }

        // Normalize OCR line font sizes, weights, and baselines
        for (const it of ocrItems) {
          const cohorts = ocrItems.filter(
            (o) =>
              Math.abs(o.transform[5] - it.transform[5]) <= Math.max(4, it.height * 0.35) &&
              Math.max(o.height, it.height) / Math.max(1, Math.min(o.height, it.height)) <= 1.45,
          );
          if (cohorts.length < 2) continue;
          const bVotes = cohorts.filter((o) => o.isBold).length;
          if (bVotes >= Math.ceil(cohorts.length * 0.6)) it.isBold = true;
          else if (bVotes <= Math.floor(cohorts.length * 0.3)) it.isBold = false;
          const sameW = cohorts.filter((o) => o.isBold === it.isBold);
          const szPool = sameW.length >= 2 ? sameW : cohorts;
          const sortedSz = szPool.map((o) => o.height).sort((a, b) => a - b);
          const medSz = sortedSz[Math.floor(sortedSz.length / 2)];
          if (Math.abs(medSz - it.height) <= medSz * 0.25) {
            it.height = medSz;
            it.transform[0] = medSz;
            it.transform[3] = medSz;
          }
          const sortedY = cohorts.map((o) => o.transform[5]).sort((a, b) => a - b);
          const medY = sortedY[Math.floor(sortedY.length / 2)];
          if (Math.abs(medY - it.transform[5]) <= medSz * 0.16) {
            it.transform[5] = medY;
          }
        }
        doc.ocrPages[pNum] = ocrItems;
        chunks.push(`--- Page ${pNum} (Confidence: ${Math.round(data.confidence || 0)}%) ---\n${(data.text || '').trim()}`);
      }

      const avgConf = Math.round(totalConf / Math.max(1, pageNumbers.length));
      output.value = chunks.join('\n\n');
      status.textContent = `OCR complete (${totalWords} words, ${avgConf}% avg confidence). Font, style & color preserved — click any word in Edit Text!`;
      await renderActivePage();
      window.showStatus(`OCR finished (${totalWords} words, ${avgConf}% confidence). Words are editable in-place preserving style & color.`);
    } catch (err) {
      console.error('OCR failed:', err);
      output.value = `OCR Error: ${err.message}`;
      status.textContent = `OCR failed: ${err.message}`;
    } finally {
      if (runBtn) runBtn.disabled = false;
      if (runAllBtn) runAllBtn.disabled = false;
    }
  }

  function openOcrScanner() {
    const doc = getActiveDoc();
    if (!doc) {
      window.PDFForWorkApp.openPdfAction();
      return;
    }
    document.getElementById('ocrModal').classList.remove('hidden');
    const existingText = [
      ...(doc.textItemsByPage[doc.pageNumber] || []),
      ...(doc.ocrPages[doc.pageNumber] || []),
    ].map((i) => i.str).join(' ').trim();

    document.getElementById('ocrTextOutput').value = existingText || 'Click "Run OCR on Current Page" to extract text from scanned/image pages locally.';
    document.getElementById('ocrStatusText').textContent = 'Ready — 100% offline Tesseract Wasm OCR.';
  }

  /* ==================== 2. SIGN PDF (DRAW / TYPE / UPLOAD) ==================== */
  function initSignatureModal() {
    const pad = document.getElementById('sigDrawCanvas');
    if (!pad) return;
    const ctx = pad.getContext('2d');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#1e1b4b';

    function getPos(e) {
      const r = pad.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) / r.width) * pad.width,
        y: ((e.clientY - r.top) / r.height) * pad.height,
      };
    }

    pad.addEventListener('mousedown', (e) => {
      sigPadDrawing = true;
      sigPadHasInk = true;
      const p = getPos(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    });
    window.addEventListener('mousemove', (e) => {
      if (!sigPadDrawing) return;
      const p = getPos(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });
    window.addEventListener('mouseup', () => { sigPadDrawing = false; });

    document.getElementById('btnClearSigPad').onclick = () => {
      ctx.clearRect(0, 0, pad.width, pad.height);
      sigPadHasInk = false;
    };

    document.querySelectorAll('[data-sig-tab]').forEach((btn) => {
      btn.onclick = () => {
        sigActiveTab = btn.getAttribute('data-sig-tab');
        document.querySelectorAll('[data-sig-tab]').forEach((b) => {
          b.classList.toggle('bg-purple-600', b === btn);
          b.classList.toggle('text-white', b === btn);
          b.classList.toggle('bg-slate-100', b !== btn);
          b.classList.toggle('text-slate-700', b !== btn);
        });
        document.getElementById('sigPaneDraw').classList.toggle('hidden', sigActiveTab !== 'draw');
        document.getElementById('sigPaneType').classList.toggle('hidden', sigActiveTab !== 'type');
        document.getElementById('sigPaneUpload').classList.toggle('hidden', sigActiveTab !== 'upload');
      };
    });

    const sigImgInput = document.getElementById('sigUploadInput');
    sigImgInput.onchange = (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        uploadedSigDataUrl = ev.target.result;
        const prev = document.getElementById('sigUploadPreview');
        prev.src = uploadedSigDataUrl;
        prev.classList.remove('hidden');
      };
      reader.readAsDataURL(f);
    };
  }

  function openSignatureModal() {
    const doc = getActiveDoc();
    if (!doc) {
      window.PDFForWorkApp.openPdfAction();
      return;
    }
    document.getElementById('signatureModal').classList.remove('hidden');
  }

  function placeCreatedSignature() {
    const doc = getActiveDoc();
    if (!doc) return;

    const addTimestamp = document.getElementById('sigTimestampCb').checked;
    const stampText = addTimestamp ? `Signed: ${new Date().toLocaleDateString()}` : '';
    let sigDataUrl = '';
    let sigText = '';

    if (sigActiveTab === 'draw') {
      if (!sigPadHasInk) {
        window.showStatus('Please draw your signature first.');
        return;
      }
      const pad = document.getElementById('sigDrawCanvas');
      if (stampText) {
        const out = document.createElement('canvas');
        out.width = pad.width;
        out.height = pad.height + 24;
        const octx = out.getContext('2d');
        octx.drawImage(pad, 0, 0);
        octx.font = '12px Segoe UI, sans-serif';
        octx.fillStyle = '#475569';
        octx.fillText(stampText, 10, pad.height + 16);
        sigDataUrl = out.toDataURL('image/png');
      } else {
        sigDataUrl = pad.toDataURL('image/png');
      }
    } else if (sigActiveTab === 'type') {
      const typed = document.getElementById('sigTypeInput').value.trim();
      if (!typed) {
        window.showStatus('Please type your signature name.');
        return;
      }
      const c = document.createElement('canvas');
      c.width = 420;
      c.height = 120;
      const ctx = c.getContext('2d');
      ctx.font = 'italic bold 42px Georgia, serif';
      ctx.fillStyle = document.getElementById('sigColorInput').value || '#1e1b4b';
      ctx.fillText(typed, 14, 66);
      if (stampText) {
        ctx.font = '13px Segoe UI, sans-serif';
        ctx.fillStyle = '#475569';
        ctx.fillText(stampText, 14, 98);
      }
      sigDataUrl = c.toDataURL('image/png');
      sigText = typed;
    } else if (sigActiveTab === 'upload') {
      if (!uploadedSigDataUrl) {
        window.showStatus('Please choose a signature image file.');
        return;
      }
      sigDataUrl = uploadedSigDataUrl;
    }

    const sigEntry = {
      id: genId('sig'),
      pageNum: doc.pageNumber,
      pdfX: 160,
      pdfTop: 520,
      pdfWidth: 180,
      pdfHeight: 62,
      dataUrl: sigDataUrl,
      text: sigText,
      colorHex: document.getElementById('sigColorInput').value || '#1e1b4b',
    };

    doc.edits.signatures.push(sigEntry);
    AppState.selectedObject = { type: 'signature', id: sigEntry.id };
    pushHistoryAction({
      label: 'Add Signature',
      undo: () => { doc.edits.signatures = doc.edits.signatures.filter((s) => s.id !== sigEntry.id); },
      redo: () => { doc.edits.signatures.push(sigEntry); },
    });

    document.getElementById('signatureModal').classList.add('hidden');
    window.renderActiveOverlays();
    window.showStatus('Signature placed. Drag or resize to position; click Save to embed in PDF.');
  }

  function renderSignaturesLayer() {
    const doc = getActiveDoc();
    const layer = document.getElementById('signaturesLayer');
    if (!layer) return;
    layer.innerHTML = '';
    if (!doc) return;

    const scale = doc.scale || 1;
    doc.edits.signatures
      .filter((s) => s.pageNum === doc.pageNumber)
      .forEach((sig) => {
        const isSelected = AppState.selectedObject && AppState.selectedObject.type === 'signature' && AppState.selectedObject.id === sig.id;
        const box = document.createElement('div');
        box.className = 'absolute pointer-events-auto cursor-move select-none bg-transparent';
        box.dataset.sigBox = sig.id;
        box.style.left = `${sig.pdfX * scale}px`;
        box.style.top = `${sig.pdfTop * scale}px`;
        box.style.width = `${sig.pdfWidth * scale}px`;
        box.style.height = `${sig.pdfHeight * scale}px`;
        box.style.zIndex = isSelected ? '48' : '38';
        box.style.outline = isSelected ? '2px solid #9333ea' : '1px dashed rgba(147, 51, 234, 0.35)';

        const img = document.createElement('img');
        img.src = sig.dataUrl;
        img.className = 'w-full h-full object-contain pointer-events-none';
        box.appendChild(img);

        if (isSelected) {
          const del = document.createElement('button');
          del.className = 'absolute -top-6 right-0 px-2 py-0.5 bg-red-600 text-white rounded text-[10px] font-bold shadow cursor-pointer';
          del.innerHTML = '<i class="fa-solid fa-trash mr-1"></i>Delete';
          del.onclick = (e) => {
            e.stopPropagation();
            const removed = { ...sig };
            doc.edits.signatures = doc.edits.signatures.filter((s) => s.id !== sig.id);
            pushHistoryAction({
              label: 'Delete Signature',
              undo: () => doc.edits.signatures.push(removed),
              redo: () => { doc.edits.signatures = doc.edits.signatures.filter((s) => s.id !== removed.id); },
            });
            renderSignaturesLayer();
          };
          box.appendChild(del);

          const res = document.createElement('div');
          res.className = 'absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-purple-600 border-2 border-white rounded-full cursor-se-resize';
          res.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            e.preventDefault();
            startResize(e);
          });
          box.appendChild(res);
        }

        let mode = null, sx = 0, sy = 0, ox = 0, oy = 0, ow = 0, oh = 0;
        function startResize(e) {
          mode = 'resize';
          sx = e.clientX; sy = e.clientY;
          ow = sig.pdfWidth; oh = sig.pdfHeight;
        }
        box.addEventListener('click', (e) => {
          e.stopPropagation();
          window.clearAllObjectSelections(false);
          AppState.selectedObject = { type: 'signature', id: sig.id };
          renderSignaturesLayer();
        });
        box.addEventListener('mousedown', (e) => {
          if (e.target.closest('button')) return;
          e.stopPropagation();
          e.preventDefault();
          mode = 'drag';
          sx = e.clientX; sy = e.clientY;
          ox = sig.pdfX; oy = sig.pdfTop;
        });

        window.addEventListener('mousemove', (e) => {
          if (!mode) return;
          const dx = (e.clientX - sx) / scale;
          const dy = (e.clientY - sy) / scale;
          if (mode === 'drag') {
            sig.pdfX = ox + dx;
            sig.pdfTop = oy + dy;
            box.style.left = `${sig.pdfX * scale}px`;
            box.style.top = `${sig.pdfTop * scale}px`;
          } else if (mode === 'resize') {
            sig.pdfWidth = Math.max(40, ow + dx);
            sig.pdfHeight = Math.max(20, oh + dy);
            box.style.width = `${sig.pdfWidth * scale}px`;
            box.style.height = `${sig.pdfHeight * scale}px`;
          }
        });
        window.addEventListener('mouseup', () => {
          if (!mode) return;
          const m = mode;
          mode = null;
          if (m === 'drag' && (sig.pdfX !== ox || sig.pdfTop !== oy)) {
            const nx = sig.pdfX, ny = sig.pdfTop;
            pushHistoryAction({
              label: 'Move Signature',
              undo: () => { sig.pdfX = ox; sig.pdfTop = oy; },
              redo: () => { sig.pdfX = nx; sig.pdfTop = ny; },
            });
          } else if (m === 'resize' && (sig.pdfWidth !== ow || sig.pdfHeight !== oh)) {
            const nw = sig.pdfWidth, nh = sig.pdfHeight;
            pushHistoryAction({
              label: 'Resize Signature',
              undo: () => { sig.pdfWidth = ow; sig.pdfHeight = oh; },
              redo: () => { sig.pdfWidth = nw; sig.pdfHeight = nh; },
            });
          }
        });

        layer.appendChild(box);
      });
  }

  /* ==================== 3. VERIFY DIGITAL SIGNATURE ==================== */
  function verifyActivePdfSignature() {
    const doc = getActiveDoc();
    if (!doc || !doc.sourceBytes) {
      window.showStatus('Open a PDF first to verify digital signatures.');
      window.PDFForWorkApp.openPdfAction();
      return;
    }

    const report = inspectPdfSignatures(doc.sourceBytes);
    const modal = document.getElementById('verifyModal');
    const body = document.getElementById('verifyModalBody');
    const badge = document.getElementById('verifyStatusBadge');

    if (report.signed && !report.anyModified && report.allByteRangesValid) {
      badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800';
      badge.textContent = 'CRYPTOGRAPHIC SIGNATURE DETECTED (INTACT)';
    } else if (report.signed && report.anyModified) {
      badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800';
      badge.textContent = 'MODIFIED AFTER SIGNING';
    } else {
      badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-700';
      badge.textContent = 'NO CRYPTOGRAPHIC SIGNATURE FOUND';
    }

    let detailsHtml = `<p class="text-xs text-slate-700 mb-3">${report.summary}</p>`;
    if (report.signatures.length > 0) {
      detailsHtml += report.signatures.map((s) => `
        <div class="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs flex flex-col gap-1 mb-2">
          <div class="font-bold text-slate-900">Signature #${s.index}: ${s.signerName}</div>
          ${s.reason ? `<div><span class="font-semibold text-slate-500">Reason:</span> ${s.reason}</div>` : ''}
          ${s.location ? `<div><span class="font-semibold text-slate-500">Location:</span> ${s.location}</div>` : ''}
          ${s.signedAt ? `<div><span class="font-semibold text-slate-500">Signed At:</span> ${s.signedAt}</div>` : ''}
          <div><span class="font-semibold text-slate-500">Filter / SubFilter:</span> ${s.filter} / ${s.subFilter}</div>
          <div><span class="font-semibold text-slate-500">ByteRange Coverage:</span> [${s.byteRange.join(', ')}] of ${s.fileSize} bytes (${s.coversWholeFile ? 'Full Document Intact' : 'Partial / Altered'})</div>
          <div><span class="font-semibold text-slate-500">PKCS#7 Payload:</span> ${s.contentsBytes} bytes</div>
        </div>
      `).join('');
    }
    if (doc.edits.signatures.length > 0) {
      detailsHtml += `<div class="p-2.5 rounded border border-purple-200 bg-purple-50 text-xs text-purple-800">Note: You also have ${doc.edits.signatures.length} visual signature annotation(s) placed in this session (click <strong>Save</strong> to embed them into the PDF).</div>`;
    }

    body.innerHTML = detailsHtml;
    modal.classList.remove('hidden');
    window.showStatus(report.summary);
  }

  window.PDFForWorkSigOcr = {
    openOcrScanner,
    runOcrOnPages,
    initSignatureModal,
    openSignatureModal,
    placeCreatedSignature,
    renderSignaturesLayer,
    verifyActivePdfSignature,
  };
})();
