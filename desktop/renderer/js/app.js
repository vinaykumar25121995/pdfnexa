/**
 * PDFNexa Main Desktop Application Coordinator
 */
(function () {
  const ADMIN_EMAIL = 'vinay22y95@gmail.com';
  const desktopAccessState = {
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    adminUnlocked: false,
    adminEmail: null,
    expiresAt: null,
  };

  async function refreshDesktopAccessState() {
    let sysOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (window.pdfForWorkAPI && typeof window.pdfForWorkAPI.isSystemOnline === 'function') {
      try {
        const res = await window.pdfForWorkAPI.isSystemOnline();
        if (typeof res === 'boolean') sysOnline = sysOnline && res;
      } catch {}
    }
    desktopAccessState.online = sysOnline;

    if (window.pdfForWorkAPI && typeof window.pdfForWorkAPI.getAdminOfflineStatus === 'function') {
      try {
        const st = await window.pdfForWorkAPI.getAdminOfflineStatus();
        desktopAccessState.adminUnlocked = Boolean(st && st.unlocked);
        desktopAccessState.adminEmail = st && st.email ? st.email : null;
        desktopAccessState.expiresAt = st && st.expiresAt ? st.expiresAt : null;
      } catch {}
    }

    const badge = document.getElementById('desktopOnlineStatusBadge');
    const adminBtnLbl = document.getElementById('btnDesktopAdminLabel');
    const lockModal = document.getElementById('desktopOfflineLockModal');
    if (badge) {
      if (!desktopAccessState.online && !desktopAccessState.adminUnlocked) {
        badge.className = 'text-rose-600 font-bold';
        badge.innerHTML = '<i class="fa-solid fa-lock mr-1"></i>Offline Locked (2-Mo Release)';
      } else if (!desktopAccessState.online && desktopAccessState.adminUnlocked) {
        badge.className = 'text-emerald-600 font-bold';
        badge.innerHTML = `<i class="fa-solid fa-shield-check mr-1"></i>Admin Offline (${ADMIN_EMAIL})`;
      } else if (desktopAccessState.adminUnlocked) {
        badge.className = 'text-emerald-600 font-semibold';
        badge.innerHTML = '<i class="fa-solid fa-circle-check mr-1"></i>Free Online • Admin Unlocked';
      } else {
        badge.className = 'text-emerald-600 font-semibold';
        badge.innerHTML = '<i class="fa-solid fa-circle-check mr-1"></i>Free Online';
      }
    }
    if (adminBtnLbl) {
      adminBtnLbl.textContent = desktopAccessState.adminUnlocked ? 'Admin Offline ✓' : 'Admin App';
    }
    if (lockModal) {
      if (!desktopAccessState.online && !desktopAccessState.adminUnlocked) {
        lockModal.classList.remove('hidden');
      } else {
        lockModal.classList.add('hidden');
      }
    }
    return desktopAccessState;
  }

  async function canUseDesktopNow(showLockIfBlocked = true) {
    await refreshDesktopAccessState();
    if (desktopAccessState.online || desktopAccessState.adminUnlocked) return true;
    if (showLockIfBlocked) {
      const lockModal = document.getElementById('desktopOfflineLockModal');
      if (lockModal) lockModal.classList.remove('hidden');
      window.showStatus('Offline mode locked for free users until 2-month update. Sign in via Admin App.');
    }
    return false;
  }

  function renderAdminModalState(statusOverride) {
    const modal = document.getElementById('adminAppModal');
    if (!modal) return;
    const banner = document.getElementById('desktopAdminStatusBanner');
    const loginForm = document.getElementById('desktopAdminLoginForm');
    const unlockedBox = document.getElementById('desktopAdminUnlockedActions');
    if (desktopAccessState.adminUnlocked) {
      loginForm?.classList.add('hidden');
      unlockedBox?.classList.remove('hidden');
      if (banner) {
        banner.className = 'p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold';
        banner.textContent = statusOverride || `Unlocked Offline for ${desktopAccessState.adminEmail || ADMIN_EMAIL}`;
      }
    } else {
      loginForm?.classList.remove('hidden');
      unlockedBox?.classList.add('hidden');
      if (banner) {
        banner.className = 'p-2.5 rounded-lg bg-slate-100 text-slate-700 font-semibold';
        banner.textContent = statusOverride || (desktopAccessState.online
          ? 'Online Free Mode Active • Sign in with Authorized Admin credentials for offline access.'
          : 'Offline Mode Locked for free users until 2-month release. Sign in as Authorized Admin.');
      }
    }
  }

  async function openAdminAppModal() {
    await refreshDesktopAccessState();
    const emEl = document.getElementById('desktopAdminEmail');
    const pwEl = document.getElementById('desktopAdminPassword');
    if (!desktopAccessState.adminUnlocked) {
      if (emEl) emEl.value = '';
      if (pwEl) pwEl.value = '';
    }
    renderAdminModalState();
    document.getElementById('adminAppModal')?.classList.remove('hidden');
  }

  const {
    AppState,
    getActiveDoc,
    pushHistoryAction,
    undoEdit,
    redoEdit,
    setActiveTool,
  } = window.PDFForWorkState;
  const {
    genId,
    loadPdfFromBytes,
    renderActivePage,
    jumpToPage,
    changeZoom,
    fitPage,
    setupContinuousZoom,
    populatePrefaceDrawer,
    populateThumbnails,
    runDocumentSearch,
    stepSearchMatch,
    renderDocumentTabsBar,
  } = window.PDFForWorkViewer;
  const {
    renderExistingTextLayer,
    renderFloatingTextLayer,
    createFloatingTextAtPdfCoords,
  } = window.PDFForWorkTextTools;
  const {
    triggerImageSelection,
    handlePickedImageDataUrl,
    renderImagesAndMasksLayer,
    showEditImageMarqueePrompt,
  } = window.PDFForWorkImageTools;
  const {
    openOcrScanner,
    runOcrOnPages,
    initSignatureModal,
    openSignatureModal,
    placeCreatedSignature,
    renderSignaturesLayer,
    verifyActivePdfSignature,
  } = window.PDFForWorkSigOcr;
  const {
    exportEditedPdf,
    mergePdfDocuments,
    extractPdfPages,
    imagesToPdfDocument,
  } = window.PDFForWorkSerializer;
  const {
    buildWordDocFromPages,
    buildCsvFromPages,
    buildPlainTextFromPages,
  } = window.PDFForWorkConverters;

  if (typeof pdfjsLib !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.js';
  }

  window.showStatus = function (msg) {
    const el = document.getElementById('statusText');
    if (el) el.textContent = msg;
  };

  window.clearAllObjectSelections = function (rerender = false) {
    AppState.selectedObject = null;
    const exBar = document.getElementById('existingTextToolbar');
    if (exBar) exBar.style.display = 'none';
    const flBar = document.getElementById('floatingTextToolbar');
    if (flBar) flBar.style.display = 'none';
    const imgBar = document.getElementById('imageToolbar');
    if (imgBar) imgBar.style.display = 'none';
    document.querySelectorAll('.existing-text-item[contenteditable="true"]').forEach((el) => {
      if (typeof el._commitEdit === 'function') el._commitEdit();
      else el.blur();
    });
    document.querySelectorAll('.existing-text-item').forEach((el) => {
      el.style.outline = 'none';
      el.style.zIndex = el.dataset.edited === 'true' ? '26' : '22';
    });
    document.querySelectorAll('[data-fl-box]').forEach((el) => {
      el.style.outline = 'none';
      el.style.zIndex = '40';
      el.querySelectorAll('[data-fl-handle]').forEach((h) => { h.style.display = 'none'; });
    });
    document.querySelectorAll('[data-img-box]').forEach((el) => {
      el.style.outline = 'none';
      el.querySelectorAll('[data-img-ctrl]').forEach((c) => { c.style.display = 'none'; });
    });
    document.querySelectorAll('[data-sig-box]').forEach((el) => {
      el.style.outline = '1px dashed rgba(147, 51, 234, 0.35)';
      el.querySelectorAll('[data-sig-ctrl]').forEach((c) => { c.style.display = 'none'; });
    });
    if (rerender) {
      window.renderActiveOverlays();
    }
  };

  function renderShapesAndMetaLayers() {
    const doc = getActiveDoc();
    const hlLayer = document.getElementById('shapesLayer');
    if (!hlLayer) return;
    hlLayer.innerHTML = '';
    if (!doc) return;
    const scale = doc.scale || 1;

    doc.edits.highlights
      .filter((h) => h.pageNum === doc.pageNumber)
      .forEach((hl) => {
        const div = document.createElement('div');
        div.className = 'absolute pointer-events-auto cursor-pointer hover:outline hover:outline-2 hover:outline-amber-600';
        div.style.left = `${hl.pdfX * scale}px`;
        div.style.top = `${hl.pdfTop * scale}px`;
        div.style.width = `${hl.pdfWidth * scale}px`;
        div.style.height = `${hl.pdfHeight * scale}px`;
        div.style.backgroundColor = hl.colorHex || '#fbbf24';
        div.style.opacity = String(hl.opacity ?? 0.42);
        div.title = hl.aiGenerated
          ? `${hl.aiLabel || 'AI Highlight'}: Click for AI explanation (double-click to remove)`
          : 'Right-click or double-click to remove highlight';
        div.onclick = (e) => {
          if (hl.aiGenerated && window.PDFForWorkAiUI && typeof window.PDFForWorkAiUI.showClickedHighlight === 'function') {
            e.stopPropagation();
            window.PDFForWorkAiUI.showClickedHighlight(hl);
          }
        };
        div.ondblclick = (e) => {
          e.stopPropagation();
          doc.edits.highlights = doc.edits.highlights.filter((x) => x.id !== hl.id);
          pushHistoryAction({
            label: 'Remove Highlight',
            undo: () => doc.edits.highlights.push(hl),
            redo: () => { doc.edits.highlights = doc.edits.highlights.filter((x) => x.id !== hl.id); },
          });
          renderShapesAndMetaLayers();
        };
        hlLayer.appendChild(div);
      });

    doc.edits.redactions
      .filter((r) => r.pageNum === doc.pageNumber)
      .forEach((red) => {
        const div = document.createElement('div');
        div.className = 'absolute pointer-events-auto bg-black cursor-pointer';
        div.style.left = `${red.pdfX * scale}px`;
        div.style.top = `${red.pdfTop * scale}px`;
        div.style.width = `${red.pdfWidth * scale}px`;
        div.style.height = `${red.pdfHeight * scale}px`;
        div.title = 'Double-click to remove redaction';
        div.ondblclick = (e) => {
          e.stopPropagation();
          doc.edits.redactions = doc.edits.redactions.filter((x) => x.id !== red.id);
          pushHistoryAction({
            label: 'Remove Redaction',
            undo: () => doc.edits.redactions.push(red),
            redo: () => { doc.edits.redactions = doc.edits.redactions.filter((x) => x.id !== red.id); },
          });
          renderShapesAndMetaLayers();
        };
        hlLayer.appendChild(div);
      });

    doc.edits.watermarks
      .filter((w) => w.pageNum === doc.pageNumber)
      .forEach((wm) => {
        const div = document.createElement('div');
        div.className = 'absolute inset-0 flex items-center justify-center pointer-events-none select-none';
        div.innerHTML = `<span style="font-size:${(wm.fontSize || 38) * scale}px;color:${wm.colorHex || '#94a3b8'};opacity:${wm.opacity ?? 0.35};transform:rotate(-${wm.angleDeg ?? 30}deg);font-weight:800;letter-spacing:4px;">${wm.text}</span>`;
        hlLayer.appendChild(div);
      });

    doc.edits.pageNumbers
      .filter((pn) => pn.pageNum === doc.pageNumber)
      .forEach((pn) => {
        const div = document.createElement('div');
        div.className = 'absolute bottom-3 left-1/2 -translate-x-1/2 text-slate-600 font-semibold pointer-events-none select-none';
        div.style.fontSize = `${(pn.fontSize || 11) * scale}px`;
        div.textContent = pn.text;
        hlLayer.appendChild(div);
      });

    if (window.PDFForWorkSuiteUI && typeof window.PDFForWorkSuiteUI.renderDesktopSuiteOverlays === 'function') {
      window.PDFForWorkSuiteUI.renderDesktopSuiteOverlays();
    }
  }

  window.renderActiveOverlays = function () {
    renderShapesAndMetaLayers();
    renderImagesAndMasksLayer();
    renderExistingTextLayer();
    renderFloatingTextLayer();
    renderSignaturesLayer();
  };

  /* ==================== SAVE / DOWNLOAD UTILITIES ==================== */
  async function saveBytesOutput(bytes, defaultName, filters) {
    if (window.pdfForWorkAPI && typeof window.pdfForWorkAPI.saveFileDialog === 'function') {
      const res = await window.pdfForWorkAPI.saveFileDialog({
        defaultName,
        filters,
        bytes: Array.from(bytes),
      });
      if (res && res.error) throw new Error(res.error);
      return res;
    }
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { canceled: false, fileName: defaultName };
  }

  async function exportCurrentPdf(forceSaveAs = false) {
    if (!(await canUseDesktopNow(true))) return;
    const doc = getActiveDoc();
    if (!doc) {
      window.showStatus('No PDF open to save.');
      return;
    }
    window.showStatus('Compiling edits and saving PDF...');
    try {
      const exportEdits = { ...doc.edits };
      if (window.PDFForWorkImageTools && typeof window.PDFForWorkImageTools.prepareImagesForPdfExport === 'function') {
        exportEdits.images = await window.PDFForWorkImageTools.prepareImagesForPdfExport(doc.edits.images);
      }
      let pdfBytes = await exportEditedPdf(doc.sourceBytes, exportEdits);
      if (window.PDFForWorkSuiteUI && typeof window.PDFForWorkSuiteUI.applyDesktopExtendedOnSave === 'function') {
        pdfBytes = await window.PDFForWorkSuiteUI.applyDesktopExtendedOnSave(pdfBytes, doc.edits);
      }
      const baseName = doc.fileName.replace(/\.pdf$/i, '') + '_edited.pdf';
      const defaultPath = (!forceSaveAs && doc.savedPath) ? doc.savedPath : baseName;

      if (!forceSaveAs && doc.savedPath && window.pdfForWorkAPI) {
        const direct = await window.pdfForWorkAPI.writeDirectFile({
          filePath: doc.savedPath,
          bytes: Array.from(pdfBytes),
        });
        if (direct && direct.success) {
          doc.dirty = false;
          renderDocumentTabsBar();
          window.showStatus(`Saved changes to ${doc.savedPath}`);
          return;
        }
      }

      const res = await saveBytesOutput(pdfBytes, defaultPath, [{ name: 'PDF Document', extensions: ['pdf'] }]);
      if (res && !res.canceled) {
        doc.savedPath = res.filePath || doc.savedPath;
        doc.dirty = false;
        renderDocumentTabsBar();
        window.showStatus(`Saved PDF successfully: ${res.fileName || defaultPath}`);
      } else {
        window.showStatus('Save canceled.');
      }
    } catch (err) {
      console.error('Export PDF failed:', err);
      window.showStatus(`Error saving PDF: ${err.message}`);
    }
  }

  /* ==================== FILE OPENING ==================== */
  async function openPdfAction(multiple = false) {
    if (!(await canUseDesktopNow(true))) return [];
    if (window.pdfForWorkAPI && typeof window.pdfForWorkAPI.openPdfDialog === 'function') {
      const files = await window.pdfForWorkAPI.openPdfDialog({ multiple });
      for (const f of files) {
        await loadPdfFromBytes(f.bytes, f.fileName, f.filePath);
      }
      return files;
    }
    const input = document.getElementById('fileInput');
    input.value = '';
    input.click();
    return [];
  }

  /* ==================== REUSABLE MODAL PROMPT ==================== */
  function openInputModal(title, label, defaultVal = '', onConfirm) {
    const modal = document.getElementById('inputPromptModal');
    document.getElementById('inputPromptTitle').textContent = title;
    document.getElementById('inputPromptLabel').textContent = label;
    const field = document.getElementById('inputPromptField');
    field.value = defaultVal;
    modal.classList.remove('hidden');
    setTimeout(() => field.focus(), 20);

    document.getElementById('inputPromptOkBtn').onclick = () => {
      modal.classList.add('hidden');
      if (typeof onConfirm === 'function') onConfirm(field.value);
    };
    document.getElementById('inputPromptCancelBtn').onclick = () => modal.classList.add('hidden');
  }

  /* ==================== RIBBON & DRAWERS ==================== */
  function switchRibbonTab(tabName) {
    document.querySelectorAll('.ribbon-tab').forEach((t) => t.classList.remove('active'));
    const activeTab = document.querySelector(`[data-tab="${tabName}"]`);
    if (activeTab) activeTab.classList.add('active');

    document.querySelectorAll('.ribbon-panel').forEach((p) => {
      p.classList.add('hidden');
      p.classList.remove('flex');
    });
    const target = document.getElementById(`panel-${tabName}`);
    if (target) {
      target.classList.remove('hidden');
      target.classList.add('flex');
    }
    toggleToolsDrawer(tabName === 'tools');
  }

  function toggleToolsDrawer(show) {
    const drawer = document.getElementById('allToolsDrawer');
    if (!drawer) return;
    drawer.classList.toggle('hidden', !show);
  }

  const drawers = ['preface', 'thumbnails', 'bookmarks', 'recent', 'comments'];
  function toggleSideDrawer(name, forceState) {
    drawers.forEach((d) => {
      const elem = document.getElementById(`${d}Drawer`);
      const btn = document.getElementById(`dockBtn${d.charAt(0).toUpperCase() + d.slice(1)}`);
      if (!elem) return;
      if (d === name) {
        const show = forceState !== undefined ? forceState : elem.classList.contains('hidden');
        elem.classList.toggle('hidden', !show);
        if (btn) btn.classList.toggle('active', show);
        if (show && d === 'preface') populatePrefaceDrawer();
        if (show && d === 'thumbnails') populateThumbnails();
        if (show && d === 'bookmarks') renderBookmarksList();
        if (show && d === 'comments') renderCommentsList();
        if (show && d === 'recent') renderRecentFiles();
      } else {
        elem.classList.add('hidden');
        if (btn) btn.classList.remove('active');
      }
    });
  }

  window.renderRecentFiles = function () {
    const c = document.getElementById('recentFilesContainer');
    if (!c) return;
    c.innerHTML = '';
    if (AppState.recentFiles.length === 0) {
      c.innerHTML = '<div class="text-xs text-slate-400 italic">No recent files yet.</div>';
      return;
    }
    AppState.recentFiles.forEach((item) => {
      const div = document.createElement('div');
      div.className = 'p-2 rounded border border-slate-200 text-xs flex items-center justify-between bg-slate-50';
      div.innerHTML = `<span class="truncate"><i class="fa-solid fa-file-pdf text-red-500 mr-1.5"></i>${item.name}</span><span class="text-[10px] text-slate-400 shrink-0 ml-2">${item.date}</span>`;
      c.appendChild(div);
    });
  };

  window.renderBookmarksList = function () {
    const doc = getActiveDoc();
    const container = document.getElementById('savedBookmarksContainer');
    if (!container) return;
    container.innerHTML = '';
    if (!doc || doc.edits.bookmarks.length === 0) {
      container.innerHTML = '<div class="text-xs text-slate-400 italic">No bookmarks yet.</div>';
      return;
    }
    doc.edits.bookmarks.forEach((bm) => {
      const card = document.createElement('div');
      card.className = 'p-2 rounded border border-slate-200 hover:bg-red-50 cursor-pointer text-xs flex items-center justify-between';
      card.innerHTML = `<span class="font-semibold text-slate-700 truncate">${bm.title}</span><span class="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded font-bold">P.${bm.pageNum}</span>`;
      card.onclick = () => jumpToPage(bm.pageNum);
      container.appendChild(card);
    });
  };

  function addBookmarkHere() {
    const doc = getActiveDoc();
    if (!doc) { openPdfAction(); return; }
    openInputModal('Add Bookmark', 'Bookmark Title:', `Page ${doc.pageNumber} Bookmark`, (val) => {
      if (!val || !val.trim()) return;
      const bm = { id: genId('bm'), pageNum: doc.pageNumber, title: val.trim() };
      doc.edits.bookmarks.push(bm);
      pushHistoryAction({
        label: 'Add Bookmark',
        undo: () => { doc.edits.bookmarks = doc.edits.bookmarks.filter((b) => b.id !== bm.id); window.renderBookmarksList(); },
        redo: () => { doc.edits.bookmarks.push(bm); window.renderBookmarksList(); },
      });
      window.renderBookmarksList();
      window.showStatus(`Bookmarked Page ${doc.pageNumber}.`);
    });
  }

  window.renderCommentsList = function () {
    const doc = getActiveDoc();
    const c = document.getElementById('commentsList');
    if (!c) return;
    c.innerHTML = '';
    if (!doc || doc.edits.comments.length === 0) {
      c.innerHTML = '<div class="text-xs text-slate-400 italic">No sticky notes added yet.</div>';
      return;
    }
    doc.edits.comments.forEach((cm) => {
      const card = document.createElement('div');
      card.className = 'p-2.5 rounded-lg border border-amber-200 bg-amber-50 text-xs flex flex-col gap-1 cursor-pointer';
      card.innerHTML = `
        <div class="flex items-center justify-between text-[10px] font-bold text-amber-800">
          <span>Page ${cm.pageNum}</span>
          <span>${cm.createdAt}</span>
        </div>
        <div class="text-slate-800">${cm.text}</div>
      `;
      card.onclick = () => jumpToPage(cm.pageNum);
      c.appendChild(card);
    });
  };

  function addComment() {
    const doc = getActiveDoc();
    if (!doc) { openPdfAction(); return; }
    const input = document.getElementById('newCommentInput');
    const txt = input ? input.value.trim() : '';
    if (!txt) {
      toggleSideDrawer('comments', true);
      if (input) input.focus();
      return;
    }
    const cm = { id: genId('cm'), pageNum: doc.pageNumber, text: txt, createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    doc.edits.comments.push(cm);
    if (input) input.value = '';
    pushHistoryAction({
      label: 'Add Comment',
      undo: () => { doc.edits.comments = doc.edits.comments.filter((x) => x.id !== cm.id); window.renderCommentsList(); },
      redo: () => { doc.edits.comments.push(cm); window.renderCommentsList(); },
    });
    window.renderCommentsList();
    window.showStatus(`Added sticky note to Page ${doc.pageNumber}.`);
  }

  /* ==================== CONVERSIONS & ORGANIZE ACTIONS ==================== */
  async function extractAllPagesItems(doc) {
    const pagesItems = [];
    for (let p = 1; p <= doc.pdfDoc.numPages; p++) {
      let items = doc.textItemsByPage[p];
      if (!items) {
        const page = await doc.pdfDoc.getPage(p);
        const tc = await page.getTextContent();
        items = tc.items || [];
        doc.textItemsByPage[p] = items;
      }
      pagesItems.push([...items, ...(doc.ocrPages[p] || [])]);
    }
    return pagesItems;
  }

  async function runToolAction(toolName) {
    toggleToolsDrawer(false);
    const flMenu = document.getElementById('floatingToolsMenu');
    if (flMenu) flMenu.classList.add('hidden');
    if (!(await canUseDesktopNow(true))) return;

    if (window.PDFForWorkSuiteUI && typeof window.PDFForWorkSuiteUI.runAction === 'function') {
      const handled = await window.PDFForWorkSuiteUI.runAction(toolName);
      if (handled) return;
    }

    if (toolName === 'Merge PDF') {
      const files = await openPdfAction(true);
      if (!files || files.length < 2) {
        window.showStatus('Select at least 2 PDF files to merge.');
        return;
      }
      const merged = await mergePdfDocuments(files.map((f) => f.bytes));
      await saveBytesOutput(merged, 'PDFNexa_Merged.pdf', [{ name: 'PDF Document', extensions: ['pdf'] }]);
      window.showStatus(`Merged ${files.length} PDFs successfully.`);
      return;
    }

    if (toolName === 'JPG to PDF') {
      if (window.pdfForWorkAPI && typeof window.pdfForWorkAPI.openImageDialog === 'function') {
        const imgRes = await window.pdfForWorkAPI.openImageDialog();
        if (!imgRes || !imgRes.dataUrl) return;
        const c = document.createElement('canvas');
        const img = new Image();
        img.onload = async () => {
          c.width = img.naturalWidth || 800;
          c.height = img.naturalHeight || 600;
          c.getContext('2d').drawImage(img, 0, 0);
          const pngUrl = c.toDataURL('image/png');
          const outBytes = await imagesToPdfDocument([{ dataUrl: pngUrl }]);
          await saveBytesOutput(outBytes, imgRes.fileName.replace(/\.[^.]+$/, '') + '.pdf', [{ name: 'PDF Document', extensions: ['pdf'] }]);
          window.showStatus('Converted image to PDF successfully.');
        };
        img.src = imgRes.dataUrl;
      }
      return;
    }

    const doc = getActiveDoc();
    if (!doc) {
      await openPdfAction();
      return;
    }

    if (toolName === 'Edit Text') { setActiveTool('edit-text'); return; }
    if (toolName === 'Add Text') { setActiveTool('add-text'); return; }
    if (toolName === 'Edit Image') { setActiveTool('edit-image'); return; }
    if (toolName === 'Add Image') { triggerImageSelection({ mode: 'add' }); return; }
    if (toolName === 'Highlight Text') { setActiveTool('highlight'); return; }
    if (toolName === 'Redact PDF') { setActiveTool('redact'); return; }
    if (toolName === 'Sign PDF') { openSignatureModal(); return; }
    if (toolName === 'Verify Signature') { verifyActivePdfSignature(); return; }
    if (toolName === 'OCR PDF' || toolName === 'OCR Scanner') { openOcrScanner(); return; }

    if (toolName === 'Rotate PDF') {
      const pNum = doc.pageNumber;
      const prevRot = doc.edits.rotations[pNum] || 0;
      const nextRot = (prevRot + 90) % 360;
      doc.edits.rotations[pNum] = nextRot;
      pushHistoryAction({
        label: 'Rotate Page 90°',
        undo: () => { doc.edits.rotations[pNum] = prevRot; renderActivePage(); },
        redo: () => { doc.edits.rotations[pNum] = nextRot; renderActivePage(); },
      });
      await renderActivePage();
      window.showStatus(`Rotated Page ${pNum}.`);
      return;
    }

    if (toolName === 'Add Watermark' || toolName === 'Watermark') {
      openInputModal('Add Watermark', 'Watermark Text:', 'CONFIDENTIAL', (val) => {
        if (!val || !val.trim()) return;
        const wm = { id: genId('wm'), pageNum: doc.pageNumber, text: val.trim(), fontSize: 38, opacity: 0.35, angleDeg: 30, colorHex: '#94a3b8' };
        doc.edits.watermarks.push(wm);
        pushHistoryAction({
          label: 'Add Watermark',
          undo: () => { doc.edits.watermarks = doc.edits.watermarks.filter((w) => w.id !== wm.id); },
          redo: () => { doc.edits.watermarks.push(wm); },
        });
        window.renderActiveOverlays();
        window.showStatus('Watermark applied to page.');
      });
      return;
    }

    if (toolName === 'Add Page Numbers' || toolName === 'Page Numbers') {
      const pn = { id: genId('pn'), pageNum: doc.pageNumber, text: `Page ${doc.pageNumber} of ${doc.pdfDoc.numPages}`, fontSize: 11 };
      doc.edits.pageNumbers.push(pn);
      pushHistoryAction({
        label: 'Add Page Number',
        undo: () => { doc.edits.pageNumbers = doc.edits.pageNumbers.filter((x) => x.id !== pn.id); },
        redo: () => { doc.edits.pageNumbers.push(pn); },
      });
      window.renderActiveOverlays();
      window.showStatus('Page number added.');
      return;
    }

    if (toolName === 'Remove Pages') {
      if (doc.pdfDoc.numPages <= 1) {
        window.showStatus('Cannot remove the only remaining page.');
        return;
      }
      const pNum = doc.pageNumber;
      if (!doc.edits.deletedPages.includes(pNum)) {
        doc.edits.deletedPages.push(pNum);
        pushHistoryAction({
          label: `Delete Page ${pNum}`,
          undo: () => { doc.edits.deletedPages = doc.edits.deletedPages.filter((n) => n !== pNum); populateThumbnails(); },
          redo: () => { doc.edits.deletedPages.push(pNum); populateThumbnails(); },
        });
        populateThumbnails();
        window.showStatus(`Marked Page ${pNum} for removal on Save.`);
      }
      return;
    }

    if (toolName === 'Extract Pages' || toolName === 'Split PDF') {
      openInputModal(toolName, `Enter page numbers (1-${doc.pdfDoc.numPages}, e.g. 1,2):`, String(doc.pageNumber), async (val) => {
        const nums = val.split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => n >= 1 && n <= doc.pdfDoc.numPages);
        if (nums.length === 0) { window.showStatus('No valid page numbers entered.'); return; }
        const extracted = await extractPdfPages(doc.sourceBytes, nums);
        const outName = doc.fileName.replace(/\.pdf$/i, '') + `_pages_${nums.join('_')}.pdf`;
        await saveBytesOutput(extracted, outName, [{ name: 'PDF Document', extensions: ['pdf'] }]);
        window.showStatus(`Extracted pages [${nums.join(', ')}] successfully.`);
      });
      return;
    }

    if (toolName === 'Compress PDF') {
      window.showStatus('Optimizing PDF streams...');
      const saved = await exportEditedPdf(doc.sourceBytes, doc.edits);
      const outName = doc.fileName.replace(/\.pdf$/i, '') + '_optimized.pdf';
      await saveBytesOutput(saved, outName, [{ name: 'PDF Document', extensions: ['pdf'] }]);
      window.showStatus(`Exported optimized PDF (${Math.round(saved.length / 1024)} KB).`);
      return;
    }

    if (toolName === 'Unlock PDF') {
      const unlocked = await exportEditedPdf(doc.sourceBytes, doc.edits);
      const outName = doc.fileName.replace(/\.pdf$/i, '') + '_unlocked.pdf';
      await saveBytesOutput(unlocked, outName, [{ name: 'PDF Document', extensions: ['pdf'] }]);
      window.showStatus('Saved unlocked PDF copy.');
      return;
    }

    if (toolName === 'Crop PDF') {
      const pNum = doc.pageNumber;
      const baseVp = doc.pageViewports[pNum];
      if (!baseVp) return;
      const margin = 36;
      const prevCrop = doc.edits.crops[pNum] ? { ...doc.edits.crops[pNum] } : null;
      const newCrop = { pdfX: margin, pdfTop: margin, pdfWidth: Math.max(100, baseVp.width - margin * 2), pdfHeight: Math.max(100, baseVp.height - margin * 2) };
      doc.edits.crops[pNum] = newCrop;
      pushHistoryAction({
        label: 'Crop Page Margins',
        undo: () => { if (prevCrop) doc.edits.crops[pNum] = prevCrop; else delete doc.edits.crops[pNum]; },
        redo: () => { doc.edits.crops[pNum] = newCrop; },
      });
      window.showStatus('Applied 0.5in margin crop box (applied to PDF on Save).');
      return;
    }

    // Real Conversions (Word .doc, Excel .csv, JPG, TXT)
    const baseName = doc.fileName.replace(/\.pdf$/i, '');
    if (toolName === 'PDF to JPG') {
      const canvas = document.getElementById('pdfCanvas');
      const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
      const bin = atob(dataUrl.split(',')[1]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await saveBytesOutput(bytes, `${baseName}_page${doc.pageNumber}.jpg`, [{ name: 'JPEG Image', extensions: ['jpg'] }]);
      window.showStatus(`Exported Page ${doc.pageNumber} as crisp JPEG.`);
      return;
    }

    if (toolName === 'PDF to WORD') {
      const pagesItems = await extractAllPagesItems(doc);
      const html = buildWordDocFromPages(baseName, pagesItems);
      await saveBytesOutput(new TextEncoder().encode(html), `${baseName}.doc`, [{ name: 'Word Document', extensions: ['doc'] }]);
      window.showStatus(`Exported ${baseName}.doc cleanly.`);
      return;
    }

    if (toolName === 'PDF to EXCEL') {
      const pagesItems = await extractAllPagesItems(doc);
      const csv = buildCsvFromPages(pagesItems);
      await saveBytesOutput(new TextEncoder().encode(csv), `${baseName}.csv`, [{ name: 'CSV Spreadsheet', extensions: ['csv'] }]);
      window.showStatus(`Exported structured table data to ${baseName}.csv.`);
      return;
    }

    if (toolName === 'PDF to TXT') {
      const pagesItems = await extractAllPagesItems(doc);
      const txt = buildPlainTextFromPages(pagesItems);
      await saveBytesOutput(new TextEncoder().encode(txt), `${baseName}.txt`, [{ name: 'Text File', extensions: ['txt'] }]);
      window.showStatus(`Exported plain text to ${baseName}.txt.`);
      return;
    }

    window.showStatus(`${toolName}: Open via PDFNexa Web Workspace for full online format conversion.`);
  }

  /* ==================== CANVAS INTERACTION (ADD TEXT / MARQUEE / DRAW) ==================== */
  function setupWorkspaceInteractions() {
    const overlayBox = document.getElementById('pageOverlayBox');
    let draggingShape = false;
    let dragMode = '';
    let sx = 0, sy = 0;
    let previewEl = null;

    overlayBox.addEventListener('click', (e) => {
      const doc = getActiveDoc();
      if (!doc) return;
      const isBackground = e.target === overlayBox || e.target.id === 'pdfCanvas' || e.target.id === 'textAnnotationsContainer' || e.target.id === 'imageOverlaysContainer' || e.target.id === 'shapesLayer';
      if (isBackground) {
        window.clearAllObjectSelections();
      }

      if (AppState.activeTool === 'add-text' && isBackground) {
        const rect = overlayBox.getBoundingClientRect();
        const scale = doc.scale || 1;
        const pdfX = Math.max(8, (e.clientX - rect.left) / scale);
        const pdfTop = Math.max(8, (e.clientY - rect.top) / scale);
        setActiveTool('select');
        createFloatingTextAtPdfCoords(pdfX, pdfTop);
      } else if (['add-shape', 'add-link', 'create-forms'].includes(AppState.activeTool) && window.PDFForWorkSuiteUI) {
        const rect = overlayBox.getBoundingClientRect();
        const xRatio = Math.max(0.02, Math.min(0.85, (e.clientX - rect.left) / Math.max(1, rect.width)));
        const yRatio = Math.max(0.02, Math.min(0.92, (e.clientY - rect.top) / Math.max(1, rect.height)));
        window.PDFForWorkSuiteUI.handleCanvasPlacementClick(doc, xRatio, yRatio);
      }
    });

    overlayBox.addEventListener('mousedown', (e) => {
      const doc = getActiveDoc();
      if (!doc) return;
      if (!['highlight', 'redact', 'edit-image'].includes(AppState.activeTool)) return;
      if (e.target.closest('#imageOverlaysContainer > div') && AppState.activeTool === 'edit-image') return;

      const rect = overlayBox.getBoundingClientRect();
      sx = e.clientX - rect.left;
      sy = e.clientY - rect.top;
      draggingShape = true;
      dragMode = AppState.activeTool;

      previewEl = document.createElement('div');
      previewEl.className = 'absolute pointer-events-none z-50';
      previewEl.style.left = `${sx}px`;
      previewEl.style.top = `${sy}px`;
      if (dragMode === 'redact') previewEl.style.backgroundColor = 'rgba(0,0,0,0.85)';
      else if (dragMode === 'highlight') previewEl.style.backgroundColor = 'rgba(251,191,36,0.45)';
      else if (dragMode === 'edit-image') {
        previewEl.style.border = '2px dashed #10b981';
        previewEl.style.backgroundColor = 'rgba(16,185,129,0.15)';
      }
      document.getElementById('textAnnotationsContainer').appendChild(previewEl);
    });

    window.addEventListener('mousemove', (e) => {
      if (!draggingShape || !previewEl) return;
      const rect = overlayBox.getBoundingClientRect();
      const cx = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const cy = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      previewEl.style.left = `${Math.min(sx, cx)}px`;
      previewEl.style.top = `${Math.min(sy, cy)}px`;
      previewEl.style.width = `${Math.abs(cx - sx)}px`;
      previewEl.style.height = `${Math.abs(cy - sy)}px`;
    });

    window.addEventListener('mouseup', () => {
      if (!draggingShape || !previewEl) return;
      draggingShape = false;
      const doc = getActiveDoc();
      const scale = doc ? doc.scale || 1 : 1;
      const leftPx = parseFloat(previewEl.style.left) || 0;
      const topPx = parseFloat(previewEl.style.top) || 0;
      const wPx = parseFloat(previewEl.style.width) || 0;
      const hPx = parseFloat(previewEl.style.height) || 0;
      previewEl.remove();
      previewEl = null;

      if (!doc || wPx < 8 || hPx < 8) return;
      const pdfX = leftPx / scale;
      const pdfTop = topPx / scale;
      const pdfWidth = wPx / scale;
      const pdfHeight = hPx / scale;

      if (dragMode === 'highlight') {
        const hl = { id: genId('hl'), pageNum: doc.pageNumber, pdfX, pdfTop, pdfWidth, pdfHeight, colorHex: '#fbbf24', opacity: 0.42 };
        doc.edits.highlights.push(hl);
        pushHistoryAction({
          label: 'Highlight Area',
          undo: () => { doc.edits.highlights = doc.edits.highlights.filter((x) => x.id !== hl.id); },
          redo: () => { doc.edits.highlights.push(hl); },
        });
        window.renderActiveOverlays();
      } else if (dragMode === 'redact') {
        const red = { id: genId('red'), pageNum: doc.pageNumber, pdfX, pdfTop, pdfWidth, pdfHeight };
        doc.edits.redactions.push(red);
        pushHistoryAction({
          label: 'Redact Area',
          undo: () => { doc.edits.redactions = doc.edits.redactions.filter((x) => x.id !== red.id); },
          redo: () => { doc.edits.redactions.push(red); },
        });
        window.renderActiveOverlays();
      } else if (dragMode === 'edit-image') {
        showEditImageMarqueePrompt(pdfX, pdfTop, pdfWidth, pdfHeight);
      }
    });

    // Context menu
    const ctxMenu = document.getElementById('customContextMenu');
    overlayBox.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      ctxMenu.style.left = `${e.clientX}px`;
      ctxMenu.style.top = `${e.clientY}px`;
      ctxMenu.classList.remove('hidden');
    });
    window.addEventListener('click', () => ctxMenu.classList.add('hidden'));

    // Drag and drop local PDF files
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', async (e) => {
      e.preventDefault();
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      for (const f of files) {
        if (f.name.toLowerCase().endsWith('.pdf')) {
          const buf = await f.arrayBuffer();
          await loadPdfFromBytes(buf, f.name, f.path || '');
        }
      }
    });
  }

  /* ==================== INIT & KEYBOARD SHORTCUTS ==================== */
  document.addEventListener('DOMContentLoaded', async () => {
    setupContinuousZoom();
    setupWorkspaceInteractions();
    initSignatureModal();
    window.renderRecentFiles();

    document.getElementById('fileInput').onchange = async (e) => {
      const f = e.target.files[0];
      if (f) {
        const buf = await f.arrayBuffer();
        await loadPdfFromBytes(buf, f.name, f.path || '');
      }
    };

    document.getElementById('imageInput').onchange = (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (ev) => handlePickedImageDataUrl(ev.target.result);
      reader.readAsDataURL(f);
    };

    document.getElementById('pageJumpInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') jumpToPage(e.target.value);
    });

    // Search bindings
    let searchTimer = null;
    document.getElementById('searchInput').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runDocumentSearch, 180);
    });
    document.getElementById('toggleCase').onclick = function () {
      AppState.search.caseSensitive = !AppState.search.caseSensitive;
      this.classList.toggle('bg-slate-300', AppState.search.caseSensitive);
      runDocumentSearch();
    };
    document.getElementById('toggleWord').onclick = function () {
      AppState.search.wholeWord = !AppState.search.wholeWord;
      this.classList.toggle('bg-slate-300', AppState.search.wholeWord);
      runDocumentSearch();
    };
    document.getElementById('toggleRegex').onclick = function () {
      AppState.search.useRegex = !AppState.search.useRegex;
      this.classList.toggle('bg-slate-300', AppState.search.useRegex);
      runDocumentSearch();
    };
    document.getElementById('btnSearchPrev').onclick = () => stepSearchMatch(-1);
    document.getElementById('btnSearchNext').onclick = () => stepSearchMatch(1);

    // OCR modal buttons
    document.getElementById('btnRunOcrPage').onclick = () => {
      const doc = getActiveDoc();
      if (doc) runOcrOnPages([doc.pageNumber]);
    };
    document.getElementById('btnRunOcrAll').onclick = () => {
      const doc = getActiveDoc();
      if (!doc) return;
      const all = Array.from({ length: doc.pdfDoc.numPages }, (_, i) => i + 1);
      runOcrOnPages(all);
    };
    document.getElementById('btnCopyOcrText').onclick = () => {
      navigator.clipboard.writeText(document.getElementById('ocrTextOutput').value);
      window.showStatus('Copied OCR text to clipboard.');
    };

    // Signature place button
    document.getElementById('btnPlaceSignature').onclick = placeCreatedSignature;

    // Right Floating Expandable Tools Circle (click & hover smooth behavior)
    const flContainer = document.getElementById('floatingToolsContainer');
    const flMenu = document.getElementById('floatingToolsMenu');
    let hoverCloseTimer = null;
    flContainer.addEventListener('mouseenter', () => {
      clearTimeout(hoverCloseTimer);
      flMenu.classList.remove('hidden');
    });
    flContainer.addEventListener('mouseleave', () => {
      hoverCloseTimer = setTimeout(() => flMenu.classList.add('hidden'), 220);
    });

    // Global Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      const activeEl = document.activeElement;
      const typingInField = activeEl && (activeEl.isContentEditable || activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        exportCurrentPdf(e.shiftKey);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        openPdfAction();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        document.getElementById('searchInput').focus();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        window.print();
        return;
      }
      if (typingInField) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoEdit();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redoEdit();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        changeZoom(0.15);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        changeZoom(-0.15);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        fitPage();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && AppState.selectedObject && AppState.selectedObject.type === 'image') {
        const doc = getActiveDoc();
        const delBtn = document.getElementById('imgDelBtn');
        if (doc && delBtn) {
          e.preventDefault();
          delBtn.click();
        }
      }
    });

    window.addEventListener('online', () => { void refreshDesktopAccessState(); });
    window.addEventListener('offline', () => { void refreshDesktopAccessState(); });

    const btnLoginSubmit = document.getElementById('btnDesktopAdminLoginSubmit');
    if (btnLoginSubmit) {
      btnLoginSubmit.onclick = async () => {
        const em = document.getElementById('desktopAdminEmail')?.value || '';
        const pw = document.getElementById('desktopAdminPassword')?.value || '';
        if (!window.pdfForWorkAPI?.adminOfflineLogin) return;
        const res = await window.pdfForWorkAPI.adminOfflineLogin({ identifier: em, email: em, password: pw });
        if (!res || !res.ok) {
          renderAdminModalState((res && res.error) || 'Login failed.');
          return;
        }
        document.getElementById('desktopAdminEmail').value = '';
        document.getElementById('desktopAdminPassword').value = '';
        await refreshDesktopAccessState();
        renderAdminModalState(`Admin signed in (${res.email || ADMIN_EMAIL}). Offline mode unlocked!`);
        window.showStatus(`Admin offline access enabled (${res.email || ADMIN_EMAIL}).`);
      };
    }
    const btnImportLic = document.getElementById('btnDesktopAdminImportLic');
    if (btnImportLic) {
      btnImportLic.onclick = async () => {
        if (!window.pdfForWorkAPI?.adminImportLicenseDialog) return;
        const res = await window.pdfForWorkAPI.adminImportLicenseDialog();
        if (!res) return;
        if (!res.ok) {
          renderAdminModalState(res.error || 'License invalid.');
          return;
        }
        await refreshDesktopAccessState();
        renderAdminModalState(`Imported Admin License for ${ADMIN_EMAIL}!`);
      };
    }
    const btnAdminLogout = document.getElementById('btnDesktopAdminLogout');
    if (btnAdminLogout) {
      btnAdminLogout.onclick = async () => {
        if (window.pdfForWorkAPI?.adminOfflineLogout) await window.pdfForWorkAPI.adminOfflineLogout();
        await refreshDesktopAccessState();
        renderAdminModalState('Admin offline pass removed.');
      };
    }
    const btnRetryOnline = document.getElementById('btnRetryDesktopOnline');
    if (btnRetryOnline) {
      btnRetryOnline.onclick = () => { void refreshDesktopAccessState(); };
    }
    await refreshDesktopAccessState();

    // Electron IPC Integration
    if (window.pdfForWorkAPI) {
      window.pdfForWorkAPI.onOpenExternalPdf(async (payload) => {
        if (payload && payload.bytes) {
          await loadPdfFromBytes(payload.bytes, payload.fileName, payload.filePath);
        }
      });

      window.pdfForWorkAPI.onMenuCommand((cmd) => {
        if (cmd === 'open-pdf') openPdfAction();
        else if (cmd === 'save-pdf') exportCurrentPdf(false);
        else if (cmd === 'save-pdf-as') exportCurrentPdf(true);
        else if (cmd === 'print-pdf') window.print();
        else if (cmd === 'undo') undoEdit();
        else if (cmd === 'redo') redoEdit();
        else if (cmd === 'find') document.getElementById('searchInput').focus();
        else if (cmd === 'zoom-in') changeZoom(0.15);
        else if (cmd === 'zoom-out') changeZoom(-0.15);
        else if (cmd === 'fit-page') fitPage();
      });

      const initialPayloads = await window.pdfForWorkAPI.signalReady();
      if (Array.isArray(initialPayloads)) {
        for (const p of initialPayloads) {
          await loadPdfFromBytes(p.bytes, p.fileName, p.filePath);
        }
      }
    }
  });

  async function openAiAssistant(tab = 'chat') {
    toggleToolsDrawer(false);
    if (!(await canUseDesktopNow(true))) return;
    if (window.PDFForWorkAiUI && typeof window.PDFForWorkAiUI.openAiDrawer === 'function') {
      window.PDFForWorkAiUI.openAiDrawer(tab);
    }
  }

  function guardedSync(fn) {
    return function (...args) {
      if (!desktopAccessState.online && !desktopAccessState.adminUnlocked) {
        void canUseDesktopNow(true);
        return undefined;
      }
      return fn.apply(this, args);
    };
  }

  window.PDFForWorkApp = {
    openPdfAction,
    exportCurrentPdf,
    switchRibbonTab,
    toggleToolsDrawer,
    toggleSideDrawer,
    addBookmarkHere,
    addComment,
    runToolAction,
    setActiveTool: guardedSync(setActiveTool),
    triggerImageSelection: guardedSync(triggerImageSelection),
    verifyActivePdfSignature: guardedSync(verifyActivePdfSignature),
    openSignatureModal: guardedSync(openSignatureModal),
    openOcrScanner: guardedSync(openOcrScanner),
    openAiAssistant,
    openAdminAppModal,
    canUseDesktopNow,
    refreshDesktopAccessState,
    undoEdit,
    redoEdit,
    changeZoom,
    fitPage,
    jumpToPage,
  };
})();
