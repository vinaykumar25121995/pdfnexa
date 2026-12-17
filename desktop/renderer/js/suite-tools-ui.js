/**
 * PDFforWORK Desktop Extended Suite Tools UI & Offline Processors
 * Covers Split Suite, Alternate & Mix, Organize, Crop, Resize, Compress, Deskew,
 * Protect/Unlock, Shapes, Links, Create/Fill/Flatten Forms, Bates, Bookmarks,
 * Image Watermarks, HTML/Word -> PDF, PDF -> PPTX/Images ZIP, Rename, Repair, Clean Annots.
 */
(function () {
  const Suite = window.PDFForWorkSuite || window.PDFForWorkSuiteTools || {};
  const { PDFDocument } = typeof PDFLib !== 'undefined' ? PDFLib : {};
  const { AppState, getActiveDoc, pushHistoryAction, setActiveTool } = window.PDFForWorkState;

  const uiState = {
    shapeKind: 'rect',
    shapeColor: '#2563eb',
    linkUrl: 'https://pdfnexa.app',
    formType: 'text',
    formName: 'field',
  };

  function dataUrlToUint8(dataUrl) {
    const b64 = String(dataUrl).includes('base64,') ? String(dataUrl).split('base64,')[1] : String(dataUrl);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function saveOutputFile(bytes, defaultName, filters) {
    if (window.pdfForWorkAPI && typeof window.pdfForWorkAPI.saveFileDialog === 'function') {
      try {
        return await window.pdfForWorkAPI.saveFileDialog({
          defaultName,
          filters,
          bytes: Array.from(bytes),
        });
      } catch {
        // Fallback if Electron test harness omits dialog-save-file IPC handler
      }
    }
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { canceled: false, fileName: defaultName };
  }

  async function reloadPdfIntoDesktop(bytes, fileName) {
    if (window.PDFForWorkViewer && typeof window.PDFForWorkViewer.loadPdfFromBytes === 'function') {
      await window.PDFForWorkViewer.loadPdfFromBytes(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), fileName, '');
    }
  }

  function ensureModalRoot() {
    let modal = document.getElementById('suiteDesktopModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'suiteDesktopModal';
    modal.className = 'hidden fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 select-text';
    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden border border-slate-200">
        <div class="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <h3 id="suiteModalTitle" class="text-sm font-bold text-slate-900 uppercase tracking-wide">PDFforWORK Tool</h3>
            <p class="text-[11px] text-slate-500">100% Offline Desktop Engine</p>
          </div>
          <button id="suiteModalCloseBtn" class="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div id="suiteModalStatus" class="hidden mx-5 mt-3 px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-900"></div>
        <div id="suiteModalBody" class="p-5 overflow-y-auto flex-1 text-xs text-slate-700 space-y-3"></div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#suiteModalCloseBtn').onclick = () => modal.classList.add('hidden');
    return modal;
  }

  function setModalFeedback(msg, isError = false) {
    const el = document.getElementById('suiteModalStatus');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      return;
    }
    el.textContent = msg;
    el.className = isError
      ? 'mx-5 mt-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs font-semibold text-red-900'
      : 'mx-5 mt-3 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900';
    el.classList.remove('hidden');
  }

  async function extractAllDocTextPages(doc) {
    const out = [];
    for (let p = 1; p <= doc.pdfDoc.numPages; p += 1) {
      let items = doc.textItemsByPage[p];
      if (!items) {
        const page = await doc.pdfDoc.getPage(p);
        const tc = await page.getTextContent();
        items = tc.items || [];
        doc.textItemsByPage[p] = items;
      }
      out.push([...items, ...(doc.ocrPages[p] || [])].map((it) => it.str || '').join(' '));
    }
    return out;
  }

  async function deskewDesktopDoc(doc, allPages = true) {
    const outDoc = await PDFDocument.create();
    const origLib = await PDFDocument.load(doc.sourceBytes, { ignoreEncryption: true });
    const angles = [];
    for (let p = 1; p <= doc.pdfDoc.numPages; p += 1) {
      if (!allPages && p !== doc.pageNumber) {
        const [cp] = await outDoc.copyPages(origLib, [p - 1]);
        outDoc.addPage(cp);
        continue;
      }
      const page = await doc.pdfDoc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(2.0, 1500 / Math.max(vp1.width, vp1.height, 1));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.floor(vp.width));
      c.height = Math.max(1, Math.floor(vp.height));
      const cx = c.getContext('2d', { willReadFrequently: true });
      cx.fillStyle = '#ffffff';
      cx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: cx, viewport: vp }).promise;
      const deg = Suite.estimateSkewAngleDeg(cx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      angles.push(`P${p}:${deg.toFixed(1)}°`);

      const rCanvas = document.createElement('canvas');
      rCanvas.width = c.width;
      rCanvas.height = c.height;
      const rx = rCanvas.getContext('2d');
      rx.fillStyle = '#ffffff';
      rx.fillRect(0, 0, rCanvas.width, rCanvas.height);
      rx.translate(rCanvas.width / 2, rCanvas.height / 2);
      rx.rotate((-deg * Math.PI) / 180);
      rx.drawImage(c, -c.width / 2, -c.height / 2);

      const emb = await outDoc.embedPng(dataUrlToUint8(rCanvas.toDataURL('image/png')));
      const outP = outDoc.addPage([vp1.width, vp1.height]);
      outP.drawImage(emb, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    }
    return { bytes: await outDoc.save({ useObjectStreams: true }), summary: angles.join(', ') };
  }

  async function compressDesktopDoc(doc, level = 'medium') {
    const srcBytes = doc.sourceBytes instanceof Uint8Array ? doc.sourceBytes : new Uint8Array(doc.sourceBytes);
    const loaded = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const lossless = await loaded.save({ useObjectStreams: true });
    if (level === 'low') return { bytes: lossless, origLen: srcBytes.length };

    const q = level === 'high' ? 0.52 : 0.72;
    const maxDim = level === 'high' ? 1150 : 1500;
    const outDoc = await PDFDocument.create();
    for (let p = 1; p <= doc.pdfDoc.numPages; p += 1) {
      const page = await doc.pdfDoc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(1.6, maxDim / Math.max(vp1.width, vp1.height, 1));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.floor(vp.width));
      c.height = Math.max(1, Math.floor(vp.height));
      const cx = c.getContext('2d');
      cx.fillStyle = '#ffffff';
      cx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: cx, viewport: vp }).promise;
      const emb = await outDoc.embedJpg(dataUrlToUint8(c.toDataURL('image/jpeg', q)));
      const outP = outDoc.addPage([vp1.width, vp1.height]);
      outP.drawImage(emb, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    }
    const raster = await outDoc.save({ useObjectStreams: true });
    return { bytes: raster.length < lossless.length ? raster : lossless, origLen: srcBytes.length };
  }

  async function renderAllPagesToPptx(doc) {
    const slides = [];
    for (let p = 1; p <= doc.pdfDoc.numPages; p += 1) {
      const page = await doc.pdfDoc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(2.0, 1500 / Math.max(vp1.width, vp1.height, 1));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.floor(vp.width));
      c.height = Math.max(1, Math.floor(vp.height));
      const cx = c.getContext('2d');
      cx.fillStyle = '#ffffff';
      cx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: cx, viewport: vp }).promise;
      slides.push({
        pngBytes: dataUrlToUint8(c.toDataURL('image/png')),
        widthPx: c.width,
        heightPx: c.height,
      });
    }
    return Suite.buildPptxFromPageImages(doc.fileName.replace(/\.pdf$/i, ''), slides);
  }

  function openDesktopSuiteModal(toolId) {
    const doc = getActiveDoc();
    const modal = ensureModalRoot();
    const titleEl = modal.querySelector('#suiteModalTitle');
    const bodyEl = modal.querySelector('#suiteModalBody');
    setModalFeedback('');

    const needsDoc = ![
      'Alternate & Mix',
      'HTML to PDF',
      'Word to PDF',
      'Repair PDF',
      'Bates Numbering',
    ].includes(toolId);

    if (needsDoc && !doc) {
      window.showStatus('Open a PDF first before using this tool.');
      return;
    }

    titleEl.textContent = toolId;
    bodyEl.innerHTML = '';
    modal.classList.remove('hidden');

    const baseName = doc ? doc.fileName.replace(/\.pdf$/i, '') : 'Document';

    if (toolId === 'Split Suite' || toolId === 'Split PDF' || toolId === 'Split By Pages' || toolId === 'Split By Size' || toolId === 'Split By Bookmarks' || toolId === 'Split In Half' || toolId === 'Split By Text') {
      bodyEl.innerHTML = `
        <div class="space-y-3">
          <div>
            <label class="font-bold block mb-1">1. Split By Page Ranges or every:N</label>
            <div class="flex gap-2">
              <input id="dSplitSpec" value="1-${Math.min(2, doc.pdfDoc.numPages)}, ${Math.min(3, doc.pdfDoc.numPages)}" class="flex-1 px-2.5 py-1.5 border rounded font-mono" />
              <button id="btnDSplitPages" class="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded cursor-pointer">Run Pages Split</button>
            </div>
          </div>
          <div class="border-t pt-2.5">
            <label class="font-bold block mb-1">2. Split By Target Size (MB)</label>
            <div class="flex gap-2">
              <input id="dSplitMb" value="1" class="w-28 px-2.5 py-1.5 border rounded font-mono" />
              <button id="btnDSplitSize" class="px-3 py-1.5 bg-teal-600 text-white font-bold rounded cursor-pointer">Split By Size</button>
            </div>
          </div>
          <div class="border-t pt-2.5 flex flex-wrap gap-2">
            <button id="btnDSplitBookmarks" class="px-3 py-1.5 bg-amber-600 text-white font-bold rounded cursor-pointer">Split By Bookmarks (${(doc.edits.bookmarks || []).length})</button>
            <button id="btnDSplitHalfV" class="px-3 py-1.5 bg-green-600 text-white font-bold rounded cursor-pointer">Split In Half (Vertical)</button>
            <button id="btnDSplitHalfH" class="px-3 py-1.5 bg-green-700 text-white font-bold rounded cursor-pointer">Split In Half (Horizontal)</button>
            <button id="btnDSplitText" class="px-3 py-1.5 bg-lime-700 text-white font-bold rounded cursor-pointer">Split By Heading Change</button>
          </div>
        </div>
      `;
      bodyEl.querySelector('#btnDSplitPages').onclick = async () => {
        const chunks = await Suite.splitPdfByRanges(doc.sourceBytes, bodyEl.querySelector('#dSplitSpec').value, baseName);
        const outBytes = chunks.length === 1 ? chunks[0].data : Suite.createZipArchive(chunks);
        const outName = chunks.length === 1 ? chunks[0].name : `${baseName}_split_pages.zip`;
        await saveOutputFile(outBytes, outName, []);
        setModalFeedback(`Exported ${chunks.length} split document(s) cleanly.`);
      };
      bodyEl.querySelector('#btnDSplitSize').onclick = async () => {
        const maxB = Math.max(2048, Math.floor(Number(bodyEl.querySelector('#dSplitMb').value || 1) * 1024 * 1024));
        const chunks = await Suite.splitPdfBySize(doc.sourceBytes, maxB, baseName);
        const outBytes = chunks.length === 1 ? chunks[0].data : Suite.createZipArchive(chunks);
        await saveOutputFile(outBytes, chunks.length === 1 ? chunks[0].name : `${baseName}_split_size.zip`, []);
        setModalFeedback(`Split into ${chunks.length} file(s).`);
      };
      bodyEl.querySelector('#btnDSplitBookmarks').onclick = async () => {
        const rawBms = (doc.edits.bookmarks || []).map((b) => ({ title: b.title, pageNumber: b.pageNumber || b.pageNum }));
        const bms = rawBms.length > 0
          ? rawBms
          : Array.from({ length: doc.pdfDoc.numPages }, (_, i) => ({ title: `Page_${i + 1}`, pageNumber: i + 1 }));
        const chunks = await Suite.splitPdfByBookmarks(doc.sourceBytes, bms, baseName);
        await saveOutputFile(chunks.length === 1 ? chunks[0].data : Suite.createZipArchive(chunks), chunks.length === 1 ? chunks[0].name : `${baseName}_bookmarks.zip`, []);
        setModalFeedback(`Extracted ${chunks.length} chapter file(s).`);
      };
      bodyEl.querySelector('#btnDSplitHalfV').onclick = async () => {
        const out = await Suite.splitPdfInHalf(doc.sourceBytes, 'vertical');
        await reloadPdfIntoDesktop(out, `${baseName}_half_v.pdf`);
        await saveOutputFile(out, `${baseName}_half_v.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
        setModalFeedback('Split all pages vertically and opened result.');
      };
      bodyEl.querySelector('#btnDSplitHalfH').onclick = async () => {
        const out = await Suite.splitPdfInHalf(doc.sourceBytes, 'horizontal');
        await reloadPdfIntoDesktop(out, `${baseName}_half_h.pdf`);
        await saveOutputFile(out, `${baseName}_half_h.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
        setModalFeedback('Split all pages horizontally and opened result.');
      };
      bodyEl.querySelector('#btnDSplitText').onclick = async () => {
        const pTexts = await extractAllDocTextPages(doc);
        const chunks = await Suite.splitPdfByTextChange(doc.sourceBytes, pTexts, { mode: 'line-change' }, baseName);
        await saveOutputFile(chunks.length === 1 ? chunks[0].data : Suite.createZipArchive(chunks), chunks.length === 1 ? chunks[0].name : `${baseName}_text_split.zip`, []);
        setModalFeedback(`Split into ${chunks.length} document(s) at text changes.`);
      };
      return;
    }

    if (toolId === 'Alternate & Mix') {
      bodyEl.innerHTML = `
        <p>Select 2 or more PDF files to interleave pages (1 from File A, 1 from File B...).</p>
        <input id="dMixInput" type="file" multiple accept=".pdf" class="block text-xs" />
        <label class="flex items-center gap-2 font-semibold"><input id="dMixRev" type="checkbox" /> Reverse page order of 2nd PDF (duplex scans)</label>
        <button id="btnDMixRun" class="px-4 py-2 bg-emerald-600 text-white font-bold rounded cursor-pointer">Alternate & Mix & Open</button>
      `;
      bodyEl.querySelector('#btnDMixRun').onclick = async () => {
        const files = Array.from(bodyEl.querySelector('#dMixInput').files || []);
        if (files.length < 2) { setModalFeedback('Choose at least 2 PDFs.', true); return; }
        const bufs = [];
        for (const f of files) bufs.push(new Uint8Array(await f.arrayBuffer()));
        const out = await Suite.alternateAndMixPdfs(bufs, bodyEl.querySelector('#dMixRev').checked);
        await reloadPdfIntoDesktop(out, 'Alternate_Mixed.pdf');
        await saveOutputFile(out, 'Alternate_Mixed.pdf', [{ name: 'PDF', extensions: ['pdf'] }]);
        setModalFeedback('Interleaved PDFs successfully!');
      };
      return;
    }

    if (toolId === 'Organize Pages') {
      const plan = Array.from({ length: doc.pdfDoc.numPages }, (_, i) => ({ origIdx: i, pageNum: i + 1, rot: 0 }));
      const renderList = () => {
        const listEl = bodyEl.querySelector('#dOrgList');
        listEl.innerHTML = plan.map((it, i) => `
          <div class="flex items-center justify-between p-2 border rounded bg-slate-50">
            <span class="font-bold">Pos #${i + 1} (Orig P${it.pageNum}, Rot ${it.rot}°)</span>
            <div class="flex gap-1">
              <button data-act="up" data-i="${i}" class="px-2 py-0.5 bg-white border rounded cursor-pointer">↑</button>
              <button data-act="down" data-i="${i}" class="px-2 py-0.5 bg-white border rounded cursor-pointer">↓</button>
              <button data-act="rot" data-i="${i}" class="px-2 py-0.5 bg-white border rounded cursor-pointer">↻90°</button>
              <button data-act="dup" data-i="${i}" class="px-2 py-0.5 bg-white border rounded cursor-pointer">Copy</button>
              <button data-act="del" data-i="${i}" class="px-2 py-0.5 bg-rose-50 text-rose-700 border rounded cursor-pointer">Del</button>
            </div>
          </div>
        `).join('');
        listEl.querySelectorAll('button[data-act]').forEach((b) => {
          b.onclick = () => {
            const idx = Number(b.dataset.i);
            const act = b.dataset.act;
            if (act === 'up' && idx > 0) [plan[idx - 1], plan[idx]] = [plan[idx], plan[idx - 1]];
            if (act === 'down' && idx < plan.length - 1) [plan[idx + 1], plan[idx]] = [plan[idx], plan[idx + 1]];
            if (act === 'rot') plan[idx].rot = (plan[idx].rot + 90) % 360;
            if (act === 'dup') plan.splice(idx + 1, 0, { ...plan[idx] });
            if (act === 'del' && plan.length > 1) plan.splice(idx, 1);
            renderList();
          };
        });
      };
      bodyEl.innerHTML = `<div id="dOrgList" class="space-y-1.5 max-h-64 overflow-y-auto"></div><button id="btnDOrgApply" class="px-4 py-2 bg-teal-600 text-white font-bold rounded cursor-pointer">Apply Reordered PDF</button>`;
      renderList();
      bodyEl.querySelector('#btnDOrgApply').onclick = async () => {
        const out = await Suite.reorderAndModifyPdf(doc.sourceBytes, plan.map((p) => ({ sourcePageIndex: p.origIdx, rotationDeg: p.rot })));
        await reloadPdfIntoDesktop(out, `${baseName}_organized.pdf`);
        setModalFeedback(`Applied organized ${plan.length}-page document.`);
      };
      return;
    }

    if (toolId === 'Crop PDF' || toolId === 'Resize PDF') {
      if (toolId === 'Crop PDF') {
        bodyEl.innerHTML = `
          <div class="grid grid-cols-4 gap-2">
            <label>Top (pt)<input id="dCropT" type="number" value="24" class="mt-1 w-full p-1.5 border rounded" /></label>
            <label>Right (pt)<input id="dCropR" type="number" value="24" class="mt-1 w-full p-1.5 border rounded" /></label>
            <label>Bottom (pt)<input id="dCropB" type="number" value="24" class="mt-1 w-full p-1.5 border rounded" /></label>
            <label>Left (pt)<input id="dCropL" type="number" value="24" class="mt-1 w-full p-1.5 border rounded" /></label>
          </div>
          <label class="flex items-center gap-2 font-semibold"><input id="dCropAll" type="checkbox" checked /> Apply to all pages</label>
          <button id="btnDCropApply" class="px-4 py-2 bg-rose-600 text-white font-bold rounded cursor-pointer">Crop PDF Pages</button>
        `;
        bodyEl.querySelector('#btnDCropApply').onclick = async () => {
          const margins = {
            top: Number(bodyEl.querySelector('#dCropT').value || 0),
            right: Number(bodyEl.querySelector('#dCropR').value || 0),
            bottom: Number(bodyEl.querySelector('#dCropB').value || 0),
            left: Number(bodyEl.querySelector('#dCropL').value || 0),
          };
          const all = bodyEl.querySelector('#dCropAll').checked;
          const out = await Suite.cropPdfPages(doc.sourceBytes, margins, all ? null : [doc.pageNumber]);
          await reloadPdfIntoDesktop(out, `${baseName}_cropped.pdf`);
          setModalFeedback('Applied margin crop cleanly.');
        };
      } else {
        bodyEl.innerHTML = `
          <div class="grid grid-cols-2 gap-3">
            <label>Page Size<select id="dResizePreset" class="mt-1 w-full p-1.5 border rounded"><option value="A4">A4</option><option value="Letter">Letter</option><option value="Legal">Legal</option><option value="A3">A3</option><option value="A5">A5</option></select></label>
            <label>Padding Margin (pt)<input id="dResizeM" type="number" value="18" class="mt-1 w-full p-1.5 border rounded" /></label>
          </div>
          <button id="btnDResizeApply" class="px-4 py-2 bg-purple-600 text-white font-bold rounded cursor-pointer">Resize PDF Pages</button>
        `;
        bodyEl.querySelector('#btnDResizeApply').onclick = async () => {
          const preset = bodyEl.querySelector('#dResizePreset').value;
          const marginPt = Number(bodyEl.querySelector('#dResizeM').value || 0);
          const out = await Suite.resizePdfPages(doc.sourceBytes, { preset, marginPt });
          await reloadPdfIntoDesktop(out, `${baseName}_${preset}.pdf`);
          setModalFeedback(`Resized all pages to ${preset}.`);
        };
      }
      return;
    }

    if (toolId === 'Compress PDF') {
      bodyEl.innerHTML = `
        <select id="dCompLevel" class="w-full p-2 border rounded font-semibold">
          <option value="low">Lossless Stream Optimization (Vector Crisp)</option>
          <option value="medium" selected>Balanced Compression (72% Quality)</option>
          <option value="high">Maximum Compression (52% Quality)</option>
        </select>
        <button id="btnDCompRun" class="px-4 py-2 bg-rose-600 text-white font-bold rounded cursor-pointer">Compress & Save PDF</button>
      `;
      bodyEl.querySelector('#btnDCompRun').onclick = async () => {
        const res = await compressDesktopDoc(doc, bodyEl.querySelector('#dCompLevel').value);
        const pct = Math.max(0, Math.round((1 - res.bytes.length / Math.max(1, res.origLen)) * 100));
        await saveOutputFile(res.bytes, `${baseName}_compressed.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
        await reloadPdfIntoDesktop(res.bytes, `${baseName}_compressed.pdf`);
        setModalFeedback(`Compressed: ${Math.round(res.origLen / 1024)} KB -> ${Math.round(res.bytes.length / 1024)} KB (${pct}% saved).`);
      };
      return;
    }

    if (toolId === 'Deskew') {
      bodyEl.innerHTML = `
        <p>Detects tilted scans automatically and straightens pages offline.</p>
        <button id="btnDDeskewAll" class="px-4 py-2 bg-pink-600 text-white font-bold rounded cursor-pointer">Auto-Deskew All Pages</button>
      `;
      bodyEl.querySelector('#btnDDeskewAll').onclick = async () => {
        setModalFeedback('Detecting skew angles...');
        const res = await deskewDesktopDoc(doc, true);
        await reloadPdfIntoDesktop(res.bytes, `${baseName}_deskewed.pdf`);
        setModalFeedback(`Deskewed pages (${res.summary}).`);
      };
      return;
    }

    if (toolId === 'Protect PDF') {
      bodyEl.innerHTML = `
        <div class="grid grid-cols-2 gap-2">
          <label>Open Password *<input id="dProtUser" type="password" class="mt-1 w-full p-1.5 border rounded" /></label>
          <label>Owner Password<input id="dProtOwn" type="password" class="mt-1 w-full p-1.5 border rounded" /></label>
        </div>
        <div class="flex gap-4 font-semibold">
          <label><input id="dProtPrint" type="checkbox" checked /> Allow Print</label>
          <label><input id="dProtCopy" type="checkbox" /> Allow Copy</label>
          <label><input id="dProtMod" type="checkbox" /> Allow Edit</label>
        </div>
        <button id="btnDProtRun" class="px-4 py-2 bg-sky-700 text-white font-bold rounded cursor-pointer">Encrypt RC4-128 & Save PDF</button>
      `;
      bodyEl.querySelector('#btnDProtRun').onclick = async () => {
        const pw = bodyEl.querySelector('#dProtUser').value;
        if (!pw) { setModalFeedback('Enter an Open Password.', true); return; }
        const enc = await Suite.protectPdfWithPassword(doc.sourceBytes, {
          userPassword: pw,
          ownerPassword: bodyEl.querySelector('#dProtOwn').value || `${pw}_owner`,
          allowPrint: bodyEl.querySelector('#dProtPrint').checked,
          allowCopy: bodyEl.querySelector('#dProtCopy').checked,
          allowModify: bodyEl.querySelector('#dProtMod').checked,
        });
        await saveOutputFile(enc, `${baseName}_protected.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
        setModalFeedback('Saved RC4-128 password-protected PDF.');
      };
      return;
    }

    if (toolId === 'Watermark' || toolId === 'Add Watermark' || toolId === 'Image Watermark') {
      bodyEl.innerHTML = `
        <div class="space-y-3">
          <div class="grid grid-cols-3 gap-2">
            <label class="col-span-2">Text Watermark<input id="dWmText" value="CONFIDENTIAL" class="mt-1 w-full p-1.5 border rounded" /></label>
            <label>Color<input id="dWmCol" type="color" value="#dc2626" class="mt-1 w-full h-8 p-0 border rounded" /></label>
          </div>
          <button id="btnDWmText" class="px-3.5 py-1.5 bg-purple-600 text-white font-bold rounded cursor-pointer">Apply Text Watermark</button>
          <div class="border-t pt-2.5">
            <label class="font-bold block mb-1">Or Choose Image / Logo Watermark (PNG/JPG):</label>
            <input id="dWmImg" type="file" accept="image/*" class="text-xs" />
          </div>
        </div>
      `;
      bodyEl.querySelector('#btnDWmText').onclick = () => {
        const txt = bodyEl.querySelector('#dWmText').value.trim();
        if (!txt) return;
        const wm = { id: `wm_${Date.now()}`, pageNum: doc.pageNumber, text: txt, fontSize: 40, opacity: 0.28, angleDeg: 30, colorHex: bodyEl.querySelector('#dWmCol').value };
        doc.edits.watermarks.push(wm);
        window.renderActiveOverlays();
        setModalFeedback(`Added watermark "${txt}".`);
      };
      bodyEl.querySelector('#dWmImg').onchange = (e) => {
        const f = e.target.files[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          doc.edits.imageWatermarks = [{ dataUrl: String(r.result), opacity: 0.24, widthRatio: 0.36 }];
          window.renderActiveOverlays();
          setModalFeedback(`Applied image watermark "${f.name}".`);
        };
        r.readAsDataURL(f);
      };
      return;
    }

    if (toolId === 'Bates Numbering') {
      bodyEl.innerHTML = `
        <div class="grid grid-cols-3 gap-2">
          <label>Prefix<input id="dBatesPfx" value="DOC-" class="mt-1 w-full p-1.5 border rounded" /></label>
          <label>Start #<input id="dBatesStart" type="number" value="1" class="mt-1 w-full p-1.5 border rounded" /></label>
          <label>Digits<input id="dBatesDig" type="number" value="6" class="mt-1 w-full p-1.5 border rounded" /></label>
        </div>
        <label class="block">Optional Multiple PDFs (for Batch ZIP):<input id="dBatesBatch" type="file" multiple accept=".pdf" class="mt-1 block text-xs" /></label>
        <button id="btnDBatesRun" class="px-4 py-2 bg-fuchsia-600 text-white font-bold rounded cursor-pointer">Apply Bates Stamps</button>
      `;
      bodyEl.querySelector('#btnDBatesRun').onclick = async () => {
        const pfx = bodyEl.querySelector('#dBatesPfx').value;
        let nextNum = Number(bodyEl.querySelector('#dBatesStart').value || 1);
        const digits = Number(bodyEl.querySelector('#dBatesDig').value || 6);
        const batchFiles = Array.from(bodyEl.querySelector('#dBatesBatch').files || []);
        if (batchFiles.length > 0) {
          const entries = [];
          for (const f of batchFiles) {
            const res = await Suite.applyBatesNumbering(new Uint8Array(await f.arrayBuffer()), { prefix: pfx, startNumber: nextNum, digits });
            nextNum = res.nextStartNumber;
            entries.push({ name: f.name.replace(/\.pdf$/i, '_bates.pdf'), data: res.bytes });
          }
          await saveOutputFile(Suite.createZipArchive(entries), 'Bates_Stamped_Batch.zip', []);
          setModalFeedback(`Stamped ${entries.length} PDFs up to #${nextNum - 1}.`);
        } else if (doc) {
          const res = await Suite.applyBatesNumbering(doc.sourceBytes, { prefix: pfx, startNumber: nextNum, digits });
          await reloadPdfIntoDesktop(res.bytes, `${baseName}_bates.pdf`);
          await saveOutputFile(res.bytes, `${baseName}_bates.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
          setModalFeedback(`Applied Bates stamps through #${res.nextStartNumber - 1}.`);
        }
      };
      return;
    }

    if (toolId === 'HTML to PDF' || toolId === 'Word to PDF') {
      if (toolId === 'HTML to PDF') {
        bodyEl.innerHTML = `
          <textarea id="dHtmlSrc" rows="7" class="w-full p-2 border rounded font-mono text-xs"><h1>PDFforWORK Document</h1><p>Offline HTML to PDF export ready.</p></textarea>
          <button id="btnDHtmlRun" class="px-4 py-2 bg-violet-600 text-white font-bold rounded cursor-pointer">Convert HTML & Open PDF</button>
        `;
        bodyEl.querySelector('#btnDHtmlRun').onclick = async () => {
          const out = await Suite.convertHtmlToPdf(bodyEl.querySelector('#dHtmlSrc').value);
          await reloadPdfIntoDesktop(out, 'HTML_Converted.pdf');
          await saveOutputFile(out, 'HTML_Converted.pdf', [{ name: 'PDF', extensions: ['pdf'] }]);
          setModalFeedback('Converted HTML to PDF cleanly.');
        };
      } else {
        bodyEl.innerHTML = `
          <p>Choose a Microsoft Word <code>.docx</code> file to convert directly to PDF offline:</p>
          <input id="dDocxInput" type="file" accept=".docx" class="block text-xs" />
        `;
        bodyEl.querySelector('#dDocxInput').onchange = async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          const out = await Suite.convertDocxBytesToPdf(new Uint8Array(await f.arrayBuffer()));
          const outName = f.name.replace(/\.docx$/i, '') + '.pdf';
          await reloadPdfIntoDesktop(out, outName);
          await saveOutputFile(out, outName, [{ name: 'PDF', extensions: ['pdf'] }]);
          setModalFeedback(`Converted ${f.name} -> ${outName}.`);
        };
      }
      return;
    }

    if (toolId === 'Rename PDF') {
      (async () => {
        const pTexts = await extractAllDocTextPages(doc);
        const suggested = Suite.suggestSmartFilename(pTexts, '{heading}_{date}');
        bodyEl.innerHTML = `
          <label class="font-bold block">Suggested Filename:<input id="dRenameVal" value="${suggested}" class="mt-1 w-full p-2 border rounded font-semibold" /></label>
          <button id="btnDRenameSave" class="px-4 py-2 bg-pink-700 text-white font-bold rounded cursor-pointer">Save With New Name</button>
        `;
        bodyEl.querySelector('#btnDRenameSave').onclick = async () => {
          const name = bodyEl.querySelector('#dRenameVal').value.trim() || suggested;
          doc.fileName = name.endsWith('.pdf') ? name : `${name}.pdf`;
          await saveOutputFile(doc.sourceBytes, doc.fileName, [{ name: 'PDF', extensions: ['pdf'] }]);
          setModalFeedback(`Renamed and saved ${doc.fileName}.`);
        };
      })();
      return;
    }

    if (toolId === 'Repair PDF') {
      bodyEl.innerHTML = `
        <div class="flex gap-2">
          ${doc ? '<button id="btnDRepCur" class="px-3.5 py-2 bg-teal-600 text-white font-bold rounded cursor-pointer">Repair Current PDF</button>' : ''}
          <label class="px-3.5 py-2 border border-teal-600 text-teal-700 font-bold rounded cursor-pointer">Upload Damaged .PDF<input id="dRepFile" type="file" accept=".pdf" class="hidden" /></label>
        </div>
      `;
      const curBtn = bodyEl.querySelector('#btnDRepCur');
      if (curBtn) {
        curBtn.onclick = async () => {
          const res = await Suite.repairPdfBytes(doc.sourceBytes);
          await reloadPdfIntoDesktop(res.bytes, `${baseName}_repaired.pdf`);
          setModalFeedback(`Repaired ${res.pageCount} page(s).`);
        };
      }
      bodyEl.querySelector('#dRepFile').onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        const res = await Suite.repairPdfBytes(new Uint8Array(await f.arrayBuffer()));
        const outName = f.name.replace(/\.pdf$/i, '') + '_repaired.pdf';
        await reloadPdfIntoDesktop(res.bytes, outName);
        await saveOutputFile(res.bytes, outName, [{ name: 'PDF', extensions: ['pdf'] }]);
        setModalFeedback(`Recovered ${res.pageCount} page(s) from ${f.name}.`);
      };
      return;
    }

    if (toolId === 'Flatten PDF' || toolId === 'Remove Annotations' || toolId === 'Create Forms') {
      bodyEl.innerHTML = `
        <div class="space-y-3">
          ${toolId === 'Create Forms' ? `
            <div class="flex gap-2 items-center">
              <select id="dFormType" class="p-1.5 border rounded font-semibold"><option value="text">Text Field</option><option value="checkbox">Checkbox</option><option value="dropdown">Dropdown</option></select>
              <input id="dFormName" value="${uiState.formName}" placeholder="Field Name" class="p-1.5 border rounded" />
              <button id="btnDFormPlace" class="px-3 py-1.5 bg-indigo-600 text-white font-bold rounded cursor-pointer">Click Page to Place</button>
            </div>
          ` : ''}
          ${toolId === 'Flatten PDF' ? `<button id="btnDFlatten" class="px-4 py-2 bg-cyan-700 text-white font-bold rounded cursor-pointer">Flatten Forms & Read-Only Save</button>` : ''}
          ${toolId === 'Remove Annotations' ? `<button id="btnDStripAnnots" class="px-4 py-2 bg-rose-700 text-white font-bold rounded cursor-pointer">Strip All Highlights, Links, Shapes & /Annots</button>` : ''}
        </div>
      `;
      if (bodyEl.querySelector('#btnDFormPlace')) {
        bodyEl.querySelector('#btnDFormPlace').onclick = () => {
          uiState.formType = bodyEl.querySelector('#dFormType').value;
          uiState.formName = bodyEl.querySelector('#dFormName').value || 'field';
          modal.classList.add('hidden');
          setActiveTool('create-forms');
        };
      }
      if (bodyEl.querySelector('#btnDFlatten')) {
        bodyEl.querySelector('#btnDFlatten').onclick = async () => {
          const out = await Suite.applyExtendedPdfOperations(doc.sourceBytes, {
            formFields: doc.edits.formFields,
            formValues: doc.edits.formValues,
            flatten: true,
          });
          await reloadPdfIntoDesktop(out, `${baseName}_flattened.pdf`);
          await saveOutputFile(out, `${baseName}_flattened.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
          setModalFeedback('Flattened all interactive fields permanently.');
        };
      }
      if (bodyEl.querySelector('#btnDStripAnnots')) {
        bodyEl.querySelector('#btnDStripAnnots').onclick = async () => {
          doc.edits.highlights = [];
          doc.edits.redactions = [];
          doc.edits.shapes = [];
          doc.edits.links = [];
          doc.edits.formFields = [];
          const out = await Suite.applyExtendedPdfOperations(doc.sourceBytes, { removeAllAnnotations: true });
          await reloadPdfIntoDesktop(out, `${baseName}_clean.pdf`);
          setModalFeedback('Removed all canvas and native PDF annotations.');
        };
      }
    }
  }

  function renderDesktopSuiteOverlays() {
    const doc = getActiveDoc();
    const hlLayer = document.getElementById('shapesLayer');
    if (!doc || !hlLayer) return;
    const baseVp = doc.pageViewports[doc.pageNumber];
    if (!baseVp) return;
    const wPx = baseVp.width * (doc.scale || 1);
    const hPx = baseVp.height * (doc.scale || 1);

    (doc.edits.shapes || []).filter((s) => s.pageNumber === doc.pageNumber).forEach((sh) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 100 100');
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.style.position = 'absolute';
      svg.style.left = `${sh.xRatio * 100}%`;
      svg.style.top = `${sh.yRatio * 100}%`;
      svg.style.width = `${sh.widthRatio * 100}%`;
      svg.style.height = `${sh.heightRatio * 100}%`;
      svg.style.pointerEvents = 'auto';
      svg.style.cursor = 'pointer';
      const col = sh.strokeColor || '#2563eb';
      if (sh.kind === 'circle') svg.innerHTML = `<ellipse cx="50" cy="50" rx="48" ry="48" fill="${col}" fill-opacity="0.14" stroke="${col}" stroke-width="4" />`;
      else if (sh.kind === 'line') svg.innerHTML = `<line x1="2" y1="50" x2="98" y2="50" stroke="${col}" stroke-width="5" />`;
      else if (sh.kind === 'arrow') svg.innerHTML = `<line x1="2" y1="50" x2="92" y2="50" stroke="${col}" stroke-width="5" /><polyline points="75,20 96,50 75,80" fill="none" stroke="${col}" stroke-width="5" />`;
      else svg.innerHTML = `<rect x="2" y="2" width="96" height="96" fill="${col}" fill-opacity="0.14" stroke="${col}" stroke-width="4" />`;
      svg.ondblclick = (ev) => {
        ev.stopPropagation();
        doc.edits.shapes = doc.edits.shapes.filter((x) => x.id !== sh.id);
        window.renderActiveOverlays();
      };
      hlLayer.appendChild(svg);
    });

    (doc.edits.links || []).filter((l) => l.pageNumber === doc.pageNumber).forEach((lnk) => {
      const el = document.createElement('a');
      el.href = lnk.url;
      el.textContent = lnk.url;
      el.className = 'absolute pointer-events-auto border border-dashed border-blue-500 bg-blue-500/10 text-[10px] font-bold text-blue-700 px-1 truncate flex items-center';
      el.style.left = `${lnk.xRatio * 100}%`;
      el.style.top = `${lnk.yRatio * 100}%`;
      el.style.width = `${lnk.widthRatio * 100}%`;
      el.style.height = `${lnk.heightRatio * 100}%`;
      el.onclick = (ev) => ev.preventDefault();
      hlLayer.appendChild(el);
    });

    (doc.edits.formFields || []).filter((ff) => ff.pageNumber === doc.pageNumber).forEach((ff) => {
      const wrap = document.createElement('div');
      wrap.className = 'absolute pointer-events-auto bg-indigo-50/90 border border-indigo-500 rounded flex items-center px-1 text-[11px] font-semibold';
      wrap.style.left = `${ff.xRatio * wPx}px`;
      wrap.style.top = `${ff.yRatio * hPx}px`;
      wrap.style.width = `${ff.widthRatio * wPx}px`;
      wrap.style.height = `${ff.heightRatio * hPx}px`;
      if (ff.type === 'checkbox') {
        wrap.innerHTML = `<input type="checkbox" ${ff.checked ? 'checked' : ''} />`;
        wrap.querySelector('input').onchange = (ev) => { ff.checked = ev.target.checked; };
      } else {
        wrap.innerHTML = `<input value="${ff.value || ''}" placeholder="${ff.name}" class="w-full bg-transparent outline-none" />`;
        wrap.querySelector('input').oninput = (ev) => { ff.value = ev.target.value; };
      }
      hlLayer.appendChild(wrap);
    });

    (doc.edits.imageWatermarks || []).forEach((iw) => {
      const wrap = document.createElement('div');
      wrap.className = 'absolute inset-0 flex items-center justify-center pointer-events-none select-none';
      wrap.innerHTML = `<img src="${iw.dataUrl}" style="opacity:${iw.opacity ?? 0.24};width:${(iw.widthRatio || 0.36) * 100}%;" class="object-contain" />`;
      hlLayer.appendChild(wrap);
    });
  }

  async function applyDesktopExtendedOnSave(compiledBytes, edits) {
    if (!Suite || typeof Suite.applyExtendedPdfOperations !== 'function') return compiledBytes;
    const hasExt =
      edits.removeAnnotsOnSave ||
      edits.flattenOnSave ||
      (edits.shapes && edits.shapes.length > 0) ||
      (edits.links && edits.links.length > 0) ||
      (edits.formFields && edits.formFields.length > 0) ||
      (edits.bookmarks && edits.bookmarks.length > 0) ||
      (edits.imageWatermarks && edits.imageWatermarks.length > 0);
    if (!hasExt) return compiledBytes;
    return await Suite.applyExtendedPdfOperations(compiledBytes, {
      removeAllAnnotations: edits.removeAnnotsOnSave,
      shapes: edits.shapes,
      links: edits.links,
      formFields: edits.formFields,
      formValues: edits.formValues,
      bookmarks: (edits.bookmarks || []).map((b) => ({ title: b.title, pageNumber: b.pageNumber || b.pageNum })),
      imageWatermarks: edits.imageWatermarks,
      flatten: edits.flattenOnSave,
      compressStreams: true,
    });
  }

  function handleCanvasPlacementClick(doc, xRatio, yRatio) {
    if (AppState.activeTool === 'add-shape') {
      const sh = {
        id: `sh_${Date.now()}`,
        pageNumber: doc.pageNumber,
        kind: uiState.shapeKind,
        xRatio,
        yRatio,
        widthRatio: 0.18,
        heightRatio: uiState.shapeKind === 'line' || uiState.shapeKind === 'arrow' ? 0.04 : 0.09,
        strokeColor: uiState.shapeColor,
        strokeWidth: 2,
      };
      doc.edits.shapes.push(sh);
      pushHistoryAction({
        label: 'Add Shape',
        undo: () => { doc.edits.shapes = doc.edits.shapes.filter((x) => x.id !== sh.id); },
        redo: () => { doc.edits.shapes.push(sh); },
      });
      setActiveTool('select');
      window.renderActiveOverlays();
      return true;
    }
    if (AppState.activeTool === 'add-link') {
      const lnk = {
        id: `lnk_${Date.now()}`,
        pageNumber: doc.pageNumber,
        xRatio,
        yRatio,
        widthRatio: 0.24,
        heightRatio: 0.036,
        url: uiState.linkUrl,
      };
      doc.edits.links.push(lnk);
      pushHistoryAction({
        label: 'Add Link',
        undo: () => { doc.edits.links = doc.edits.links.filter((x) => x.id !== lnk.id); },
        redo: () => { doc.edits.links.push(lnk); },
      });
      setActiveTool('select');
      window.renderActiveOverlays();
      return true;
    }
    if (AppState.activeTool === 'create-forms') {
      const ff = {
        id: `ff_${Date.now()}`,
        pageNumber: doc.pageNumber,
        type: uiState.formType,
        name: `${uiState.formName}_${(doc.edits.formFields || []).length + 1}`,
        xRatio,
        yRatio,
        widthRatio: uiState.formType === 'checkbox' ? 0.035 : 0.24,
        heightRatio: uiState.formType === 'checkbox' ? 0.028 : 0.038,
        value: uiState.formType === 'dropdown' ? 'Option A' : '',
        options: uiState.formType === 'dropdown' ? ['Option A', 'Option B', 'Option C'] : undefined,
        checked: false,
      };
      doc.edits.formFields.push(ff);
      setActiveTool('select');
      window.renderActiveOverlays();
      return true;
    }
    return false;
  }

  async function runAction(toolName) {
    const doc = getActiveDoc();
    if (toolName === 'PDF to PPT') {
      if (!doc) { window.showStatus('Open a PDF first.'); return; }
      const pptx = await renderAllPagesToPptx(doc);
      await saveOutputFile(pptx, doc.fileName.replace(/\.pdf$/i, '.pptx'), [{ name: 'PowerPoint', extensions: ['pptx'] }]);
      window.showStatus('Exported PowerPoint .pptx presentation cleanly.');
      return true;
    }
    if (toolName === 'Create Bookmarks') {
      if (window.PDFForWorkApp) window.PDFForWorkApp.toggleSideDrawer('bookmarks', true);
      return true;
    }
    if (toolName === 'Add Shapes') {
      const kind = await new Promise((resolve) => {
        const modal = ensureModalRoot();
        modal.querySelector('#suiteModalTitle').textContent = 'Add Vector Shape';
        const b = modal.querySelector('#suiteModalBody');
        b.innerHTML = `<select id="dShKind" class="w-full p-2 border rounded font-bold"><option value="rect">Rectangle</option><option value="circle">Circle</option><option value="line">Line</option><option value="arrow">Arrow</option></select><button id="btnDShGo" class="px-4 py-2 bg-cyan-600 text-white font-bold rounded cursor-pointer">Pick Shape & Click Page</button>`;
        modal.classList.remove('hidden');
        b.querySelector('#btnDShGo').onclick = () => {
          const val = b.querySelector('#dShKind').value;
          modal.classList.add('hidden');
          resolve(val);
        };
      });
      uiState.shapeKind = kind;
      setActiveTool('add-shape');
      return true;
    }
    if (toolName === 'Add Link') {
      window.PDFForWorkApp && window.openInputModal
        ? null
        : null;
      const modal = ensureModalRoot();
      modal.querySelector('#suiteModalTitle').textContent = 'Add Clickable Link';
      const b = modal.querySelector('#suiteModalBody');
      b.innerHTML = `<input id="dLnkIn" value="${uiState.linkUrl}" class="w-full p-2 border rounded" /><button id="btnDLnkGo" class="px-4 py-2 bg-indigo-600 text-white font-bold rounded cursor-pointer">Click Page to Place Link</button>`;
      modal.classList.remove('hidden');
      b.querySelector('#btnDLnkGo').onclick = () => {
        uiState.linkUrl = b.querySelector('#dLnkIn').value || 'https://pdfforwork.example';
        modal.classList.add('hidden');
        setActiveTool('add-link');
      };
      return true;
    }
    const modalTools = [
      'Split Suite', 'Split PDF', 'Split By Pages', 'Split By Size', 'Split By Bookmarks', 'Split In Half', 'Split By Text',
      'Alternate & Mix', 'Organize Pages', 'Crop PDF', 'Resize PDF', 'Compress PDF', 'Deskew', 'Protect PDF',
      'Watermark', 'Add Watermark', 'Image Watermark', 'Bates Numbering', 'HTML to PDF', 'Word to PDF',
      'Rename PDF', 'Repair PDF', 'Flatten PDF', 'Remove Annotations', 'Create Forms',
    ];
    if (modalTools.includes(toolIdOrName(toolName))) {
      openDesktopSuiteModal(toolIdOrName(toolName));
      return true;
    }
    return false;
  }

  function toolIdOrName(n) {
    return n;
  }

  window.PDFForWorkSuiteUI = {
    openDesktopSuiteModal,
    renderDesktopSuiteOverlays,
    applyDesktopExtendedOnSave,
    handleCanvasPlacementClick,
    runAction,
  };
})();
