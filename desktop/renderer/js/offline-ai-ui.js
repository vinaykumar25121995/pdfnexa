/**
 * PDFforWORK Desktop 100% Offline AI Assistant UI
 * Zero cloud APIs, zero external server uploads, works without internet.
 * Provides Local Model Detection/Installer, Editable AI Study Notes, Intelligent Summarization,
 * Coordinate-Mapped Auto-Highlighting, AI Line Explanations, and Interactive Structure Navigation.
 */
(function () {
  const AI = window.PDFForWorkOfflineAI || {};
  const StyleHelpers = window.PDFForWorkStyle || {};
  const { getActiveDoc, pushHistoryAction } = window.PDFForWorkState;
  const { jumpToPage } = window.PDFForWorkViewer;

  let currentDocModel = null;
  let currentDocKey = '';
  let activeNotes = null;
  let activeTab = 'chat';
  let activeSummaryMode = 'entire';
  let activeNotesMode = 'chapters';
  let hlEnabled = { concepts: true, definitions: true, facts: true, stats: true, formulas: true };
  let hlColors = {
    concepts: '#fde047',
    definitions: '#86efac',
    facts: '#93c5fd',
    stats: '#f9a8d4',
    formulas: '#fdba74',
  };
  let lastClickedHighlight = null;

  async function extractModelFromActiveDoc(doc) {
    if (!doc || !doc.pdfDoc || typeof AI.buildDocumentModel !== 'function') return null;
    const key = `${doc.id}_${doc.pdfDoc.numPages}_${Object.keys(doc.ocrPages || {}).length}`;
    if (currentDocModel && currentDocKey === key) return currentDocModel;

    const pagesInput = [];
    for (let p = 1; p <= doc.pdfDoc.numPages; p += 1) {
      const page = await doc.pdfDoc.getPage(p);
      const vp1 = page.getViewport({ scale: 1.0 });
      let items = doc.textItemsByPage[p];
      if (!items) {
        const tc = await page.getTextContent();
        items = tc.items || [];
        doc.textItemsByPage[p] = items;
      }

      let imageCount = 0;
      try {
        const ops = await page.getOperatorList();
        const OPS = typeof pdfjsLib !== 'undefined' && pdfjsLib.OPS ? pdfjsLib.OPS : {};
        const imgOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].filter(Boolean));
        if (ops && Array.isArray(ops.fnArray)) {
          for (const fn of ops.fnArray) {
            if (imgOps.has(fn)) imageCount += 1;
          }
        }
      } catch {}

      const runs = [];
      for (let i = 0; i < items.length; i += 1) {
        const it = items[i];
        if (!it || !String(it.str || '').trim()) continue;
        const tr = it.transform || [1, 0, 0, 1, 0, 0];
        const fSz = Math.max(6, Math.hypot(tr[2], tr[3]) || Math.abs(tr[0]) || 11);
        const words = typeof StyleHelpers.splitPdfTextItemIntoWords === 'function'
          ? StyleHelpers.splitPdfTextItemIntoWords(it)
          : [{ word: String(it.str).trim(), xPdf: tr[4] || 0, yPdf: tr[5] || 0, widthPdf: it.width || 40, heightPdf: fSz }];
        words.forEach((w, wi) => {
          runs.push({
            id: `dp${p}_${i}_${wi}`,
            text: w.word,
            xPdf: w.xPdf,
            yPdf: w.yPdf,
            widthPdf: w.widthPdf,
            heightPdf: w.heightPdf,
            fontSizePdf: fSz,
            bold: /bold|black/i.test(String(it.fontName || '')),
            italic: /italic|oblique/i.test(String(it.fontName || '')),
          });
        });
      }

      for (let j = 0; j < (doc.ocrPages[p] || []).length; j += 1) {
        const ow = doc.ocrPages[p][j];
        const tr = ow.transform || [11, 0, 0, 11, 0, 0];
        runs.push({
          id: `docr${p}_${j}`,
          text: ow.str,
          xPdf: tr[4] || 0,
          yPdf: tr[5] || 0,
          widthPdf: ow.width || 40,
          heightPdf: ow.height || 12,
          fontSizePdf: Math.max(6, Math.abs(tr[3]) || 11),
          bold: false,
          italic: false,
        });
      }

      pagesInput.push({
        pageNumber: p,
        pdfWidth: vp1.width,
        pdfHeight: vp1.height,
        imageCount,
        runs,
      });
    }

    currentDocModel = AI.buildDocumentModel(pagesInput);
    currentDocKey = key;
    return currentDocModel;
  }

  function getNotesStorageKey(doc) {
    return `pdfforwork_desktop_notes_${(doc?.fileName || 'doc').replace(/[^a-z0-9]/gi, '_').slice(0, 60)}`;
  }

  function ensureAiDrawer() {
    let drawer = document.getElementById('desktopAiDrawer');
    if (drawer) return drawer;
    drawer = document.createElement('aside');
    drawer.id = 'desktopAiDrawer';
    drawer.className = 'hidden w-[420px] bg-white border-l border-slate-200 flex flex-col h-full shrink-0 shadow-2xl z-30 select-text';
    drawer.innerHTML = `
      <div class="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between">
        <div>
          <div class="font-bold text-xs flex items-center gap-1.5"><i class="fa-solid fa-robot text-violet-400"></i> PDFNexa AI Assistant</div>
          <div class="text-[10px] text-emerald-300 font-semibold">Next-generation PDF platform</div>
        </div>
        <div class="flex items-center gap-1.5">
          <button id="dAiModelsToggle" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-sky-300 cursor-pointer">Models</button>
          <button id="dAiCloseBtn" class="p-1 hover:bg-slate-800 rounded cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
        </div>
      </div>
      <div id="dAiModelsBox" class="hidden p-2.5 bg-slate-950 text-slate-100 text-[11px] border-b border-slate-800 space-y-1.5"></div>
      <div class="grid grid-cols-5 bg-slate-100 border-b text-[11px] font-bold text-center">
        <button data-dai-tab="chat" class="py-2 border-b-2 border-violet-600 bg-white text-violet-700 cursor-pointer">Ask AI</button>
        <button data-dai-tab="notes" class="py-2 border-b-2 border-transparent text-slate-600 cursor-pointer">Notes</button>
        <button data-dai-tab="summary" class="py-2 border-b-2 border-transparent text-slate-600 cursor-pointer">Summary</button>
        <button data-dai-tab="highlights" class="py-2 border-b-2 border-transparent text-slate-600 cursor-pointer">Highlight</button>
        <button data-dai-tab="explain" class="py-2 border-b-2 border-transparent text-slate-600 cursor-pointer">Explain & TOC</button>
      </div>
      <div id="dAiBody" class="flex-1 overflow-y-auto p-3 text-xs text-slate-800 space-y-3"></div>
    `;
    const mainEl = document.querySelector('main');
    if (mainEl) mainEl.appendChild(drawer);
    else document.body.appendChild(drawer);

    drawer.querySelector('#dAiCloseBtn').onclick = () => drawer.classList.add('hidden');
    drawer.querySelector('#dAiModelsToggle').onclick = () => {
      const box = drawer.querySelector('#dAiModelsBox');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) void refreshModelsPanel();
    };
    drawer.querySelectorAll('[data-dai-tab]').forEach((btn) => {
      btn.onclick = () => {
        activeTab = btn.dataset.daiTab;
        drawer.querySelectorAll('[data-dai-tab]').forEach((b) => {
          const isMatch = b.dataset.daiTab === activeTab;
          b.className = isMatch
            ? 'py-2 border-b-2 border-violet-600 bg-white text-violet-700 cursor-pointer'
            : 'py-2 border-b-2 border-transparent text-slate-600 cursor-pointer';
        });
        void renderActiveTab();
      };
    });
    return drawer;
  }

  async function refreshModelsPanel() {
    const drawer = ensureAiDrawer();
    const box = drawer.querySelector('#dAiModelsBox');
    let info = { modelsDir: 'Local Browser/Disk Cache', ortBundled: true, installedModels: [], ollamaModels: [] };
    if (window.pdfForWorkAPI && typeof window.pdfForWorkAPI.detectLocalModels === 'function') {
      try { info = await window.pdfForWorkAPI.detectLocalModels(); } catch {}
    }
    const instCount = (info.installedModels || []).length;
    box.innerHTML = `
      <div class="flex justify-between font-bold">
        <span class="text-emerald-400">Built-in Local Engine: Ready</span>
        <span class="text-sky-300">ONNX Runtime: ${info.ortBundled ? 'Bundled' : 'Browser'}</span>
      </div>
      <div>Installed ONNX/GGUF Models: <strong>${instCount}</strong> ${info.ollamaModels.length ? `(Ollama detected: ${info.ollamaModels.slice(0, 3).join(', ')})` : ''}</div>
      <div class="flex flex-wrap gap-1.5 pt-1">
        <button id="dBtnDlModel" class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer">Download MiniLM ONNX</button>
        <button id="dBtnImportOnnx" class="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white font-bold cursor-pointer">Load .onnx From Disk</button>
        ${instCount > 0 ? '<button id="dBtnRmOnnx" class="px-2 py-1 rounded bg-rose-700 text-white font-bold cursor-pointer">Remove</button>' : ''}
      </div>
      <div id="dModelProg" class="text-[10px] text-sky-300"></div>
    `;
    box.querySelector('#dBtnDlModel').onclick = async () => {
      if (!navigator.onLine) { box.querySelector('#dModelProg').textContent = 'Connect to internet once to download optional ONNX weights.'; return; }
      box.querySelector('#dModelProg').textContent = 'Downloading ONNX model pack...';
      try {
        const res = await window.pdfForWorkAPI.downloadLocalModelPack();
        box.querySelector('#dModelProg').textContent = `Installed (${res.sizeMb} MB). Ready offline.`;
        void refreshModelsPanel();
      } catch (e) {
        box.querySelector('#dModelProg').textContent = `Error: ${e.message}`;
      }
    };
    box.querySelector('#dBtnImportOnnx').onclick = async () => {
      if (window.pdfForWorkAPI?.importLocalOnnxDialog) {
        const res = await window.pdfForWorkAPI.importLocalOnnxDialog();
        if (res) {
          box.querySelector('#dModelProg').textContent = `Imported ${res.name} (${res.sizeMb} MB).`;
          void refreshModelsPanel();
        }
      }
    };
    const rm = box.querySelector('#dBtnRmOnnx');
    if (rm) {
      rm.onclick = async () => {
        await window.pdfForWorkAPI.removeLocalModels();
        void refreshModelsPanel();
      };
    }
  }

  async function saveTextExport(content, defaultName) {
    const bytes = new TextEncoder().encode(content);
    if (window.pdfForWorkAPI?.saveFileDialog) {
      try {
        await window.pdfForWorkAPI.saveFileDialog({ defaultName, filters: [{ name: 'Text/Markdown', extensions: ['md', 'txt'] }], bytes: Array.from(bytes) });
        return;
      } catch {}
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'text/plain' }));
    a.download = defaultName;
    a.click();
  }

  async function renderActiveTab() {
    const drawer = ensureAiDrawer();
    const body = drawer.querySelector('#dAiBody');
    if (window.PDFForWorkApp && typeof window.PDFForWorkApp.canUseDesktopNow === 'function') {
      const ok = await window.PDFForWorkApp.canUseDesktopNow(true);
      if (!ok) {
        body.innerHTML = '<div class="p-4 border border-rose-200 bg-rose-50 rounded-xl text-center space-y-2"><div class="font-extrabold text-rose-900">Offline Mode Locked (2-Month Release)</div><p class="text-[11px] text-rose-700">Free offline access arrives in 2 months. Reconnect online or sign in via Admin App.</p><button onclick="PDFForWorkApp.openAdminAppModal()" class="px-3 py-1.5 rounded bg-red-600 text-white font-bold cursor-pointer">Open Admin App Login</button></div>';
        return;
      }
    }
    const doc = getActiveDoc();
    if (!doc || !doc.pdfDoc) {
      body.innerHTML = '<div class="p-4 border border-dashed rounded-xl text-center text-slate-500">Open any PDF first to use Offline AI Assistant.</div>';
      return;
    }
    const model = await extractModelFromActiveDoc(doc);

    if (activeTab === 'chat') {
      body.innerHTML = `
        <div class="space-y-2">
          <div class="flex flex-wrap gap-1.5">
            <button id="dAskQuickSum" class="px-2.5 py-1 rounded bg-violet-100 text-violet-800 font-bold cursor-pointer">Quick Summary</button>
            <button id="dAskContacts" class="px-2.5 py-1 rounded bg-cyan-100 text-cyan-800 font-bold cursor-pointer">Contacts</button>
            <button id="dAskAmounts" class="px-2.5 py-1 rounded bg-emerald-100 text-emerald-800 font-bold cursor-pointer">Amounts</button>
          </div>
          <div class="flex gap-1.5">
            <input id="dAskInput" placeholder="Ask grounded question..." class="flex-1 px-2.5 py-1.5 border rounded" />
            <button id="dAskSend" class="px-3 py-1.5 rounded bg-violet-600 text-white font-bold cursor-pointer">Ask</button>
          </div>
          <div id="dAskOut" class="p-3 rounded-xl bg-slate-50 border whitespace-pre-wrap leading-relaxed">Grounded answers with [Page X] citations appear here — zero cloud uploads.</div>
        </div>
      `;
      const showQa = (q) => {
        const qa = AI.answerDocumentQuestionOffline(model, q);
        const out = body.querySelector('#dAskOut');
        out.textContent = qa.answer;
      };
      body.querySelector('#dAskQuickSum').onclick = () => {
        body.querySelector('#dAskOut').textContent = AI.generateIntelligentSummary(model, { mode: 'entire' }).summaryText;
      };
      body.querySelector('#dAskContacts').onclick = () => showQa('email phone');
      body.querySelector('#dAskAmounts').onclick = () => showQa('total amount invoice date');
      body.querySelector('#dAskSend').onclick = () => showQa(body.querySelector('#dAskInput').value);
      return;
    }

    if (activeTab === 'notes') {
      if (!activeNotes) {
        try {
          const cached = localStorage.getItem(getNotesStorageKey(doc));
          if (cached) activeNotes = JSON.parse(cached);
        } catch {}
      }
      const modes = [
        ['chapters', 'Chapters'], ['topics', 'Topics'], ['concepts', 'Concepts/Defs'],
        ['facts-formulas', 'Facts/Formulas'], ['revision', 'Short Revision'], ['detailed', 'Detailed'],
      ];
      body.innerHTML = `
        <div class="space-y-2.5">
          <div class="flex flex-wrap gap-1">
            ${modes.map(([m, lbl]) => `<button data-nm="${m}" class="px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${activeNotesMode === m ? 'bg-violet-600 text-white' : 'bg-slate-100'}">${lbl}</button>`).join('')}
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button id="dGenNotesBtn" class="px-3 py-1.5 rounded bg-emerald-600 text-white font-bold cursor-pointer">Generate Notes</button>
            <button id="dCopyNotesBtn" class="px-2.5 py-1.5 rounded border font-bold cursor-pointer">Copy</button>
            <button id="dExpNotesMd" class="px-2.5 py-1.5 rounded bg-slate-900 text-white font-bold cursor-pointer">Export .MD</button>
          </div>
          <div id="dNotesSecList" class="space-y-2"></div>
        </div>
      `;
      const paintNotes = () => {
        const listEl = body.querySelector('#dNotesSecList');
        if (!activeNotes || !activeNotes.sections.length) {
          listEl.innerHTML = '<div class="p-3 border border-dashed rounded text-slate-400">Click Generate Notes above.</div>';
          return;
        }
        listEl.innerHTML = '';
        activeNotes.sections.forEach((sec) => {
          const card = document.createElement('div');
          card.className = 'p-2.5 border rounded-xl bg-white space-y-1.5';
          card.innerHTML = `<div class="flex justify-between font-bold border-b pb-1"><span>${sec.title}</span><button class="text-blue-600 cursor-pointer" data-jp="${sec.pageNumber}">${sec.pageRange}</button></div>`;
          card.querySelector('[data-jp]').onclick = () => jumpToPage(sec.pageNumber);
          sec.bullets.forEach((b) => {
            const row = document.createElement('div');
            row.className = 'flex gap-1 items-start';
            const ta = document.createElement('textarea');
            ta.rows = 2;
            ta.value = b.text;
            ta.className = 'flex-1 p-1.5 border rounded bg-slate-50 text-xs';
            ta.oninput = () => {
              b.text = ta.value;
              localStorage.setItem(getNotesStorageKey(doc), JSON.stringify(activeNotes));
            };
            const del = document.createElement('button');
            del.textContent = '×';
            del.className = 'px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold cursor-pointer';
            del.onclick = () => {
              sec.bullets = sec.bullets.filter((x) => x.id !== b.id);
              localStorage.setItem(getNotesStorageKey(doc), JSON.stringify(activeNotes));
              paintNotes();
            };
            row.append(ta, del);
            card.appendChild(row);
          });
          listEl.appendChild(card);
        });
      };
      body.querySelectorAll('[data-nm]').forEach((b) => {
        b.onclick = () => {
          activeNotesMode = b.dataset.nm;
          activeNotes = AI.generateAiNotes(model, { mode: activeNotesMode });
          localStorage.setItem(getNotesStorageKey(doc), JSON.stringify(activeNotes));
          void renderActiveTab();
        };
      });
      body.querySelector('#dGenNotesBtn').onclick = () => {
        activeNotes = AI.generateAiNotes(model, { mode: activeNotesMode });
        localStorage.setItem(getNotesStorageKey(doc), JSON.stringify(activeNotes));
        paintNotes();
      };
      body.querySelector('#dCopyNotesBtn').onclick = () => activeNotes && navigator.clipboard.writeText(activeNotes.markdownText);
      body.querySelector('#dExpNotesMd').onclick = () => activeNotes && saveTextExport(activeNotes.markdownText, doc.fileName.replace(/\.pdf$/i, '_notes.md'));
      paintNotes();
      return;
    }

    if (activeTab === 'summary') {
      const sModes = [
        ['entire', 'Entire PDF'], ['chapters', 'Chapter-wise'], ['page', 'Selected Page'], ['selected-text', 'Selected Text'],
        ['topics', 'Topic-wise'], ['executive', '1-Page Exec'], ['revision', 'Quick Revision'], ['detailed', 'Detailed'],
      ];
      body.innerHTML = `
        <div class="space-y-2.5">
          <div class="grid grid-cols-2 gap-1.5">
            ${sModes.map(([m, lbl]) => `<button data-sm="${m}" class="px-2 py-1.5 rounded text-left font-bold cursor-pointer ${activeSummaryMode === m ? 'bg-violet-600 text-white' : 'bg-slate-100'}">${lbl}</button>`).join('')}
          </div>
          <textarea id="dSumSelIn" rows="2" placeholder="Optional selected passage (for Selected Text mode)..." class="w-full p-2 border rounded"></textarea>
          <button id="dRunSumBtn" class="px-3.5 py-1.5 rounded bg-violet-600 text-white font-bold cursor-pointer">Generate Summary</button>
          <textarea id="dSumOut" rows="11" readonly class="w-full p-2.5 border rounded-xl bg-slate-50 leading-relaxed"></textarea>
        </div>
      `;
      const runSum = (m = activeSummaryMode) => {
        const res = AI.generateIntelligentSummary(model, {
          mode: m,
          targetPage: doc.pageNumber,
          selectedText: body.querySelector('#dSumSelIn').value || (window.getSelection()?.toString() || ''),
        });
        body.querySelector('#dSumOut').value = res.summaryText;
      };
      body.querySelectorAll('[data-sm]').forEach((b) => {
        b.onclick = () => {
          activeSummaryMode = b.dataset.sm;
          void renderActiveTab().then(() => runSum(activeSummaryMode));
        };
      });
      body.querySelector('#dRunSumBtn').onclick = () => runSum(activeSummaryMode);
      return;
    }

    if (activeTab === 'highlights') {
      const cats = [
        ['concepts', 'Concepts (Yellow)'], ['definitions', 'Definitions (Green)'],
        ['facts', 'Facts & Explanations (Blue)'], ['stats', 'Dates & Stats (Pink)'], ['formulas', 'Formulas & Key Info (Orange)'],
      ];
      const curAiCount = (doc.edits.highlights || []).filter((h) => h.aiGenerated).length;
      body.innerHTML = `
        <div class="space-y-2.5">
          <div class="p-2.5 rounded-xl bg-slate-50 border space-y-1.5">
            ${cats.map(([k, lbl]) => `
              <div class="flex items-center justify-between bg-white px-2 py-1 rounded border">
                <label class="flex items-center gap-2 font-semibold cursor-pointer">
                  <input type="checkbox" data-hlcb="${k}" ${hlEnabled[k] ? 'checked' : ''} /> ${lbl}
                </label>
                <input type="color" data-hlcol="${k}" value="${hlColors[k]}" class="w-6 h-5 cursor-pointer" />
              </div>
            `).join('')}
            <div class="flex gap-2 pt-1">
              <button id="dBtnAutoHl" class="flex-1 px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-extrabold cursor-pointer">Auto-Highlight PDF</button>
              <button id="dBtnClearHl" class="px-3 py-1.5 rounded bg-rose-600 text-white font-bold cursor-pointer">Clear (${curAiCount})</button>
            </div>
          </div>
          ${lastClickedHighlight ? `
            <div class="p-2.5 rounded-xl border-2 border-amber-300 bg-amber-50 space-y-1">
              <div class="font-bold">${lastClickedHighlight.aiLabel || 'Highlight'} • Page ${lastClickedHighlight.pageNum}</div>
              <div class="italic text-slate-800">"${lastClickedHighlight.sourceText || ''}"</div>
              <div class="font-semibold text-slate-700">${lastClickedHighlight.aiReason || ''}</div>
            </div>
          ` : ''}
        </div>
      `;
      body.querySelectorAll('[data-hlcb]').forEach((cb) => { cb.onchange = () => { hlEnabled[cb.dataset.hlcb] = cb.checked; }; });
      body.querySelectorAll('[data-hlcol]').forEach((col) => { col.oninput = () => { hlColors[col.dataset.hlcol] = col.value; }; });
      body.querySelector('#dBtnAutoHl').onclick = () => {
        const prev = [...(doc.edits.highlights || [])];
        const items = AI.detectAutoHighlights(model, { categories: hlEnabled, colors: hlColors }).map((it) => ({
          id: it.id,
          pageNum: it.pageNumber,
          pdfX: it.pdfX,
          pdfTop: it.pdfTop,
          pdfWidth: it.pdfWidth,
          pdfHeight: it.pdfHeight,
          colorHex: it.color,
          opacity: 0.42,
          aiGenerated: true,
          aiCategory: it.aiCategory,
          aiLabel: it.aiLabel,
          aiReason: it.aiReason,
          sourceText: it.sourceText,
        }));
        const next = [...prev.filter((h) => !h.aiGenerated), ...items];
        doc.edits.highlights = next;
        pushHistoryAction({
          label: 'AI Auto-Highlight PDF',
          undo: () => { doc.edits.highlights = prev; },
          redo: () => { doc.edits.highlights = next; },
        });
        window.renderActiveOverlays();
        window.showStatus(`Highlighted ${items.length} key lines across PDF coordinates.`);
        void renderActiveTab();
      };
      body.querySelector('#dBtnClearHl').onclick = () => {
        const prev = [...(doc.edits.highlights || [])];
        doc.edits.highlights = prev.filter((h) => !h.aiGenerated);
        lastClickedHighlight = null;
        window.renderActiveOverlays();
        void renderActiveTab();
      };
      return;
    }

    // EXPLAIN & DOCUMENT STRUCTURE NAVIGATOR
    const expModes = [
      ['simple', 'Simple English'], ['detailed', 'Detailed'], ['practical', 'Practical Example'], ['beginner', 'Beginner Friendly'],
      ['real-world', 'Real-World Example'], ['terminology', 'Technical Terms'], ['revision-points', 'Revision Points'],
    ];
    body.innerHTML = `
      <div class="space-y-3">
        <div class="p-2.5 rounded-xl bg-slate-50 border space-y-2">
          <div class="font-extrabold">Understand Any Line</div>
          <textarea id="dExpIn" rows="2" placeholder="Paste or highlight line..." class="w-full p-2 border rounded bg-white">${window.getSelection()?.toString().trim() || ''}</textarea>
          <div class="flex flex-wrap gap-1">
            ${expModes.map(([m, lbl]) => `<button data-exp="${m}" class="px-2 py-1 rounded bg-white border font-semibold cursor-pointer">${lbl}</button>`).join('')}
          </div>
          <div class="flex gap-1.5">
            <select id="dExpLang" class="px-2 py-1 border rounded bg-white"><option>Hindi</option><option>Spanish</option><option>French</option><option>German</option><option>Portuguese</option><option>Arabic</option></select>
            <button id="dExpTrans" class="px-2.5 py-1 rounded bg-violet-600 text-white font-bold cursor-pointer">Translate Offline</button>
          </div>
          <pre id="dExpOut" class="whitespace-pre-wrap font-sans p-2 bg-white border rounded max-h-44 overflow-y-auto"></pre>
        </div>
        <div class="p-2.5 rounded-xl border bg-white space-y-2">
          <div class="font-extrabold">Detected Chapters, Topics, Tables & Diagrams</div>
          <div id="dStructList" class="space-y-1 max-h-52 overflow-y-auto"></div>
        </div>
      </div>
    `;
    const runExp = (m) => {
      const res = AI.explainTextOffline(model, body.querySelector('#dExpIn').value, m, { targetLanguage: body.querySelector('#dExpLang').value, pageNumber: doc.pageNumber });
      body.querySelector('#dExpOut').textContent = res.formattedText;
    };
    body.querySelectorAll('[data-exp]').forEach((b) => { b.onclick = () => runExp(b.dataset.exp); });
    body.querySelector('#dExpTrans').onclick = () => runExp('translate');

    const navItems = [
      ...model.structure.chapters.map((x) => ({ title: `📘 ${x.title}`, p: x.startPage })),
      ...model.structure.topics.map((x) => ({ title: `📌 ${x.title}`, p: x.pageNumber })),
      ...model.structure.tables.map((x) => ({ title: `📊 ${x.title}`, p: x.pageNumber })),
      ...model.structure.figures.map((x) => ({ title: `🖼 ${x.title}`, p: x.pageNumber })),
      ...model.structure.definitions.map((x) => ({ title: `📖 Def: ${x.term}`, p: x.pageNumber })),
      ...model.structure.formulas.map((x) => ({ title: `∑ ${x.text}`, p: x.pageNumber })),
    ];
    const stEl = body.querySelector('#dStructList');
    navItems.forEach((ni) => {
      const btn = document.createElement('button');
      btn.className = 'w-full text-left px-2 py-1 rounded border border-slate-100 hover:bg-blue-50 flex justify-between items-center gap-2 cursor-pointer';
      btn.innerHTML = `<span class="truncate font-semibold">${ni.title}</span><span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-bold">P${ni.p}</span>`;
      btn.onclick = () => jumpToPage(ni.p);
      stEl.appendChild(btn);
    });
  }

  function openAiDrawer(tab = 'chat') {
    activeTab = tab;
    const drawer = ensureAiDrawer();
    drawer.classList.remove('hidden');
    void renderActiveTab();
  }

  function showClickedHighlight(hl) {
    lastClickedHighlight = hl;
    openAiDrawer('highlights');
  }

  window.PDFForWorkAiUI = {
    openAiDrawer,
    showClickedHighlight,
    extractModelFromActiveDoc,
  };
})();
