/**
 * PDFforWORK High-DPI Vector Viewer, Multi-Tab Manager, Continuous Zoom & Live Search
 */
(function () {
  const { AppState, createEmptyEdits, getActiveDoc, addRecentFile, updateUndoRedoButtons } = window.PDFForWorkState;

  let zoomDebounce = null;
  let pageTextCache = new Map(); // pageNum -> items

  function genId(prefix = 'id') {
    return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
  }

  async function loadPdfFromBytes(rawBytes, fileName, filePath = '') {
    try {
      const cleanName = fileName || 'Document.pdf';
      const existing = AppState.openDocuments.find((d) =>
        (filePath && d.filePath === filePath) || (!filePath && d.fileName === cleanName)
      );
      if (existing) {
        await switchDocumentTab(existing.id);
        return existing;
      }

      // Always keep an immutable Uint8Array clone so PDF.js worker never detaches our source bytes
      const sourceBytes = rawBytes instanceof Uint8Array
        ? rawBytes.slice()
        : new Uint8Array(rawBytes.slice(0));

      const docItem = {
        id: genId('doc'),
        fileName: cleanName,
        filePath,
        sourceBytes,
        pdfDoc: null,
        loadingPromise: null,
        pageNumber: 1,
        scale: null,
        dirty: false,
        pageViewports: {}, // pageNum -> scale-1.0 viewport
        textItemsByPage: {}, // pageNum -> native text items
        fontMetaByPage: {},  // pageNum -> styles map
        ocrPages: {},        // pageNum -> synthesized OCR text items
        edits: createEmptyEdits(),
        undoStack: [],
        redoStack: [],
      };

      AppState.openDocuments.push(docItem);
      addRecentFile(cleanName, filePath);
      await switchDocumentTab(docItem.id);
      return docItem;
    } catch (err) {
      console.error('Error loading PDF:', err);
      window.showStatus(`Failed to load PDF: ${err.message}`);
      return null;
    }
  }

  async function switchDocumentTab(docId) {
    const targetDoc = AppState.openDocuments.find((d) => d.id === docId);
    if (!targetDoc) return;

    const scrollContainer = document.getElementById('workspaceScrollContainer');
    const prevDoc = getActiveDoc();
    if (prevDoc && scrollContainer) {
      prevDoc.scrollTop = scrollContainer.scrollTop;
    }

    AppState.activeDocId = docId;
    AppState.selectedObject = null;
    renderDocumentTabsBar();

    try {
      if (!targetDoc.pdfDoc) {
        if (!targetDoc.loadingPromise) {
          const workerCopy = targetDoc.sourceBytes.slice();
          const task = pdfjsLib.getDocument({
            data: workerCopy,
            cMapUrl: './vendor/pdfjs/cmaps/',
            cMapPacked: true,
          });
          targetDoc.loadingPromise = task.promise;
        }
        targetDoc.pdfDoc = await targetDoc.loadingPromise;
      }

      document.getElementById('welcomeScreen').classList.add('hidden');
      document.getElementById('canvasContainer').classList.remove('hidden');

      if (targetDoc.scale === null) {
        const firstPage = await targetDoc.pdfDoc.getPage(1);
        const baseVp = firstPage.getViewport({ scale: 1.0 });
        const availW = Math.max((scrollContainer ? scrollContainer.clientWidth : window.innerWidth) - 96, 480);
        const fitScale = availW / (baseVp.width || 612);
        targetDoc.scale = Math.min(Math.max(fitScale, 1.05), 2.15);
      }

      updateHeaderControls(targetDoc);
      await renderActivePage();
      populatePrefaceDrawer();
      populateThumbnails();
      if (typeof window.renderCommentsList === 'function') window.renderCommentsList();
      if (typeof window.renderBookmarksList === 'function') window.renderBookmarksList();
      updateUndoRedoButtons();
      window.showStatus(`Active Document: ${targetDoc.fileName} (${targetDoc.pdfDoc.numPages} page${targetDoc.pdfDoc.numPages === 1 ? '' : 's'})`);
    } catch (err) {
      console.error('Error opening PDF tab:', err);
      window.showStatus(`Could not open PDF: ${err.message}`);
    }
  }

  function closeDocumentTab(docId, event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    AppState.openDocuments = AppState.openDocuments.filter((d) => d.id !== docId);
    if (AppState.openDocuments.length === 0) {
      AppState.activeDocId = null;
      document.getElementById('welcomeScreen').classList.remove('hidden');
      document.getElementById('canvasContainer').classList.add('hidden');
      document.getElementById('docTitle').textContent = 'No Document Opened - PDFforWORK Desktop';
      document.getElementById('pageCountText').textContent = '';
      renderDocumentTabsBar();
      updateUndoRedoButtons();
      window.showStatus('Ready — Open a PDF to view, edit, OCR, or verify signatures.');
    } else if (AppState.activeDocId === docId) {
      switchDocumentTab(AppState.openDocuments[AppState.openDocuments.length - 1].id);
    } else {
      renderDocumentTabsBar();
    }
  }

  function updateHeaderControls(doc) {
    document.getElementById('docTitle').textContent = doc.fileName;
    document.getElementById('zoomLabel').textContent = `${Math.round((doc.scale || 1) * 100)}%`;
    document.getElementById('pageJumpInput').value = String(doc.pageNumber);
    document.getElementById('pageJumpInput').max = String(doc.pdfDoc.numPages);
    document.getElementById('pageJumpTotal').textContent = `of ${doc.pdfDoc.numPages}`;
    document.getElementById('pageCountText').textContent = `Page ${doc.pageNumber} of ${doc.pdfDoc.numPages}`;
  }

  function renderDocumentTabsBar() {
    const bar = document.getElementById('documentTabsBar');
    if (!bar) return;
    if (AppState.openDocuments.length === 0) {
      bar.classList.add('hidden');
      bar.classList.remove('flex');
      bar.innerHTML = '';
      return;
    }
    bar.classList.remove('hidden');
    bar.classList.add('flex');
    bar.innerHTML = '';

    AppState.openDocuments.forEach((doc) => {
      const tab = document.createElement('div');
      tab.className = `doc-tab ${doc.id === AppState.activeDocId ? 'active' : ''}`;
      tab.innerHTML = `
        <i class="fa-solid fa-file-pdf text-red-600 shrink-0"></i>
        <span class="truncate">${escapeHtml(doc.fileName)}${doc.dirty ? ' *' : ''}</span>
        <span class="doc-tab-close" title="Close"><i class="fa-solid fa-xmark text-[10px]"></i></span>
      `;
      tab.addEventListener('click', () => switchDocumentTab(doc.id));
      tab.querySelector('.doc-tab-close').addEventListener('click', (e) => closeDocumentTab(doc.id, e));
      bar.appendChild(tab);
    });
  }

  async function renderActivePage() {
    const doc = getActiveDoc();
    if (!doc || !doc.pdfDoc) return;

    AppState.renderSeq += 1;
    const seq = AppState.renderSeq;

    if (AppState.currentRenderTask && typeof AppState.currentRenderTask.cancel === 'function') {
      try {
        AppState.currentRenderTask.cancel();
        await AppState.currentRenderTask.promise.catch(() => {});
      } catch {}
    }
    if (seq !== AppState.renderSeq) return;

    const pageNum = doc.pageNumber;
    const basePage = await doc.pdfDoc.getPage(pageNum);
    if (seq !== AppState.renderSeq) return;
    const renderPage = (doc.livePdfDoc && doc.edits.editedTexts.length > 0)
      ? await doc.livePdfDoc.getPage(pageNum)
      : basePage;
    if (seq !== AppState.renderSeq) return;

    const addedRot = doc.edits.rotations[pageNum] || 0;
    const baseVp = basePage.getViewport({ scale: 1.0, rotation: (basePage.rotate + addedRot) % 360 });
    doc.pageViewports[pageNum] = baseVp;

    const viewport = renderPage.getViewport({ scale: doc.scale, rotation: (renderPage.rotate + addedRot) % 360 });
    const outputScale = Math.max(window.devicePixelRatio || 1, 2.5);

    const canvas = document.getElementById('pdfCanvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    canvas.width = Math.floor(viewport.width * outputScale);
    canvas.height = Math.floor(viewport.height * outputScale);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;

    const overlayBox = document.getElementById('pageOverlayBox');
    overlayBox.style.width = `${Math.floor(viewport.width)}px`;
    overlayBox.style.height = `${Math.floor(viewport.height)}px`;
    overlayBox.style.transform = 'none';

    const renderContext = {
      canvasContext: ctx,
      transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null,
      viewport,
    };

    try {
      AppState.currentRenderTask = renderPage.render(renderContext);
      await AppState.currentRenderTask.promise;
    } catch (err) {
      if (err && (err.name === 'RenderingCancelledException' || err.message === 'Rendering cancelled')) return;
      console.warn('Render error:', err);
      return;
    }
    if (seq !== AppState.renderSeq) return;

    updateHeaderControls(doc);
    window.currentPageViewport = viewport;
    window.currentBaseViewport = baseVp;
    window.currentCanvasOutputScale = outputScale;

    if (!doc.textItemsByPage[pageNum] || doc.textItemsByPage[pageNum].length === 0) {
      try {
        const textContent = await basePage.getTextContent();
        doc.textItemsByPage[pageNum] = textContent.items || [];
        const metaStyles = { ...(textContent.styles || {}) };
        for (const fKey of Object.keys(metaStyles)) {
          try {
            if (basePage.commonObjs && basePage.commonObjs.has(fKey)) {
              const co = basePage.commonObjs.get(fKey);
              metaStyles[fKey] = {
                ...metaStyles[fKey],
                fontFamily: `${co?.name || ''} ${metaStyles[fKey]?.fontFamily || ''}`.trim(),
                isBold: Boolean(co?.bold || co?.black),
                isItalic: Boolean(co?.italic),
              };
            }
          } catch {}
        }
        doc.fontMetaByPage[pageNum] = metaStyles;
      } catch (e) {
        doc.textItemsByPage[pageNum] = [];
        doc.fontMetaByPage[pageNum] = {};
      }
    }

    if (typeof window.renderActiveOverlays === 'function') {
      window.renderActiveOverlays();
    }
    renderSearchHighlightsForPage();
  }

  function convertPdfPointToViewport(txX, txY, viewport = window.currentPageViewport) {
    if (!viewport) {
      const doc = getActiveDoc();
      const s = doc ? doc.scale : 1;
      return [txX * s, txY * s];
    }
    if (typeof viewport.convertToViewportPoint === 'function') {
      return viewport.convertToViewportPoint(txX, txY);
    }
    const [a, b, c, d, e, f] = viewport.transform;
    return [a * txX + c * txY + e, b * txX + d * txY + f];
  }

  function jumpToPage(pageNum) {
    const doc = getActiveDoc();
    if (!doc || !doc.pdfDoc) return;
    const clamped = Math.max(1, Math.min(doc.pdfDoc.numPages, parseInt(pageNum, 10) || 1));
    doc.pageNumber = clamped;
    renderActivePage();
    populatePrefaceDrawer();
    populateThumbnails();
  }

  function changeZoom(delta, cursorEvent = null) {
    const doc = getActiveDoc();
    if (!doc) return;
    const next = Math.max(0.2, Math.min(8.0, (doc.scale || 1.0) + delta));
    doc.scale = next;
    document.getElementById('zoomLabel').textContent = `${Math.round(next * 100)}%`;
    renderActivePage();
  }

  function fitPage() {
    const doc = getActiveDoc();
    if (!doc || !doc.pdfDoc) return;
    const scrollContainer = document.getElementById('workspaceScrollContainer');
    const baseVp = doc.pageViewports[doc.pageNumber];
    if (baseVp && scrollContainer) {
      const availW = Math.max(scrollContainer.clientWidth - 96, 420);
      doc.scale = Math.min(Math.max(availW / baseVp.width, 0.5), 3.0);
    } else {
      doc.scale = 1.25;
    }
    document.getElementById('zoomLabel').textContent = `${Math.round(doc.scale * 100)}%`;
    renderActivePage();
  }

  function setupContinuousZoom() {
    const scrollContainer = document.getElementById('workspaceScrollContainer');
    const overlayBox = document.getElementById('pageOverlayBox');
    if (!scrollContainer || !overlayBox) return;

    let previewRatio = 1;
    let baseScaleOnWheel = null;

    scrollContainer.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      const doc = getActiveDoc();
      if (!doc) return;
      e.preventDefault();

      if (baseScaleOnWheel === null) baseScaleOnWheel = doc.scale || 1;
      const mult = Math.pow(1.0028, -e.deltaY);
      const nextScale = Math.max(0.2, Math.min(8.0, (doc.scale || 1) * mult));
      doc.scale = nextScale;
      previewRatio = nextScale / baseScaleOnWheel;

      const rect = overlayBox.getBoundingClientRect();
      const ox = Math.max(0, e.clientX - rect.left);
      const oy = Math.max(0, e.clientY - rect.top);
      overlayBox.style.transformOrigin = `${ox}px ${oy}px`;
      overlayBox.style.transform = `scale(${previewRatio})`;
      document.getElementById('zoomLabel').textContent = `${Math.round(nextScale * 100)}%`;

      clearTimeout(zoomDebounce);
      zoomDebounce = setTimeout(() => {
        baseScaleOnWheel = null;
        previewRatio = 1;
        renderActivePage();
      }, 140);
    }, { passive: false });
  }

  async function populatePrefaceDrawer() {
    const doc = getActiveDoc();
    const list = document.getElementById('prefaceList');
    if (!list) return;
    if (!doc || !doc.pdfDoc) {
      list.innerHTML = '<div class="text-xs text-slate-400 italic text-center py-6">Open a PDF to view Page Preface & numbers.</div>';
      return;
    }
    list.innerHTML = '';

    try {
      const outline = await doc.pdfDoc.getOutline();
      if (outline && outline.length > 0) {
        for (let idx = 0; idx < outline.length; idx++) {
          const item = outline[idx];
          let targetPage = 1;
          try {
            if (item.dest && Array.isArray(item.dest)) {
              targetPage = (await doc.pdfDoc.getPageIndex(item.dest[0])) + 1;
            }
          } catch {}
          const card = document.createElement('div');
          card.className = `p-2.5 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${targetPage === doc.pageNumber ? 'border-red-500 bg-red-50' : 'border-slate-200 hover:bg-blue-50/60'}`;
          card.innerHTML = `
            <div class="flex items-center gap-2 min-w-0">
              <i class="fa-solid fa-bookmark text-blue-600 shrink-0"></i>
              <span class="text-xs font-semibold text-slate-800 truncate">${escapeHtml(item.title || `Section ${idx + 1}`)}</span>
            </div>
            <span class="bg-blue-100 text-blue-800 text-[10px] font-bold px-2 py-0.5 rounded shrink-0">P.${targetPage}</span>
          `;
          card.onclick = () => jumpToPage(targetPage);
          list.appendChild(card);
        }
        return;
      }
    } catch {}

    for (let i = 1; i <= doc.pdfDoc.numPages; i++) {
      const card = document.createElement('div');
      card.className = `p-2.5 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${i === doc.pageNumber ? 'border-red-500 bg-red-50 font-bold' : 'border-slate-200 hover:bg-slate-50'}`;
      card.innerHTML = `
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-file-lines text-slate-500"></i>
          <div>
            <div class="text-xs font-semibold text-slate-800">${i === 1 ? 'Cover & Title Preface' : `Page ${i} Content`}</div>
            <div class="text-[10px] text-slate-500">Page Number: ${i}</div>
          </div>
        </div>
        <span class="text-[10px] bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded">Page ${i}</span>
      `;
      card.onclick = () => jumpToPage(i);
      list.appendChild(card);
    }
  }

  function populateThumbnails() {
    const doc = getActiveDoc();
    const container = document.getElementById('thumbnailsList');
    if (!container) return;
    container.innerHTML = '';
    if (!doc || !doc.pdfDoc) return;
    for (let i = 1; i <= doc.pdfDoc.numPages; i++) {
      const card = document.createElement('div');
      card.className = `p-2.5 rounded-lg border cursor-pointer flex items-center justify-between transition-all ${i === doc.pageNumber ? 'border-red-500 bg-red-50 font-bold' : 'border-slate-200 hover:bg-slate-50'}`;
      card.innerHTML = `<span class="text-xs text-slate-700">Page ${i}</span><span class="text-[10px] text-slate-400">${doc.edits.deletedPages.includes(i) ? 'Deleted' : ''}</span>`;
      card.onclick = () => jumpToPage(i);
      container.appendChild(card);
    }
  }

  /* ================= REAL MULTI-PAGE LIVE SEARCH ================= */
  async function runDocumentSearch() {
    const doc = getActiveDoc();
    const input = document.getElementById('searchInput');
    const countLabel = document.getElementById('searchCount');
    const query = input ? input.value.trim() : '';

    AppState.search.query = query;
    AppState.search.matches = [];
    AppState.search.currentIndex = -1;

    if (!query || !doc || !doc.pdfDoc) {
      if (countLabel) countLabel.classList.add('hidden');
      renderSearchHighlightsForPage();
      return;
    }

    let regex;
    try {
      const escaped = AppState.search.useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = AppState.search.wholeWord ? `\\b${escaped}\\b` : escaped;
      regex = new RegExp(pattern, AppState.search.caseSensitive ? 'g' : 'gi');
    } catch {
      if (countLabel) {
        countLabel.classList.remove('hidden');
        countLabel.textContent = 'Invalid regex';
      }
      return;
    }

    const totalPages = doc.pdfDoc.numPages;
    for (let p = 1; p <= totalPages; p++) {
      let items = doc.textItemsByPage[p];
      let vp1 = doc.pageViewports[p];
      if (!items || !vp1) {
        const page = await doc.pdfDoc.getPage(p);
        vp1 = page.getViewport({ scale: 1.0 });
        doc.pageViewports[p] = vp1;
        const tc = await page.getTextContent();
        items = tc.items || [];
        doc.textItemsByPage[p] = items;
      }
      const combined = [...items, ...(doc.ocrPages[p] || [])];
      for (const it of combined) {
        if (!it.str) continue;
        regex.lastIndex = 0;
        if (regex.test(it.str)) {
          const tx = it.transform || [12, 0, 0, 12, 0, 0];
          const [vx, vy] = convertPdfPointToViewport(tx[4], tx[5], vp1);
          const h = Math.max(10, it.height || Math.abs(tx[3]) || 12);
          const w = Math.max(14, it.width || it.str.length * (h * 0.55));
          AppState.search.matches.push({
            pageNum: p,
            pdfX: vx,
            pdfTop: vy - h,
            pdfWidth: w,
            pdfHeight: h,
            str: it.str,
          });
        }
      }
    }

    if (countLabel) {
      countLabel.classList.remove('hidden');
      if (AppState.search.matches.length === 0) {
        countLabel.textContent = '0/0';
        window.showStatus(`No matches found for "${query}".`);
      } else {
        AppState.search.currentIndex = 0;
        const first = AppState.search.matches[0];
        countLabel.textContent = `1/${AppState.search.matches.length}`;
        if (first.pageNum !== doc.pageNumber) {
          doc.pageNumber = first.pageNum;
          await renderActivePage();
        } else {
          renderSearchHighlightsForPage();
        }
        window.showStatus(`Found ${AppState.search.matches.length} match(es) for "${query}".`);
      }
    }
  }

  function stepSearchMatch(dir) {
    const doc = getActiveDoc();
    const matches = AppState.search.matches;
    if (!doc || matches.length === 0) return;
    AppState.search.currentIndex = (AppState.search.currentIndex + dir + matches.length) % matches.length;
    const target = matches[AppState.search.currentIndex];
    const countLabel = document.getElementById('searchCount');
    if (countLabel) countLabel.textContent = `${AppState.search.currentIndex + 1}/${matches.length}`;
    if (target.pageNum !== doc.pageNumber) {
      doc.pageNumber = target.pageNum;
      renderActivePage();
    } else {
      renderSearchHighlightsForPage();
    }
  }

  function renderSearchHighlightsForPage() {
    const layer = document.getElementById('searchHighlightsLayer');
    const doc = getActiveDoc();
    if (!layer) return;
    layer.innerHTML = '';
    if (!doc) return;
    const scale = doc.scale || 1;
    AppState.search.matches.forEach((m, idx) => {
      if (m.pageNum !== doc.pageNumber) return;
      const box = document.createElement('div');
      box.className = `search-highlight-box ${idx === AppState.search.currentIndex ? 'active' : ''}`;
      box.style.left = `${m.pdfX * scale}px`;
      box.style.top = `${m.pdfTop * scale}px`;
      box.style.width = `${m.pdfWidth * scale}px`;
      box.style.height = `${m.pdfHeight * scale}px`;
      layer.appendChild(box);
    });
  }

  function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  window.PDFForWorkViewer = {
    genId,
    loadPdfFromBytes,
    switchDocumentTab,
    closeDocumentTab,
    renderDocumentTabsBar,
    renderActivePage,
    convertPdfPointToViewport,
    jumpToPage,
    changeZoom,
    fitPage,
    setupContinuousZoom,
    populatePrefaceDrawer,
    populateThumbnails,
    runDocumentSearch,
    stepSearchMatch,
    renderSearchHighlightsForPage,
    escapeHtml,
  };
})();
