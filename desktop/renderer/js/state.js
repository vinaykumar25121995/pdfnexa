/**
 * PDFforWORK Desktop State & Undo/Redo Store
 * Single source of truth for multi-tab documents, active tools, zoom, and per-tab undo/redo stacks.
 */
(function () {
  const MAX_HISTORY = 100;

  function loadRecentFiles() {
    try {
      const raw = localStorage.getItem('pdfforwork_recent_files');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function persistRecentFiles(list) {
    try {
      localStorage.setItem('pdfforwork_recent_files', JSON.stringify(list.slice(0, 15)));
    } catch {
      // Ignore storage quota errors
    }
  }

  function createEmptyEdits() {
    return {
      editedTexts: [],   // { id, pageNum, itemIndex, pdfX, pdfTop, pdfWidth, pdfHeight, origText, newText, deleted, fontFamily, fontSize, bold, italic, colorHex, bgColorHex, opacity }
      floatingTexts: [], // { id, pageNum, pdfX, pdfTop, pdfWidth, pdfHeight, text, fontFamily, fontSize, bold, italic, underline, colorHex, opacity, lineHeight, angleDeg, lockedPos, lockedRot }
      images: [],        // { id, pageNum, pdfX, pdfTop, pdfWidth, pdfHeight, dataUrl, mimeType, opacity, angleDeg, flipH, flipV, lockAspect, zIndex, layoutMode, moveWithText, fixPosition }
      imageMasks: [],    // { id, pageNum, pdfX, pdfTop, pdfWidth, pdfHeight, bgColorHex }
      highlights: [],    // { id, pageNum, pdfX, pdfTop, pdfWidth, pdfHeight, colorHex, opacity }
      redactions: [],    // { id, pageNum, pdfX, pdfTop, pdfWidth, pdfHeight }
      signatures: [],    // { id, pageNum, pdfX, pdfTop, pdfWidth, pdfHeight, dataUrl, text, colorHex }
      watermarks: [],    // { id, pageNum, text, fontSize, opacity, angleDeg, colorHex }
      pageNumbers: [],   // { id, pageNum, text, pdfX, pdfY, fontSize }
      rotations: {},     // { [pageNum]: addedDegrees }
      crops: {},         // { [pageNum]: { pdfX, pdfTop, pdfWidth, pdfHeight } }
      deletedPages: [],  // [pageNum]
      comments: [],      // { id, pageNum, text, createdAt }
      bookmarks: [],     // { id, pageNum, title }
      shapes: [],        // { id, pageNumber, kind, xRatio, yRatio, widthRatio, heightRatio, strokeColor, fillColor, fillOpacity, strokeWidth }
      links: [],         // { id, pageNumber, xRatio, yRatio, widthRatio, heightRatio, url }
      formFields: [],    // { id, pageNumber, type, name, xRatio, yRatio, widthRatio, heightRatio, value, checked, options }
      formValues: {},
      imageWatermarks: [],
      flattenOnSave: false,
      removeAnnotsOnSave: false,
    };
  }

  const AppState = {
    openDocuments: [],
    activeDocId: null,
    activeTool: 'select', // 'select' | 'edit-text' | 'add-text' | 'edit-image' | 'highlight' | 'redact'
    recentFiles: loadRecentFiles(),
    renderSeq: 0,
    currentRenderTask: null,
    selectedObject: null, // { type, id }
    search: {
      query: '',
      caseSensitive: false,
      wholeWord: false,
      useRegex: false,
      matches: [], // { pageNum, pdfX, pdfTop, pdfWidth, pdfHeight, str }
      currentIndex: -1,
    },
  };

  function getActiveDoc() {
    if (!AppState.activeDocId) return null;
    return AppState.openDocuments.find((d) => d.id === AppState.activeDocId) || null;
  }

  function addRecentFile(name, filePath) {
    const entry = { name, filePath: filePath || '', date: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    AppState.recentFiles = [entry, ...AppState.recentFiles.filter((r) => r.name !== name)].slice(0, 15);
    persistRecentFiles(AppState.recentFiles);
    if (typeof window.renderRecentFiles === 'function') window.renderRecentFiles();
  }

  function pushHistoryAction(action) {
    const doc = getActiveDoc();
    if (!doc) return;
    doc.undoStack.push(action);
    if (doc.undoStack.length > MAX_HISTORY) doc.undoStack.shift();
    doc.redoStack = [];
    doc.dirty = true;
    updateUndoRedoButtons();
  }

  function undoEdit() {
    const doc = getActiveDoc();
    if (!doc || doc.undoStack.length === 0) {
      window.showStatus('Nothing to undo.');
      return;
    }
    const action = doc.undoStack.pop();
    if (action && typeof action.undo === 'function') {
      action.undo();
      doc.redoStack.push(action);
      updateUndoRedoButtons();
      window.showStatus(`Undid: ${action.label}`);
      if (typeof window.renderActiveOverlays === 'function') window.renderActiveOverlays();
    }
  }

  function redoEdit() {
    const doc = getActiveDoc();
    if (!doc || doc.redoStack.length === 0) {
      window.showStatus('Nothing to redo.');
      return;
    }
    const action = doc.redoStack.pop();
    if (action && typeof action.redo === 'function') {
      action.redo();
      doc.undoStack.push(action);
      updateUndoRedoButtons();
      window.showStatus(`Redid: ${action.label}`);
      if (typeof window.renderActiveOverlays === 'function') window.renderActiveOverlays();
    }
  }

  function updateUndoRedoButtons() {
    const doc = getActiveDoc();
    const hasUndo = Boolean(doc && doc.undoStack.length > 0);
    const hasRedo = Boolean(doc && doc.redoStack.length > 0);
    const undoTip = hasUndo ? `Undo: ${doc.undoStack[doc.undoStack.length - 1].label} (Ctrl+Z)` : 'Undo (Ctrl+Z)';
    const redoTip = hasRedo ? `Redo: ${doc.redoStack[doc.redoStack.length - 1].label} (Ctrl+Y)` : 'Redo (Ctrl+Y)';

    ['btnQuickUndo', 'floatingUndoBtn', 'flMenuUndoBtn'].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.disabled = !hasUndo;
      btn.classList.toggle('opacity-40', !hasUndo);
      btn.title = undoTip;
    });
    ['btnQuickRedo', 'floatingRedoBtn', 'flMenuRedoBtn'].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.disabled = !hasRedo;
      btn.classList.toggle('opacity-40', !hasRedo);
      btn.title = redoTip;
    });
  }

  function setActiveTool(toolName) {
    AppState.activeTool = AppState.activeTool === toolName && toolName !== 'select' ? 'select' : toolName;
    updateToolVisuals();
    if (typeof window.renderExistingTextLayer === 'function') window.renderExistingTextLayer();

    const overlayBox = document.getElementById('pageOverlayBox');
    if (overlayBox) {
      if (AppState.activeTool === 'add-text') overlayBox.style.cursor = 'text';
      else if (['edit-image', 'highlight', 'redact', 'add-shape', 'add-link', 'create-forms'].includes(AppState.activeTool)) overlayBox.style.cursor = 'crosshair';
      else overlayBox.style.cursor = 'default';
    }

    const hints = {
      select: 'Select mode active.',
      'edit-text': 'Edit Text active: Click any text to edit in-place, or use Drag Text to move.',
      'add-text': 'Add Text active: Click anywhere on the page to insert a floating text box.',
      'edit-image': 'Edit Image active: Click a placed image to edit, or drag over a PDF image to mask & replace it.',
      highlight: 'Highlight active: Drag across text or area to highlight.',
      redact: 'Redact active: Drag across sensitive content to permanently redact.',
      'add-shape': 'Add Shape active: Click on the page to place a vector shape (Rectangle/Circle/Line/Arrow).',
      'add-link': 'Add Link active: Click on the page to place a clickable hyperlink annotation.',
      'create-forms': 'Create Forms active: Click on the page to place a fillable AcroForm field.',
    };
    window.showStatus(hints[AppState.activeTool] || 'Ready');
  }

  function updateToolVisuals() {
    document.querySelectorAll('[data-tool-btn]').forEach((btn) => {
      const target = btn.getAttribute('data-tool-btn');
      const isMatch = target === AppState.activeTool;
      btn.classList.remove('tool-active', 'tool-active-blue', 'tool-active-emerald');
      if (isMatch) {
        if (target === 'add-text') btn.classList.add('tool-active-blue');
        else if (target === 'edit-image') btn.classList.add('tool-active-emerald');
        else btn.classList.add('tool-active');
      }
    });
  }

  window.PDFForWorkState = {
    AppState,
    createEmptyEdits,
    getActiveDoc,
    addRecentFile,
    pushHistoryAction,
    undoEdit,
    redoEdit,
    updateUndoRedoButtons,
    setActiveTool,
    updateToolVisuals,
  };
})();
