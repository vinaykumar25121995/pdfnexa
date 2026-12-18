/**
 * PDFforWORK Text Tools:
 *  7A. Strict In-Place Existing Text Editor (Edit Text)
 *  7B. Smart Floating Add Text with Copy Nearby Font & Style
 */
(function () {
  const { AppState, getActiveDoc, pushHistoryAction, setActiveTool } = window.PDFForWorkState;
  const { genId, convertPdfPointToViewport } = window.PDFForWorkViewer;
  const {
    parseCssColorToHex,
    mapPdfFontMeta,
    findNearestTextStyle,
    sampleRegionAppearanceFromRgba,
    measureVisualWordMetrics,
    splitPdfTextItemIntoWords,
    reconcileEditStyleConsistency,
  } = window.PDFForWorkStyles;

  const _measureCanvas = document.createElement('canvas');
  const _measureCtx = _measureCanvas.getContext('2d');
  let editMoveMode = false;

  function toggleEditMoveMode() {
    editMoveMode = !editMoveMode;
    const btn = document.getElementById('btnEditMoveMode');
    if (btn) {
      btn.classList.toggle('bg-indigo-600', editMoveMode);
      btn.classList.toggle('text-white', editMoveMode);
    }
    if (editMoveMode && AppState.activeTool !== 'edit-text') {
      setActiveTool('edit-text');
    } else {
      renderExistingTextLayer();
    }
    window.showStatus(editMoveMode ? 'Drag Text mode ON — drag any word to move with transparent background.' : 'Click-to-Edit Text mode active.');
  }

  /**
   * Samples true local background perimeter & contrasting ink color from #pdfCanvas
   * so edited text preserves exact original color and design (light or dark fill).
   */
  function sampleCanvasTextAppearance(vpX, vpTop, vpW, vpH) {
    try {
      const canvas = document.getElementById('pdfCanvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const outScale = window.currentCanvasOutputScale || 1;
      const sx = Math.max(0, Math.floor(vpX * outScale));
      const sy = Math.max(0, Math.floor(vpTop * outScale));
      const sw = Math.min(canvas.width - sx, Math.max(4, Math.floor(vpW * outScale)));
      const sh = Math.min(canvas.height - sy, Math.max(4, Math.floor(vpH * outScale)));
      if (sw <= 0 || sh <= 0) return { inkHex: '#1e293b', bgHex: '#ffffff', inferredBold: false };

      const pad = Math.max(2, Math.round(outScale * 2));
      const rx0 = Math.max(0, sx - pad);
      const ry0 = Math.max(0, sy - pad);
      const rx1 = Math.min(canvas.width, sx + sw + pad);
      const ry1 = Math.min(canvas.height, sy + sh + pad);
      const img = ctx.getImageData(rx0, ry0, rx1 - rx0, ry1 - ry0);
      return sampleRegionAppearanceFromRgba(img.data, rx1 - rx0, ry1 - ry0, sx - rx0, sy - ry0, sw, sh);
    } catch {
      return { inkHex: '#1e293b', bgHex: '#ffffff', inferredBold: false };
    }
  }

  function buildCanvasMaskElement(leftPx, topPx, widthPx, heightPx, bgColorHex, zIndex = '58', usePatchFromCanvas = true) {
    const padX = 2;
    const padY = 2;
    const maskLeft = Math.max(0, leftPx - padX);
    const maskTop = Math.max(0, topPx - padY);
    const maskW = Math.max(8, Math.ceil(widthPx + padX * 2 + 2));
    const maskH = Math.max(10, Math.ceil(heightPx + padY * 2));

    if (usePatchFromCanvas) {
      try {
        const canvas = document.getElementById('pdfCanvas');
        const outScale = window.currentCanvasOutputScale || 1;
        if (canvas && canvas.width > 0 && canvas.height > 0) {
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          const sx = Math.max(0, Math.floor(maskLeft * outScale));
          const sy = Math.max(0, Math.floor(maskTop * outScale));
          const sw = Math.min(canvas.width - sx, Math.max(4, Math.ceil(maskW * outScale)));
          const sh = Math.min(canvas.height - sy, Math.max(4, Math.ceil(maskH * outScale)));
          if (sw >= 4 && sh >= 4) {
            const topRow = ctx.getImageData(sx, Math.max(0, sy - 1), sw, 1).data;
            const botRow = ctx.getImageData(sx, Math.min(canvas.height - 1, sy + sh), sw, 1).data;
            let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
            const sampleRows = [topRow, botRow];
            for (const row of sampleRows) {
              for (let x = 0; x < sw; x += Math.max(1, Math.floor(sw / 12))) {
                const idx = x * 4;
                if (row[idx] < minR) minR = row[idx];
                if (row[idx] > maxR) maxR = row[idx];
                if (row[idx + 1] < minG) minG = row[idx + 1];
                if (row[idx + 1] > maxG) maxG = row[idx + 1];
                if (row[idx + 2] < minB) minB = row[idx + 2];
                if (row[idx + 2] > maxB) maxB = row[idx + 2];
              }
            }
            const hasGradient = Math.max(maxR - minR, maxG - minG, maxB - minB) > 8;
            if (hasGradient) {
              const patchCanvas = document.createElement('canvas');
              patchCanvas.width = sw;
              patchCanvas.height = sh;
              const pctx = patchCanvas.getContext('2d');
              const outImg = pctx.createImageData(sw, sh);
              const out = outImg.data;
              for (let y = 0; y < sh; y++) {
                const t = sh > 1 ? y / (sh - 1) : 0;
                for (let x = 0; x < sw; x++) {
                  const ti = x * 4;
                  const oi = (y * sw + x) * 4;
                  out[oi] = Math.round(topRow[ti] * (1 - t) + botRow[ti] * t);
                  out[oi + 1] = Math.round(topRow[ti + 1] * (1 - t) + botRow[ti + 1] * t);
                  out[oi + 2] = Math.round(topRow[ti + 2] * (1 - t) + botRow[ti + 2] * t);
                  out[oi + 3] = 255;
                }
              }
              pctx.putImageData(outImg, 0, 0);
              const imgEl = document.createElement('img');
              imgEl.src = patchCanvas.toDataURL('image/png');
              imgEl.alt = '';
              imgEl.className = 'existing-text-mask';
              imgEl.style.left = `${maskLeft}px`;
              imgEl.style.top = `${maskTop}px`;
              imgEl.style.width = `${maskW}px`;
              imgEl.style.height = `${maskH}px`;
              imgEl.style.objectFit = 'fill';
              imgEl.style.zIndex = String(zIndex);
              return imgEl;
            }
          }
        }
      } catch {}
    }

    const maskDiv = document.createElement('div');
    maskDiv.className = 'existing-text-mask';
    maskDiv.style.left = `${maskLeft}px`;
    maskDiv.style.top = `${maskTop}px`;
    maskDiv.style.width = `${maskW}px`;
    maskDiv.style.height = `${maskH}px`;
    maskDiv.style.backgroundColor = bgColorHex || '#ffffff';
    maskDiv.style.zIndex = String(zIndex);
    return maskDiv;
  }

  function getCombinedPageTextItems(doc, pageNum) {
    const stylesMap = (doc.fontMetaByPage && doc.fontMetaByPage[pageNum]) || {};
    const wordsOut = [];
    let idxCounter = 0;

    for (const rawItem of doc.textItemsByPage[pageNum] || []) {
      if (!rawItem.str || !rawItem.str.trim()) continue;
      const styleEntry = stylesMap[rawItem.fontName] || {};
      const meta = mapPdfFontMeta(rawItem.fontName || '', styleEntry.fontFamily || '');
      const tx = rawItem.transform || [12, 0, 0, 12, 0, 0];
      const fSize = Math.max(8, rawItem.height || Math.abs(tx[3]) || Math.abs(tx[0]) || 12);
      if (_measureCtx) {
        _measureCtx.font = `${meta.italic ? 'italic ' : ''}${meta.bold ? 'bold ' : ''}${fSize}px ${meta.cssFamily}`;
      }
      const splitWords = splitPdfTextItemIntoWords(rawItem, _measureCtx ? (s) => _measureCtx.measureText(s).width : null);
      for (const w of splitWords) {
        const wTx = w.transform || [12, 0, 0, 12, 0, 0];
        const wX = wTx[4] || 0;
        const wY = wTx[5] || 0;
        const wW = Math.max(6, w.width || 10);
        const wH = Math.max(8, w.height || 10);
        const wTrim = String(w.str || '').trim();
        const isDuplicateFauxRun = wordsOut.some(({ item: prev }) => {
          if (String(prev.str || '').trim() !== wTrim) return false;
          const pTx = prev.transform || [12, 0, 0, 12, 0, 0];
          const pX = pTx[4] || 0;
          const pY = pTx[5] || 0;
          const pW = Math.max(6, prev.width || 10);
          const pH = Math.max(8, prev.height || 10);
          const ox = Math.max(0, Math.min(pX + pW, wX + wW) - Math.max(pX, wX));
          const oy = Math.max(0, Math.min(pY + pH, wY + wH) - Math.max(pY, wY));
          return (ox * oy) / Math.max(1, Math.min(wW * wH, pW * pH)) > 0.55;
        });
        if (!isDuplicateFauxRun) {
          wordsOut.push({ item: w, idx: idxCounter++, source: 'native' });
        }
      }
    }

    const ocrItems = doc.ocrPages[pageNum] || [];
    for (let o = 0; o < ocrItems.length; o++) {
      const oItem = ocrItems[o];
      // Skip OCR words already covered closely by native vector words
      const oTx = oItem.transform || [12, 0, 0, 12, 0, 0];
      const oX = oTx[4] || 0;
      const oY = oTx[5] || 0;
      const oW = Math.max(8, oItem.width || 12);
      const oH = Math.max(8, oItem.height || 12);
      const overlapsNative = wordsOut.some(({ item: nw }) => {
        const nTx = nw.transform || [12, 0, 0, 12, 0, 0];
        const nX = nTx[4] || 0;
        const nY = nTx[5] || 0;
        const nW = Math.max(8, nw.width || 12);
        const nH = Math.max(8, nw.height || 12);
        const ox = Math.max(0, Math.min(nX + nW, oX + oW) - Math.max(nX, oX));
        const oy = Math.max(0, Math.min(nY + nH, oY + oH) - Math.max(nY, oY));
        return (ox * oy) / Math.max(1, oW * oH) > 0.5;
      });
      if (!overlapsNative) {
        wordsOut.push({ item: oItem, idx: 100000 + o, source: 'ocr' });
      }
    }
    return wordsOut;
  }

  function clearTextSelections() {
    document.querySelectorAll('.existing-text-item[contenteditable="true"]').forEach((el) => el.blur());
    const exBar = document.getElementById('existingTextToolbar');
    if (exBar) exBar.style.display = 'none';
    const flBar = document.getElementById('floatingTextToolbar');
    if (flBar) flBar.style.display = 'none';
  }

  /* ==================== 7A. IN-PLACE EDIT TEXT ==================== */
  function renderExistingTextLayer() {
    const doc = getActiveDoc();
    const layer = document.getElementById('existingTextLayer');
    if (!layer) return;
    layer.innerHTML = '';
    if (!doc || !window.currentPageViewport) return;

    const pageNum = doc.pageNumber;
    const scale = doc.scale || 1;
    const baseVp = doc.pageViewports[pageNum] || window.currentPageViewport;
    const stylesMap = doc.fontMetaByPage[pageNum] || {};
    const isEditMode = AppState.activeTool === 'edit-text';

    const items = getCombinedPageTextItems(doc, pageNum);
    items.forEach(({ item, idx }) => {
      if (!item.str || !item.str.trim()) return;
      const tx = item.transform || [12, 0, 0, 12, 0, 0];
      const [vx, vy] = convertPdfPointToViewport(tx[4], tx[5], window.currentPageViewport);
      const [bx, by] = convertPdfPointToViewport(tx[4], tx[5], baseVp);

      const baseFontSize = Math.max(8, item.height || Math.abs(tx[3]) || Math.abs(tx[0]) || 12);
      const vpFontSize = baseFontSize * scale;
      const baseW = Math.max(18, item.width || item.str.length * baseFontSize * 0.55);
      const vpW = baseW * scale;

      const styleEntry = stylesMap[item.fontName] || {};
      const fontMeta = mapPdfFontMeta(item.fontName || '', item.fontFamily || styleEntry.fontFamily || '');
      if (typeof item.isBold === 'boolean' && item.isBold) {
        fontMeta.isBold = true;
        fontMeta.fontWeight = '700';
      } else if (styleEntry.isBold) {
        fontMeta.isBold = true;
        fontMeta.fontWeight = '700';
      }
      if (typeof item.isItalic === 'boolean' && item.isItalic) {
        fontMeta.isItalic = true;
        fontMeta.fontStyle = 'italic';
      } else if (styleEntry.isItalic) {
        fontMeta.isItalic = true;
        fontMeta.fontStyle = 'italic';
      }
      if (item.source === 'ocr') {
        fontMeta.fontKnown = false;
        fontMeta.weightExplicit = false;
      }
      const editRecord = doc.edits.editedTexts.find((e) => e.pageNum === pageNum && e.itemIndex === idx);

      if (editRecord && editRecord.deleted) {
        if (editRecord.syncedInPdf) return;
        // Render solid mask box hiding deleted text while PDF updates
        const delMask = buildCanvasMaskElement(
          editRecord.pdfX * scale,
          editRecord.pdfTop * scale,
          editRecord.pdfWidth * scale,
          (editRecord.pdfHeight + 3) * scale,
          editRecord.bgColorHex || '#ffffff',
          '24',
          false,
        );
        layer.appendChild(delMask);
        return;
      }

      const activeSizePdf = editRecord ? editRecord.fontSize : baseFontSize;
      const activeVpSize = activeSizePdf * scale;
      const basePdfTop = by - baseFontSize * 0.92;
      const origPdfTop = editRecord ? editRecord.pdfTop : basePdfTop;
      const hasMoved = Boolean(
        editRecord &&
          ((editRecord.targetPdfX !== undefined && Math.abs(editRecord.targetPdfX - editRecord.pdfX) > 0.5) ||
            (editRecord.targetPdfTop !== undefined && Math.abs(editRecord.targetPdfTop - editRecord.pdfTop) > 0.5)),
      );
      const effPdfX = editRecord && editRecord.targetPdfX !== undefined ? editRecord.targetPdfX : bx;
      const effPdfTop = editRecord && editRecord.targetPdfTop !== undefined ? editRecord.targetPdfTop : (by - activeSizePdf * 0.92);
      const effLeftPx = effPdfX * scale;
      const effTopPx = effPdfTop * scale;
      const isTransparentBg = editRecord ? editRecord.transparentBg !== false : true;

      if (editRecord && !editRecord.syncedInPdf) {
        const origMask = buildCanvasMaskElement(
          editRecord.pdfX * scale,
          editRecord.pdfTop * scale,
          editRecord.pdfWidth * scale,
          (editRecord.pdfHeight + 2) * scale,
          editRecord.bgColorHex || '#ffffff',
          '23',
          false,
        );
        origMask.dataset.origMaskFor = String(idx);
        layer.appendChild(origMask);
      }

      const textDiv = document.createElement('div');
      textDiv.className = 'existing-text-item';
      const topPos = effTopPx;
      textDiv.style.left = `${effLeftPx}px`;
      textDiv.style.top = `${topPos}px`;
      textDiv.style.minWidth = `${vpW}px`;
      textDiv.style.minHeight = `${activeVpSize * 1.1}px`;
      textDiv.style.fontSize = `${activeVpSize}px`;
      textDiv.style.fontFamily = editRecord ? editRecord.fontFamily : fontMeta.cssFamily;
      textDiv.style.fontWeight = editRecord ? (editRecord.bold ? '700' : '400') : fontMeta.fontWeight;
      textDiv.style.fontStyle = editRecord ? (editRecord.italic ? 'italic' : 'normal') : fontMeta.fontStyle;
      textDiv.dataset.itemIndex = String(idx);

      const isSelected = AppState.selectedObject && AppState.selectedObject.type === 'existing-text' && AppState.selectedObject.id === `${pageNum}_${idx}`;

      if (editRecord && !editRecord.syncedInPdf) {
        textDiv.innerText = editRecord.newText;
        textDiv.style.color = editRecord.colorHex || '#1e293b';
        textDiv.style.backgroundColor = 'transparent';
        textDiv.style.zIndex = '26';
        textDiv.dataset.edited = 'true';
      } else {
        textDiv.innerText = editRecord ? editRecord.newText : item.str;
        textDiv.style.color = 'transparent';
        textDiv.style.backgroundColor = 'transparent';
        textDiv.style.zIndex = '22';
        textDiv.dataset.edited = editRecord ? 'true' : 'false';
      }

      textDiv.style.pointerEvents = isEditMode ? 'auto' : 'none';
      textDiv.style.border = 'none';
      if (isEditMode) {
        textDiv.style.boxShadow = editMoveMode ? '0 0 0 1px rgba(99, 102, 241, 0.6)' : '0 0 0 1px rgba(59, 130, 246, 0.45)';
        textDiv.style.cursor = editMoveMode ? 'move' : 'pointer';
        textDiv.title = editMoveMode ? 'Drag to move text (transparent background)' : 'Click to edit text in-place';
      } else {
        textDiv.style.boxShadow = 'none';
      }

      if (isSelected && isEditMode) {
        textDiv.style.boxShadow = 'none';
        textDiv.style.outline = '1.5px solid #2563eb';
        textDiv.style.outlineOffset = '1px';
        textDiv.style.zIndex = '45';
      }

      const infoObj = {
        item,
        idx,
        pageNum,
        pdfX: bx,
        pdfTop: origPdfTop,
        pdfWidth: baseW,
        pdfHeight: baseFontSize * 1.1,
        baseFontSize,
        fontMeta,
        vpTop: topPos,
        vpX: effLeftPx,
        vpW,
        vpH: activeVpSize * 1.15,
      };

      const attachDrag = (startEvent) => {
        if (textDiv.contentEditable === 'true') return;
        startEvent.preventDefault();
        startEvent.stopPropagation();
        const startX = startEvent.clientX;
        const startY = startEvent.clientY;
        const baseX = effPdfX;
        const baseTop = effPdfTop;
        let moved = false;
        let curPdfX = baseX;
        let curPdfTop = baseTop;
        const sample = sampleCanvasTextAppearance(bx * scale, (by - baseFontSize * 0.92) * scale, vpW, activeVpSize * 1.15);
        const origColorHex = editRecord ? editRecord.colorHex : (item.colorHex || sample.inkHex);
        const origBgHex = editRecord ? editRecord.bgColorHex : (item.bgColorHex || sample.bgHex);

        const dragMask = document.createElement('div');
        dragMask.className = 'existing-text-item pointer-events-none';
        dragMask.style.left = `${bx * scale}px`;
        dragMask.style.top = `${origPdfTop * scale}px`;
        dragMask.style.minWidth = `${baseW * scale}px`;
        dragMask.style.height = `${baseFontSize * 1.15 * scale}px`;
        dragMask.style.backgroundColor = origBgHex;
        dragMask.style.zIndex = '23';

        const onMove = (ev) => {
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;
          if (Math.hypot(dx, dy) >= 3 && !moved) {
            moved = true;
            layer.appendChild(dragMask);
            textDiv.innerText = editRecord ? editRecord.newText : item.str;
            textDiv.style.color = origColorHex;
            textDiv.style.backgroundColor = 'transparent';
            textDiv.style.zIndex = '55';
          }
          if (!moved) return;
          curPdfX = Math.max(4, baseX + dx / scale);
          curPdfTop = Math.max(4, baseTop + dy / scale);
          textDiv.style.left = `${curPdfX * scale}px`;
          textDiv.style.top = `${curPdfTop * scale}px`;
        };

        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          try { dragMask.remove(); } catch {}
          if (!moved) {
            selectExistingTextObject(textDiv, infoObj);
            return;
          }
          const prevClone = editRecord ? { ...editRecord } : null;
          const nextEntry = {
            id: editRecord ? editRecord.id : genId('edit'),
            pageNum,
            itemIndex: idx,
            pdfX: bx,
            pdfTop: origPdfTop,
            pdfWidth: baseW,
            pdfHeight: baseFontSize * 1.1,
            origText: item.str,
            newText: editRecord ? editRecord.newText : item.str,
            deleted: false,
            fontFamily: editRecord ? editRecord.fontFamily : fontMeta.cssFamily,
            fontSize: activeSizePdf,
            bold: editRecord ? editRecord.bold : fontMeta.isBold,
            italic: editRecord ? editRecord.italic : fontMeta.isItalic,
            colorHex: origColorHex,
            bgColorHex: origBgHex,
            targetPdfX: curPdfX,
            targetPdfTop: curPdfTop,
            transparentBg: true,
            opacity: 1,
            constrainWidth: false,
            syncedInPdf: false,
          };
          applyEditedTextRecord(doc, nextEntry);
          pushHistoryAction({
            label: 'Move Text',
            undo: () => restoreEditedTextRecord(doc, pageNum, idx, prevClone),
            redo: () => {
              applyEditedTextRecord(doc, { ...nextEntry, syncedInPdf: false });
              void syncDesktopLivePdfAfterWordEdit(doc, pageNum, 'Moved text (transparent bg) & PDF updated ✓');
            },
          });
          renderExistingTextLayer();
          void syncDesktopLivePdfAfterWordEdit(doc, pageNum, 'Moved text (transparent bg) & PDF updated ✓');
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      };

      if (isEditMode && isSelected) {
        const grip = document.createElement('button');
        grip.type = 'button';
        grip.innerText = '✥';
        grip.title = 'Drag to desired location (transparent background)';
        grip.className = 'absolute w-4 h-4 rounded-full bg-indigo-600 text-white text-[9px] flex items-center justify-center shadow cursor-move pointer-events-auto z-50';
        grip.style.left = `${Math.max(2, effLeftPx - 14)}px`;
        grip.style.top = `${Math.max(2, topPos - 6)}px`;
        grip.addEventListener('mousedown', attachDrag);
        grip.addEventListener('click', (ev) => ev.stopPropagation());
        layer.appendChild(grip);
      }

      textDiv.addEventListener('mousedown', (e) => {
        if (AppState.activeTool === 'edit-text' && editMoveMode && textDiv.contentEditable !== 'true') {
          attachDrag(e);
        }
      });

      textDiv.addEventListener('click', (e) => {
        if (AppState.activeTool !== 'edit-text') return;
        e.stopPropagation();
        if (editMoveMode) return;
        if (textDiv.contentEditable === 'true') {
          textDiv.focus();
          return;
        }
        startEditingExistingText(textDiv, infoObj);
      });

      textDiv.addEventListener('dblclick', (e) => {
        if (AppState.activeTool !== 'edit-text' || editMoveMode) return;
        e.stopPropagation();
        if (textDiv.contentEditable !== 'true') {
          startEditingExistingText(textDiv, infoObj);
        }
      });

      layer.appendChild(textDiv);
    });
  }

  function selectExistingTextObject(textDiv, info) {
    const doc = getActiveDoc();
    if (!doc) return;
    window.clearAllObjectSelections(false);
    AppState.selectedObject = { type: 'existing-text', id: `${info.pageNum}_${info.idx}` };
    textDiv.style.outline = '1.5px solid #2563eb';
    textDiv.style.outlineOffset = '1px';
    textDiv.style.zIndex = '45';

    let bar = document.getElementById('existingTextToolbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'existingTextToolbar';
      bar.className = 'absolute z-50 flex items-center gap-1 px-2 py-1 bg-slate-900 text-white rounded-md shadow-xl text-[11px] font-bold whitespace-nowrap pointer-events-auto';
      document.getElementById('textAnnotationsContainer').appendChild(bar);
      bar.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      bar.addEventListener('click', (e) => e.stopPropagation());
    }

    const existingEdit = doc.edits.editedTexts.find((e) => e.pageNum === info.pageNum && e.itemIndex === info.idx);
    const activeText = existingEdit ? existingEdit.newText : info.item.str;
    const isTrans = existingEdit ? existingEdit.transparentBg !== false : true;

    bar.innerHTML = `
      <button id="exEditBtn" class="hover:bg-blue-600 px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer"><i class="fa-solid fa-pen"></i> Edit</button>
      <button id="exDragBtn" class="${editMoveMode ? 'bg-indigo-600' : 'hover:bg-indigo-600'} px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer" title="Toggle drag mode to move text anywhere"><span>✥</span> Drag Text</button>
      <button id="exTransBgBtn" class="${isTrans ? 'bg-emerald-600' : 'hover:bg-slate-700'} px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer" title="Text background is transparent so it takes the page background">${isTrans ? 'Transparent Bg ✓' : 'Transparent Bg'}</button>
      <button id="exCopyBtn" class="hover:bg-slate-700 px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer"><i class="fa-solid fa-copy"></i> Copy</button>
      <button id="exDupBtn" class="hover:bg-slate-700 px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer"><i class="fa-solid fa-clone"></i> Duplicate</button>
      <button id="exDelBtn" class="hover:bg-red-600 px-2 py-0.5 rounded flex items-center gap-1 text-red-300 hover:text-white cursor-pointer"><i class="fa-solid fa-trash"></i> Delete</button>
    `;
    bar.style.display = 'flex';
    bar.style.left = textDiv.style.left;
    bar.style.top = `${Math.max(4, parseFloat(textDiv.style.top) - 34)}px`;

    bar.querySelector('#exEditBtn').onclick = () => startEditingExistingText(textDiv, info);
    bar.querySelector('#exDragBtn').onclick = () => {
      if (textDiv.contentEditable === 'true' && typeof textDiv._commitEdit === 'function') {
        textDiv._commitEdit();
      }
      toggleEditMoveMode();
    };
    bar.querySelector('#exTransBgBtn').onclick = () => {
      const committedText = textDiv.contentEditable === 'true'
        ? textDiv.innerText.replace(/\r?\n/g, ' ').trim()
        : (existingEdit ? existingEdit.newText : info.item.str);
      if (textDiv.contentEditable === 'true') {
        textDiv._cancelEdit && textDiv._cancelEdit(true);
      }
      const prevClone = existingEdit ? { ...existingEdit } : null;
      const sample = sampleCanvasTextAppearance(info.vpX, info.vpTop, info.vpW, info.vpH);
      const toggled = {
        id: existingEdit ? existingEdit.id : genId('edit'),
        pageNum: info.pageNum,
        itemIndex: info.idx,
        pdfX: info.pdfX,
        pdfTop: info.pdfTop,
        pdfWidth: info.pdfWidth,
        pdfHeight: info.pdfHeight,
        origText: info.item.str,
        newText: committedText || info.item.str,
        deleted: false,
        fontFamily: existingEdit ? existingEdit.fontFamily : info.fontMeta.cssFamily,
        fontSize: existingEdit ? existingEdit.fontSize : info.baseFontSize,
        bold: existingEdit ? existingEdit.bold : info.fontMeta.isBold,
        italic: existingEdit ? existingEdit.italic : info.fontMeta.isItalic,
        colorHex: existingEdit ? existingEdit.colorHex : (info.item.colorHex || sample.inkHex),
        bgColorHex: existingEdit ? existingEdit.bgColorHex : (info.item.bgColorHex || sample.bgHex),
        targetPdfX: existingEdit?.targetPdfX,
        targetPdfTop: existingEdit?.targetPdfTop,
        transparentBg: !isTrans,
        opacity: 1,
        syncedInPdf: false,
      };
      applyEditedTextRecord(doc, toggled);
      pushHistoryAction({
        label: 'Toggle Transparent Text Bg',
        undo: () => restoreEditedTextRecord(doc, info.pageNum, info.idx, prevClone),
        redo: () => {
          applyEditedTextRecord(doc, toggled);
          void syncDesktopLivePdfAfterWordEdit(doc, info.pageNum, 'Updated text background & PDF ✓');
        },
      });
      renderExistingTextLayer();
      void syncDesktopLivePdfAfterWordEdit(doc, info.pageNum, toggled.transparentBg ? 'Transparent background enabled ✓' : 'Background fill restored ✓');
    };
    bar.querySelector('#exCopyBtn').onclick = () => {
      const txt = textDiv.contentEditable === 'true'
        ? textDiv.innerText.replace(/\r?\n/g, ' ').trim()
        : activeText;
      navigator.clipboard.writeText(txt);
      window.showStatus('Copied text to clipboard.');
    };
    bar.querySelector('#exDupBtn').onclick = () => {
      const txt = textDiv.contentEditable === 'true'
        ? textDiv.innerText.replace(/\r?\n/g, ' ').trim()
        : activeText;
      const sample = sampleCanvasTextAppearance(info.vpX, info.vpTop, info.vpW, info.vpH);
      createFloatingTextAtPdfCoords(info.pdfX + 16, info.pdfTop + 16, txt, {
        fontFamily: info.fontMeta.cssFamily,
        fontSize: info.baseFontSize,
        bold: info.fontMeta.isBold || sample.inferredBold,
        italic: info.fontMeta.isItalic,
        colorHex: existingEdit ? existingEdit.colorHex : (info.item.colorHex || sample.inkHex),
      });
    };
    bar.querySelector('#exDelBtn').onclick = () => {
      if (textDiv.contentEditable === 'true' && typeof textDiv._cancelEdit === 'function') {
        textDiv._cancelEdit(true);
      }
      const prevClone = existingEdit ? { ...existingEdit } : null;
      const sample = sampleCanvasTextAppearance(info.vpX, info.vpTop, info.vpW, info.vpH);
      const delEntry = {
        id: existingEdit ? existingEdit.id : genId('edit'),
        pageNum: info.pageNum,
        itemIndex: info.idx,
        pdfX: info.pdfX,
        pdfTop: info.pdfTop,
        pdfWidth: info.pdfWidth,
        pdfHeight: info.pdfHeight,
        origText: info.item.str,
        newText: '',
        deleted: true,
        fontFamily: info.fontMeta.cssFamily,
        fontSize: info.baseFontSize,
        bold: info.fontMeta.isBold || sample.inferredBold,
        italic: info.fontMeta.isItalic,
        colorHex: info.item.colorHex || sample.inkHex,
        bgColorHex: info.item.bgColorHex || sample.bgHex,
        opacity: 1,
      };
      applyEditedTextRecord(doc, delEntry);
      bar.style.display = 'none';
      pushHistoryAction({
        label: 'Delete Existing Text',
        undo: () => restoreEditedTextRecord(doc, info.pageNum, info.idx, prevClone),
        redo: () => {
          applyEditedTextRecord(doc, delEntry);
          void syncDesktopLivePdfAfterWordEdit(doc, info.pageNum, 'Deleted word & updated PDF');
        },
      });
      renderExistingTextLayer();
      void syncDesktopLivePdfAfterWordEdit(doc, info.pageNum, 'Deleted word & updated PDF ✓');
    };
  }

  async function syncDesktopLivePdfAfterWordEdit(doc, pageNum, statusLabel) {
    if (!doc || !doc.sourceBytes || !window.PDFForWorkSerializer) return;
    try {
      const updatedBytes = await window.PDFForWorkSerializer.exportEditedPdf(doc.sourceBytes, {
        editedTexts: doc.edits.editedTexts,
        floatingTexts: doc.edits.floatingTexts,
      });
      doc.liveSourceBytes = updatedBytes;
      const task = pdfjsLib.getDocument({
        data: updatedBytes.slice(),
        cMapUrl: './vendor/pdfjs/cmaps/',
        cMapPacked: true,
      });
      doc.livePdfDoc = await task.promise;
      doc.edits.editedTexts.forEach((e) => {
        if (e.pageNum === pageNum) e.syncedInPdf = true;
      });
      const activeEditEl = document.querySelector('#existingTextLayer .existing-text-item[contenteditable="true"]');
      const activeIdx = activeEditEl ? activeEditEl.dataset.itemIndex : null;
      const activeDraft = activeEditEl ? activeEditEl.innerText : null;
      if (getActiveDoc() && getActiveDoc().id === doc.id && getActiveDoc().pageNumber === pageNum) {
        await window.PDFForWorkViewer.renderActivePage();
        if (activeIdx !== null) {
          const restoredSpan = document.querySelector(`#existingTextLayer .existing-text-item[data-item-index="${activeIdx}"]`);
          if (restoredSpan && restoredSpan.contentEditable !== 'true') {
            restoredSpan.click();
            if (restoredSpan.contentEditable === 'true' && activeDraft !== null) {
              restoredSpan.innerText = activeDraft;
            }
          }
        }
      }
      if (statusLabel) window.showStatus(statusLabel);
    } catch (err) {
      console.warn('Desktop live PDF sync note:', err);
    }
  }

  function applyEditedTextRecord(doc, entry) {
    const idx = doc.edits.editedTexts.findIndex((e) => e.pageNum === entry.pageNum && e.itemIndex === entry.itemIndex);
    if (idx >= 0) doc.edits.editedTexts[idx] = { ...entry };
    else doc.edits.editedTexts.push({ ...entry });
    doc.dirty = true;
    window.PDFForWorkViewer.renderDocumentTabsBar();
  }

  function restoreEditedTextRecord(doc, pageNum, itemIndex, prevEntry) {
    const idx = doc.edits.editedTexts.findIndex((e) => e.pageNum === pageNum && e.itemIndex === itemIndex);
    if (prevEntry) {
      prevEntry.syncedInPdf = false;
      if (idx >= 0) doc.edits.editedTexts[idx] = { ...prevEntry };
      else doc.edits.editedTexts.push({ ...prevEntry });
    } else if (idx >= 0) {
      doc.edits.editedTexts.splice(idx, 1);
    }
    window.PDFForWorkViewer.renderDocumentTabsBar();
    void syncDesktopLivePdfAfterWordEdit(doc, pageNum, 'Undid edit & updated PDF');
  }

  function startEditingExistingText(textDiv, info) {
    if (textDiv.contentEditable === 'true') {
      textDiv.focus();
      return;
    }
    const doc = getActiveDoc();
    if (!doc) return;
    selectExistingTextObject(textDiv, info);

    const existingEdit = doc.edits.editedTexts.find((e) => e.pageNum === info.pageNum && e.itemIndex === info.idx);
    const scale = doc.scale || 1;
    const hasMoved = Boolean(
      existingEdit &&
        ((existingEdit.targetPdfX !== undefined && Math.abs(existingEdit.targetPdfX - existingEdit.pdfX) > 0.5) ||
          (existingEdit.targetPdfTop !== undefined && Math.abs(existingEdit.targetPdfTop - existingEdit.pdfTop) > 0.5)),
    );
    const sampleX = hasMoved && existingEdit?.targetPdfX !== undefined ? existingEdit.targetPdfX * scale : info.vpX;
    const sampleTop = hasMoved && existingEdit?.targetPdfTop !== undefined ? existingEdit.targetPdfTop * scale : info.vpTop;
    const sample = sampleCanvasTextAppearance(sampleX, sampleTop, info.vpW, info.vpH);
    const colorHex = existingEdit ? existingEdit.colorHex : (info.item.colorHex || sample.inkHex);
    const bgColorHex = existingEdit ? existingEdit.bgColorHex : (info.item.bgColorHex || sample.bgHex);
    const maskFillHex = sample.bgHex || bgColorHex;
    const outScale = window.currentCanvasOutputScale || 1;
    const totalPxScale = scale * outScale;
    let calibratedSize = existingEdit ? existingEdit.fontSize : info.baseFontSize;
    let strokeBoldHint = false;
    if (!existingEdit && typeof measureVisualWordMetrics === 'function' && _measureCtx && sample.coreHeightPx) {
      const corePdfH = sample.coreHeightPx / totalPxScale;
      const strokePdfW = (sample.strokeWidthPx || 0) / totalPxScale;
      const vis = measureVisualWordMetrics(
        _measureCtx,
        info.item.str,
        info.fontMeta.cssFamily,
        info.fontMeta.isBold,
        info.fontMeta.isItalic,
        corePdfH,
        strokePdfW,
        info.baseFontSize,
      );
      strokeBoldHint = vis.strokeBold;
      const expectedPx = info.baseFontSize * vis.spanFrac * totalPxScale;
      const relDiff = Math.abs(vis.visualFontSizePdf - info.baseFontSize) / Math.max(1, info.baseFontSize);
      const hasAlnum = String(info.item.str || '').length >= 2 && /[A-Za-z0-9$€£₹]/.test(info.item.str);
      if (hasAlnum && sample.coreHeightPx >= 5) {
        if (!info.fontMeta.fontKnown && Math.abs(sample.coreHeightPx - expectedPx) >= 1.5 && relDiff > 0.06 && relDiff <= 0.65) {
          calibratedSize = vis.visualFontSizePdf;
        } else if (info.fontMeta.fontKnown && Math.abs(sample.coreHeightPx - expectedPx) >= 2.4 && relDiff > 0.14 && relDiff <= 0.65) {
          calibratedSize = vis.visualFontSizePdf;
        }
      }
    }
    const effectiveBold = existingEdit
      ? Boolean(existingEdit.bold)
      : (info.fontMeta.isBold || (!info.fontMeta.weightExplicit && (strokeBoldHint || sample.inferredBold)));
    const beforeText = existingEdit ? existingEdit.newText : info.item.str;

    const layer = document.getElementById('existingTextLayer');
    layer?.querySelectorAll('[data-edit-mask="true"]').forEach((m) => m.remove());
    // Mask the underlying canvas word whenever canvas currently draws ink at textDiv's box
    // so only ONE copy of the text is ever visible while typing!
    const canvasHasWordAtCurrentBox = !existingEdit || Boolean(existingEdit.syncedInPdf) || !hasMoved;
    let editCanvasMask = null;
    if (layer && canvasHasWordAtCurrentBox) {
      let measuredPxW = 0;
      if (_measureCtx) {
        _measureCtx.font = `${info.fontMeta.isItalic ? 'italic ' : ''}${effectiveBold ? '700 ' : '400 '}${calibratedSize * scale}px ${info.fontMeta.cssFamily}`;
        measuredPxW = _measureCtx.measureText(beforeText).width;
      }
      const boxW = Math.max(info.vpW, textDiv.offsetWidth || 0, measuredPxW);
      const boxH = Math.max(info.vpH, calibratedSize * scale * 1.15);
      editCanvasMask = buildCanvasMaskElement(info.vpX, info.vpTop, boxW, boxH, maskFillHex, '58', true);
      editCanvasMask.dataset.editMask = 'true';
      layer.insertBefore(editCanvasMask, textDiv);
    }

    textDiv.contentEditable = 'true';
    textDiv.innerText = beforeText;
    textDiv.style.fontSize = `${calibratedSize * scale}px`;
    textDiv.style.fontWeight = effectiveBold ? '700' : '400';
    textDiv.style.color = colorHex;
    textDiv.style.backgroundColor = 'transparent';
    textDiv.style.border = 'none';
    textDiv.style.outline = '1.5px solid #2563eb';
    textDiv.style.outlineOffset = '1px';
    textDiv.style.zIndex = '60';
    textDiv.focus();

    const range = document.createRange();
    range.selectNodeContents(textDiv);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);

    let committed = false;
    function cleanupMask() {
      if (editCanvasMask) {
        try { editCanvasMask.remove(); } catch {}
        editCanvasMask = null;
      }
    }

    function finishEdit(cancelled = false) {
      if (committed) return;
      committed = true;
      textDiv.contentEditable = 'false';
      cleanupMask();

      const afterText = cancelled ? beforeText : textDiv.innerText.replace(/\r?\n/g, ' ').trim();
      if (afterText === beforeText) {
        // Restore resting state in-place without clearing sibling nodes (so clicks on another word work immediately)
        textDiv.innerText = beforeText;
        textDiv.style.color = (existingEdit && !existingEdit.syncedInPdf) ? (existingEdit.colorHex || '#1e293b') : 'transparent';
        textDiv.style.border = 'none';
        textDiv.style.boxShadow = AppState.activeTool === 'edit-text'
          ? (editMoveMode ? '0 0 0 1px rgba(99, 102, 241, 0.6)' : '0 0 0 1px rgba(59, 130, 246, 0.45)')
          : 'none';
        textDiv.style.outline = 'none';
        textDiv.style.zIndex = (existingEdit && !existingEdit.syncedInPdf) ? '26' : '22';
        return;
      }

      const prevClone = existingEdit ? { ...existingEdit } : null;
      const newEntry = {
        id: existingEdit ? existingEdit.id : genId('edit'),
        pageNum: info.pageNum,
        itemIndex: info.idx,
        pdfX: info.pdfX,
        pdfTop: info.pdfTop,
        pdfWidth: info.pdfWidth,
        pdfHeight: info.pdfHeight,
        origText: info.item.str,
        newText: afterText,
        deleted: afterText.length === 0,
        fontFamily: info.fontMeta.cssFamily,
        fontSize: calibratedSize,
        bold: effectiveBold,
        italic: info.fontMeta.isItalic,
        colorHex,
        bgColorHex,
        targetPdfX: existingEdit?.targetPdfX,
        targetPdfTop: existingEdit?.targetPdfTop,
        transparentBg: existingEdit?.transparentBg !== false,
        opacity: 1,
        constrainWidth: existingEdit?.targetPdfX === undefined,
        fontKnown: Boolean(info.fontMeta.fontKnown),
        weightExplicit: Boolean(info.fontMeta.weightExplicit),
        source: info.item.source || 'native',
        syncedInPdf: false,
      };

      // Quick check runs immediately when word edit completes -> auto-corrects color/font/style/size
      let statusLabel = 'Style checked & PDF updated ✓';
      if (!newEntry.deleted && typeof reconcileEditStyleConsistency === 'function') {
        const baseVp = doc.pageViewports[info.pageNum] || window.currentPageViewport;
        const stylesMap = (doc.fontMetaByPage && doc.fontMetaByPage[info.pageNum]) || {};
        const editedIdxSet = new Set(
          doc.edits.editedTexts.filter((e) => e.pageNum === info.pageNum).map((e) => e.itemIndex),
        );
        editedIdxSet.add(info.idx);
        const peers = [];
        for (const { item: pItem, idx: pIdx } of getCombinedPageTextItems(doc, info.pageNum)) {
          if (pIdx === info.idx || editedIdxSet.has(pIdx) || !pItem.str || !pItem.str.trim()) continue;
          const pTx = pItem.transform || [12, 0, 0, 12, 0, 0];
          const [pbx, pby] = convertPdfPointToViewport(pTx[4], pTx[5], baseVp);
          const pSize = Math.max(8, pItem.height || Math.abs(pTx[3]) || Math.abs(pTx[0]) || 12);
          if (Math.abs((pby - pSize * 0.92) - info.pdfTop) > Math.max(8, pSize * 0.6)) continue;
          const pW = Math.max(8, pItem.width || pItem.str.length * pSize * 0.5);
          const pSample = sampleCanvasTextAppearance(pbx * scale, (pby - pSize * 0.92) * scale, pW * scale, pSize * 1.15 * scale);
          const st = stylesMap[pItem.fontName] || {};
          const pMeta = mapPdfFontMeta(pItem.fontName || '', pItem.fontFamily || st.fontFamily || '');
          peers.push({
            id: `p_${pIdx}`,
            pdfY: pby - pSize * 0.92,
            fontSize: pSize,
            fontFamily: pMeta.cssFamily,
            bold: Boolean(pItem.isBold || st.isBold || pMeta.isBold),
            italic: Boolean(pItem.isItalic || st.isItalic || pMeta.isItalic),
            colorHex: pItem.colorHex || pSample.inkHex,
            bgColorHex: pItem.bgColorHex || pSample.bgHex,
          });
        }
        if (peers.length > 0) {
          const { corrected, adjustments } = reconcileEditStyleConsistency(newEntry, peers, {});
          if (adjustments.length > 0) {
            Object.assign(newEntry, corrected);
            statusLabel = `Fixed ${adjustments.join(', ')} & PDF updated ✓`;
          }
        }
      }

      applyEditedTextRecord(doc, newEntry);
      pushHistoryAction({
        label: 'Edit Existing Text',
        undo: () => restoreEditedTextRecord(doc, info.pageNum, info.idx, prevClone),
        redo: () => {
          applyEditedTextRecord(doc, { ...newEntry, syncedInPdf: false });
          void syncDesktopLivePdfAfterWordEdit(doc, info.pageNum, statusLabel);
        },
      });
      // Update mask + word in-place immediately so sibling click handlers are preserved before async PDF sync
      if (layer) {
        layer.querySelectorAll(`[data-orig-mask-for="${info.idx}"]`).forEach((m) => m.remove());
        const origMask = buildCanvasMaskElement(
          newEntry.pdfX * scale,
          newEntry.pdfTop * scale,
          newEntry.pdfWidth * scale,
          (newEntry.pdfHeight + 2) * scale,
          newEntry.bgColorHex || '#ffffff',
          '23',
          false,
        );
        origMask.dataset.origMaskFor = String(info.idx);
        layer.insertBefore(origMask, textDiv);
        if (existingEdit?.syncedInPdf && hasMoved) {
          const movedMaskW = Math.max(info.vpW, textDiv.offsetWidth || info.vpW);
          const movedMask = buildCanvasMaskElement(
            info.vpX,
            info.vpTop,
            movedMaskW,
            Math.max(info.vpH, calibratedSize * scale * 1.15),
            maskFillHex,
            '23',
            false,
          );
          movedMask.dataset.origMaskFor = String(info.idx);
          layer.insertBefore(movedMask, textDiv);
        }
      }
      if (newEntry.deleted) {
        textDiv.innerText = '';
        textDiv.style.display = 'none';
      } else {
        textDiv.innerText = newEntry.newText;
        textDiv.style.fontFamily = newEntry.fontFamily;
        textDiv.style.fontSize = `${newEntry.fontSize * scale}px`;
        textDiv.style.fontWeight = newEntry.bold ? '700' : '400';
        textDiv.style.fontStyle = newEntry.italic ? 'italic' : 'normal';
        textDiv.style.color = newEntry.colorHex || '#1e293b';
        textDiv.style.backgroundColor = 'transparent';
        textDiv.style.border = 'none';
        textDiv.style.outline = 'none';
        textDiv.style.boxShadow = AppState.activeTool === 'edit-text'
          ? (editMoveMode ? '0 0 0 1px rgba(99, 102, 241, 0.6)' : '0 0 0 1px rgba(59, 130, 246, 0.45)')
          : 'none';
        textDiv.style.zIndex = '26';
        textDiv.dataset.edited = 'true';
      }
      window.showStatus('Checking style & updating PDF...');
      void syncDesktopLivePdfAfterWordEdit(doc, info.pageNum, statusLabel);
    }

    textDiv._commitEdit = () => finishEdit(false);
    textDiv._cancelEdit = (silent = false) => finishEdit(true || silent);
    textDiv.addEventListener('blur', () => finishEdit(false), { once: true });
    textDiv.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        finishEdit(false);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finishEdit(true);
      }
    });
  }

  /* ==================== 7B. SMART FLOATING ADD TEXT ==================== */
  function findNearbyCandidate(pdfX, pdfTop, doc) {
    const scale = doc.scale || 1;
    const baseVp = doc.pageViewports[doc.pageNumber] || window.currentPageViewport;
    const stylesMap = doc.fontMetaByPage[doc.pageNumber] || {};
    const items = getCombinedPageTextItems(doc, doc.pageNumber);
    const candidates = [];

    for (const { item, idx } of items) {
      if (!item.str || !item.str.trim()) continue;
      const tx = item.transform || [12, 0, 0, 12, 0, 0];
      const [bx, by] = convertPdfPointToViewport(tx[4], tx[5], baseVp);
      const fontSize = Math.max(8, item.height || Math.abs(tx[3]) || Math.abs(tx[0]) || 12);
      const width = Math.max(18, item.width || item.str.length * fontSize * 0.55);
      const styleEntry = stylesMap[item.fontName] || {};
      const meta = mapPdfFontMeta(item.fontName || '', styleEntry.fontFamily || '');
      candidates.push({
        x: bx * scale,
        y: (by - fontSize) * scale,
        vpX: bx * scale,
        vpTop: (by - fontSize) * scale,
        vpW: width * scale,
        vpH: fontSize * scale,
        str: item.str,
        fontFamily: meta.cssFamily,
        fontSize,
        bold: meta.isBold,
        italic: meta.isItalic,
      });
    }

    const hit = findNearestTextStyle(pdfX * scale, pdfTop * scale, candidates, 600);
    if (!hit) return null;
    const sample = sampleCanvasTextAppearance(hit.vpX, hit.vpTop, hit.vpW, hit.vpH);
    return {
      fontFamily: hit.fontFamily,
      fontSize: hit.fontSize,
      bold: hit.bold,
      italic: hit.italic,
      colorHex: sample.inkHex,
    };
  }

  function createFloatingTextAtPdfCoords(pdfX, pdfTop, initialText = 'Type text here...', styleOverrides = {}) {
    const doc = getActiveDoc();
    if (!doc) return null;

    const entry = {
      id: genId('ftext'),
      pageNum: doc.pageNumber,
      pdfX,
      pdfTop,
      pdfWidth: styleOverrides.pdfWidth || 170,
      pdfHeight: styleOverrides.pdfHeight || 30,
      text: initialText,
      fontFamily: styleOverrides.fontFamily || "'Segoe UI', Arial, sans-serif",
      fontSize: styleOverrides.fontSize || 14,
      bold: Boolean(styleOverrides.bold),
      italic: Boolean(styleOverrides.italic),
      underline: Boolean(styleOverrides.underline),
      colorHex: styleOverrides.colorHex || '#1e293b',
      opacity: styleOverrides.opacity !== undefined ? styleOverrides.opacity : 1,
      lineHeight: styleOverrides.lineHeight || 1.25,
      angleDeg: styleOverrides.angleDeg || 0,
      lockedPos: false,
      lockedRot: false,
    };

    doc.edits.floatingTexts.push(entry);
    doc.dirty = true;
    AppState.selectedObject = { type: 'floating-text', id: entry.id };

    pushHistoryAction({
      label: 'Add Floating Text',
      undo: () => {
        doc.edits.floatingTexts = doc.edits.floatingTexts.filter((f) => f.id !== entry.id);
      },
      redo: () => {
        doc.edits.floatingTexts.push(entry);
      },
    });

    window.PDFForWorkViewer.renderDocumentTabsBar();
    renderFloatingTextLayer(true);
    window.showStatus('Floating text added. Drag near PDF text for "Copy Nearby Font & Style".');
    return entry;
  }

  function renderFloatingTextLayer(autoFocusSelected = false) {
    const doc = getActiveDoc();
    const layer = document.getElementById('floatingTextLayer');
    if (!layer) return;
    layer.innerHTML = '';
    if (!doc) return;

    const scale = doc.scale || 1;
    const boxes = doc.edits.floatingTexts.filter((f) => f.pageNum === doc.pageNumber);

    boxes.forEach((boxData) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'absolute pointer-events-auto group select-none';
      wrapper.dataset.flBox = boxData.id;
      wrapper.style.left = `${boxData.pdfX * scale}px`;
      wrapper.style.top = `${boxData.pdfTop * scale}px`;
      wrapper.style.zIndex = '40';
      wrapper.style.transform = `rotate(${boxData.angleDeg || 0}deg)`;
      wrapper.tabIndex = 0;

      const isSelected = AppState.selectedObject && AppState.selectedObject.type === 'floating-text' && AppState.selectedObject.id === boxData.id;
      if (isSelected) {
        wrapper.style.outline = '2px solid #9333ea';
        wrapper.style.outlineOffset = '2px';
        wrapper.style.zIndex = '46';
      }

      const dragBar = document.createElement('div');
      dragBar.className = 'h-3 w-full bg-slate-200/90 hover:bg-purple-500 cursor-move rounded-t flex items-center justify-center';
      dragBar.innerHTML = '<span class="w-6 h-0.5 bg-slate-400 rounded"></span>';

      const textBox = document.createElement('div');
      textBox.className = 'floating-text-input px-2 py-1 bg-transparent border border-dashed border-slate-300/80 rounded-b outline-none whitespace-pre-wrap break-words';
      textBox.style.minWidth = `${Math.max(80, boxData.pdfWidth * scale)}px`;
      textBox.style.minHeight = `${Math.max(24, boxData.pdfHeight * scale)}px`;
      textBox.style.width = `${boxData.pdfWidth * scale}px`;
      textBox.style.fontFamily = boxData.fontFamily;
      textBox.style.fontSize = `${boxData.fontSize * scale}px`;
      textBox.style.fontWeight = boxData.bold ? '700' : '400';
      textBox.style.fontStyle = boxData.italic ? 'italic' : 'normal';
      textBox.style.textDecoration = boxData.underline ? 'underline' : 'none';
      textBox.style.color = boxData.colorHex;
      textBox.style.opacity = String(boxData.opacity);
      textBox.style.lineHeight = String(boxData.lineHeight || 1.25);
      textBox.contentEditable = isSelected && autoFocusSelected ? 'true' : 'false';
      textBox.innerText = boxData.text;

      // Smart "Copy Nearby Font & Style" suggestion pill
      const chip = document.createElement('button');
      chip.className = 'hidden absolute -top-9 left-0 z-50 items-center gap-1.5 px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-full text-[10px] font-bold shadow-lg cursor-pointer whitespace-nowrap';
      chip.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i><span>Copy Nearby Font & Style</span>';

      const resizeHandle = document.createElement('div');
      resizeHandle.dataset.flHandle = 'resize';
      resizeHandle.className = 'absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-purple-600 border-2 border-white cursor-se-resize rounded-full shadow z-50';
      resizeHandle.style.display = isSelected ? 'block' : 'none';

      const rotateHandle = document.createElement('div');
      rotateHandle.dataset.flHandle = 'rotate';
      rotateHandle.className = 'absolute -top-6 left-1/2 -translate-x-1/2 w-5 h-5 bg-purple-600 text-white rounded-full flex items-center justify-center cursor-grab text-[9px] shadow z-50';
      rotateHandle.innerHTML = '<i class="fa-solid fa-rotate-right"></i>';
      rotateHandle.style.display = isSelected ? 'flex' : 'none';

      wrapper.appendChild(chip);
      wrapper.appendChild(dragBar);
      wrapper.appendChild(textBox);
      wrapper.appendChild(resizeHandle);
      wrapper.appendChild(rotateHandle);
      layer.appendChild(wrapper);

      let nearbyStyle = findNearbyCandidate(boxData.pdfX, boxData.pdfTop, doc);
      if (isSelected && nearbyStyle) {
        chip.classList.remove('hidden');
        chip.classList.add('flex');
      }

      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!nearbyStyle) return;
        const prev = { ...boxData };
        Object.assign(boxData, nearbyStyle);
        pushHistoryAction({
          label: 'Copy Nearby Font & Style',
          undo: () => Object.assign(boxData, prev),
          redo: () => Object.assign(boxData, nearbyStyle),
        });
        renderFloatingTextLayer();
        window.showStatus(`Copied nearby font style (${Math.round(nearbyStyle.fontSize)}pt).`);
      });

      function attachCommitListener() {
        const beforeVal = boxData.text;
        textBox.addEventListener('blur', () => {
          textBox.contentEditable = 'false';
          const afterVal = textBox.innerText;
          if (afterVal !== beforeVal) {
            boxData.text = afterVal;
            boxData.pdfWidth = Math.max(80, textBox.offsetWidth / scale);
            boxData.pdfHeight = Math.max(24, textBox.offsetHeight / scale);
            pushHistoryAction({
              label: 'Edit Floating Text',
              undo: () => { boxData.text = beforeVal; },
              redo: () => { boxData.text = afterVal; },
            });
          }
        }, { once: true });
      }

      if (isSelected && autoFocusSelected) {
        setTimeout(() => {
          textBox.focus();
          const range = document.createRange();
          range.selectNodeContents(textBox);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          attachCommitListener();
        }, 10);
      }

      wrapper.addEventListener('click', (e) => {
        e.stopPropagation();
        if (AppState.selectedObject?.id !== boxData.id) {
          window.clearAllObjectSelections(false);
          AppState.selectedObject = { type: 'floating-text', id: boxData.id };
          wrapper.style.outline = '2px solid #9333ea';
          wrapper.style.outlineOffset = '2px';
          wrapper.style.zIndex = '46';
          resizeHandle.style.display = 'block';
          rotateHandle.style.display = 'flex';
          if (nearbyStyle) { chip.classList.remove('hidden'); chip.classList.add('flex'); }
        }
        showFloatingToolbar(boxData, wrapper);
      });

      textBox.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        textBox.contentEditable = 'true';
        textBox.focus();
        attachCommitListener();
      });

      // Drag, resize, rotate
      let mode = null;
      let startX = 0, startY = 0, origX = 0, origY = 0, origW = 0, origH = 0, origAng = 0;

      dragBar.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (boxData.lockedPos) { window.showStatus('Position is locked.'); return; }
        mode = 'drag';
        startX = e.clientX;
        startY = e.clientY;
        origX = boxData.pdfX;
        origY = boxData.pdfTop;
      });

      resizeHandle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        mode = 'resize';
        startX = e.clientX;
        startY = e.clientY;
        origW = boxData.pdfWidth;
        origH = boxData.pdfHeight;
      });

      rotateHandle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (boxData.lockedRot) { window.showStatus('Rotation is locked.'); return; }
        mode = 'rotate';
        startX = e.clientX;
        origAng = boxData.angleDeg || 0;
      });

      function onMouseMove(e) {
        if (!mode) return;
        const dxPdf = (e.clientX - startX) / scale;
        const dyPdf = (e.clientY - startY) / scale;
        if (mode === 'drag') {
          boxData.pdfX = origX + dxPdf;
          boxData.pdfTop = origY + dyPdf;
          wrapper.style.left = `${boxData.pdfX * scale}px`;
          wrapper.style.top = `${boxData.pdfTop * scale}px`;
          const flBar = document.getElementById('floatingTextToolbar');
          if (flBar && flBar.style.display !== 'none') {
            flBar.style.left = wrapper.style.left;
            flBar.style.top = `${Math.max(4, boxData.pdfTop * scale - 38)}px`;
          }
          nearbyStyle = findNearbyCandidate(boxData.pdfX, boxData.pdfTop, doc);
          if (nearbyStyle) {
            chip.classList.remove('hidden');
            chip.classList.add('flex');
          } else {
            chip.classList.add('hidden');
          }
        } else if (mode === 'resize') {
          boxData.pdfWidth = Math.max(60, origW + dxPdf);
          boxData.pdfHeight = Math.max(22, origH + dyPdf);
          textBox.style.width = `${boxData.pdfWidth * scale}px`;
          textBox.style.minHeight = `${boxData.pdfHeight * scale}px`;
        } else if (mode === 'rotate') {
          boxData.angleDeg = Math.round((origAng + (e.clientX - startX)) % 360);
          wrapper.style.transform = `rotate(${boxData.angleDeg}deg)`;
        }
      }

      function onMouseUp() {
        if (!mode) return;
        const activeMode = mode;
        mode = null;
        if (activeMode === 'drag' && (boxData.pdfX !== origX || boxData.pdfTop !== origY)) {
          const sx = origX, sy = origY, nx = boxData.pdfX, ny = boxData.pdfTop;
          pushHistoryAction({
            label: 'Move Floating Text',
            undo: () => { boxData.pdfX = sx; boxData.pdfTop = sy; },
            redo: () => { boxData.pdfX = nx; boxData.pdfTop = ny; },
          });
        } else if (activeMode === 'resize' && (boxData.pdfWidth !== origW || boxData.pdfHeight !== origH)) {
          const sw = origW, sh = origH, nw = boxData.pdfWidth, nh = boxData.pdfHeight;
          pushHistoryAction({
            label: 'Resize Floating Text',
            undo: () => { boxData.pdfWidth = sw; boxData.pdfHeight = sh; },
            redo: () => { boxData.pdfWidth = nw; boxData.pdfHeight = nh; },
          });
        } else if (activeMode === 'rotate' && boxData.angleDeg !== origAng) {
          const sa = origAng, na = boxData.angleDeg;
          pushHistoryAction({
            label: 'Rotate Floating Text',
            undo: () => { boxData.angleDeg = sa; },
            redo: () => { boxData.angleDeg = na; },
          });
        }
      }

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);

      wrapper.addEventListener('keydown', (e) => {
        if (textBox.contentEditable === 'true') return;
        const step = (e.shiftKey ? 10 : 2) / scale;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault();
          const ox = boxData.pdfX, oy = boxData.pdfTop;
          if (e.key === 'ArrowUp') boxData.pdfTop -= step;
          if (e.key === 'ArrowDown') boxData.pdfTop += step;
          if (e.key === 'ArrowLeft') boxData.pdfX -= step;
          if (e.key === 'ArrowRight') boxData.pdfX += step;
          const nx = boxData.pdfX, ny = boxData.pdfTop;
          pushHistoryAction({
            label: 'Nudge Floating Text',
            undo: () => { boxData.pdfX = ox; boxData.pdfTop = oy; },
            redo: () => { boxData.pdfX = nx; boxData.pdfTop = ny; },
          });
          renderFloatingTextLayer();
        }
      });

      if (isSelected) {
        showFloatingToolbar(boxData, wrapper);
      }
    });
  }

  function showFloatingToolbar(boxData, wrapper) {
    const doc = getActiveDoc();
    if (!doc) return;
    let bar = document.getElementById('floatingTextToolbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'floatingTextToolbar';
      bar.className = 'absolute z-50 flex items-center gap-1 px-2 py-1 bg-slate-900 text-white rounded-md shadow-xl text-[11px] font-bold whitespace-nowrap pointer-events-auto';
      document.getElementById('textAnnotationsContainer').appendChild(bar);
      bar.addEventListener('mousedown', (e) => e.stopPropagation());
      bar.addEventListener('click', (e) => e.stopPropagation());
    }

    bar.innerHTML = `
      <button id="flDecSize" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer" title="Smaller">A-</button>
      <button id="flIncSize" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer" title="Larger">A+</button>
      <button id="flBold" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer ${boxData.bold ? 'bg-purple-600' : ''}" title="Bold">B</button>
      <button id="flItalic" class="hover:bg-slate-700 px-1.5 py-0.5 rounded italic cursor-pointer ${boxData.italic ? 'bg-purple-600' : ''}" title="Italic">I</button>
      <input id="flColor" type="color" value="${parseCssColorToHex(boxData.colorHex)}" class="w-5 h-5 rounded cursor-pointer bg-transparent border-0" title="Text Color">
      <button id="flCopyBtn" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer" title="Copy"><i class="fa-solid fa-copy"></i></button>
      <button id="flDupBtn" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer" title="Duplicate"><i class="fa-solid fa-clone"></i></button>
      <button id="flLockPosBtn" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer ${boxData.lockedPos ? 'bg-amber-600' : ''}" title="Lock Position"><i class="fa-solid fa-up-down-left-right"></i></button>
      <button id="flLockRotBtn" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer ${boxData.lockedRot ? 'bg-amber-600' : ''}" title="Lock Rotation"><i class="fa-solid fa-rotate"></i></button>
      <button id="flDelBtn" class="hover:bg-red-600 px-1.5 py-0.5 rounded text-red-300 hover:text-white cursor-pointer" title="Delete"><i class="fa-solid fa-trash"></i></button>
    `;
    bar.style.display = 'flex';
    bar.style.left = wrapper.style.left;
    bar.style.top = `${Math.max(4, parseFloat(wrapper.style.top) - 38)}px`;

    const mutate = (label, fn) => {
      const prev = { ...boxData };
      fn();
      const next = { ...boxData };
      pushHistoryAction({
        label,
        undo: () => Object.assign(boxData, prev),
        redo: () => Object.assign(boxData, next),
      });
      renderFloatingTextLayer();
    };

    bar.querySelector('#flDecSize').onclick = () => mutate('Decrease Font Size', () => { boxData.fontSize = Math.max(7, boxData.fontSize - 2); });
    bar.querySelector('#flIncSize').onclick = () => mutate('Increase Font Size', () => { boxData.fontSize = Math.min(72, boxData.fontSize + 2); });
    bar.querySelector('#flBold').onclick = () => mutate('Toggle Bold', () => { boxData.bold = !boxData.bold; });
    bar.querySelector('#flItalic').onclick = () => mutate('Toggle Italic', () => { boxData.italic = !boxData.italic; });
    bar.querySelector('#flColor').onchange = (e) => mutate('Change Text Color', () => { boxData.colorHex = e.target.value; });
    bar.querySelector('#flCopyBtn').onclick = () => { navigator.clipboard.writeText(boxData.text); window.showStatus('Copied floating text.'); };
    bar.querySelector('#flDupBtn').onclick = () => createFloatingTextAtPdfCoords(boxData.pdfX + 20, boxData.pdfTop + 20, boxData.text, boxData);
    bar.querySelector('#flLockPosBtn').onclick = () => { boxData.lockedPos = !boxData.lockedPos; renderFloatingTextLayer(); };
    bar.querySelector('#flLockRotBtn').onclick = () => { boxData.lockedRot = !boxData.lockedRot; renderFloatingTextLayer(); };
    bar.querySelector('#flDelBtn').onclick = () => {
      const removed = { ...boxData };
      doc.edits.floatingTexts = doc.edits.floatingTexts.filter((f) => f.id !== boxData.id);
      AppState.selectedObject = null;
      bar.style.display = 'none';
      pushHistoryAction({
        label: 'Delete Floating Text',
        undo: () => doc.edits.floatingTexts.push(removed),
        redo: () => { doc.edits.floatingTexts = doc.edits.floatingTexts.filter((f) => f.id !== removed.id); },
      });
      renderFloatingTextLayer();
    };
  }

  window.renderExistingTextLayer = renderExistingTextLayer;
  window.PDFForWorkTextTools = {
    renderExistingTextLayer,
    renderFloatingTextLayer,
    createFloatingTextAtPdfCoords,
    clearTextSelections,
    toggleEditMoveMode,
  };
})();
