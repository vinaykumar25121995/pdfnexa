/**
 * PDFforWORK Image Tools: Add Image, Edit Image (Mask & Replace), 8-Point Resize,
 * Rotation, Flip H/V, Align, Layering, and MS Word-Style Layout Options
 */
(function () {
  const { AppState, getActiveDoc, pushHistoryAction, setActiveTool } = window.PDFForWorkState;
  const { genId } = window.PDFForWorkViewer;

  let pendingImageTarget = null; // { mode: 'add' | 'replace' | 'mask-replace', replaceId, maskBounds }

  function normalizeImageToPngOrJpg(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || 200;
        const h = img.naturalHeight || 160;
        // Convert non-PNG/JPG (WebP/GIF/SVG/BMP) to PNG via offscreen canvas so pdf-lib never fails
        const isDirect = dataUrl.startsWith('data:image/png') || dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg');
        if (isDirect) {
          resolve({ dataUrl, naturalWidth: w, naturalHeight: h });
          return;
        }
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve({ dataUrl: c.toDataURL('image/png'), naturalWidth: w, naturalHeight: h });
      };
      img.onerror = () => reject(new Error('Could not decode selected image.'));
      img.src = dataUrl;
    });
  }

  async function triggerImageSelection(targetOpts = { mode: 'add' }) {
    pendingImageTarget = targetOpts;
    if (window.pdfForWorkAPI && typeof window.pdfForWorkAPI.openImageDialog === 'function') {
      const res = await window.pdfForWorkAPI.openImageDialog();
      if (res && res.dataUrl) {
        await handlePickedImageDataUrl(res.dataUrl);
      } else {
        pendingImageTarget = null;
      }
      return;
    }
    const imageInput = document.getElementById('imageInput');
    imageInput.value = '';
    imageInput.click();
  }

  async function handlePickedImageDataUrl(rawDataUrl) {
    const doc = getActiveDoc();
    if (!doc) {
      window.showStatus('Open a PDF first, then insert your image.');
      pendingImageTarget = null;
      return;
    }

    try {
      const normalized = await normalizeImageToPngOrJpg(rawDataUrl);
      const target = pendingImageTarget || { mode: 'add' };
      pendingImageTarget = null;

      if (target.mode === 'replace' && target.replaceId) {
        const existing = doc.edits.images.find((im) => im.id === target.replaceId);
        if (existing) {
          const prevData = existing.dataUrl;
          const prevRaw = existing.rawDataUrl;
          const prevCrop = existing.crop ? { ...existing.crop } : { top: 0, right: 0, bottom: 0, left: 0 };
          existing.dataUrl = normalized.dataUrl;
          existing.rawDataUrl = normalized.dataUrl;
          existing.crop = { top: 0, right: 0, bottom: 0, left: 0 };
          pushHistoryAction({
            label: 'Replace Image',
            undo: () => {
              existing.dataUrl = prevData;
              existing.rawDataUrl = prevRaw;
              existing.crop = prevCrop;
            },
            redo: () => {
              existing.dataUrl = normalized.dataUrl;
              existing.rawDataUrl = normalized.dataUrl;
              existing.crop = { top: 0, right: 0, bottom: 0, left: 0 };
            },
          });
          window.renderActiveOverlays();
          window.showStatus('Replaced image successfully.');
          return;
        }
      }

      if (target.mode === 'mask-replace' && target.maskBounds) {
        const b = target.maskBounds;
        const maskEntry = {
          id: genId('imask'),
          pageNum: doc.pageNumber,
          pdfX: b.pdfX,
          pdfTop: b.pdfTop,
          pdfWidth: b.pdfWidth,
          pdfHeight: b.pdfHeight,
          bgColorHex: '#ffffff',
        };
        const imgEntry = createImageModel(doc.pageNumber, b.pdfX, b.pdfTop, b.pdfWidth, b.pdfHeight, normalized.dataUrl);
        doc.edits.imageMasks.push(maskEntry);
        doc.edits.images.push(imgEntry);
        AppState.selectedObject = { type: 'image', id: imgEntry.id };
        pushHistoryAction({
          label: 'Edit / Replace PDF Image',
          undo: () => {
            doc.edits.imageMasks = doc.edits.imageMasks.filter((m) => m.id !== maskEntry.id);
            doc.edits.images = doc.edits.images.filter((im) => im.id !== imgEntry.id);
          },
          redo: () => {
            doc.edits.imageMasks.push(maskEntry);
            doc.edits.images.push(imgEntry);
          },
        });
        setActiveTool('select');
        window.renderActiveOverlays();
        window.showStatus('Original PDF image masked and replaced.');
        return;
      }

      // Default: Add new image scaled nicely
      const aspect = normalized.naturalWidth / Math.max(1, normalized.naturalHeight);
      const pdfW = Math.min(240, Math.max(90, normalized.naturalWidth * 0.5));
      const pdfH = Math.max(50, pdfW / aspect);
      const imgEntry = createImageModel(doc.pageNumber, 90, 100, pdfW, pdfH, normalized.dataUrl);
      doc.edits.images.push(imgEntry);
      AppState.selectedObject = { type: 'image', id: imgEntry.id };
      pushHistoryAction({
        label: 'Add Image',
        undo: () => { doc.edits.images = doc.edits.images.filter((im) => im.id !== imgEntry.id); },
        redo: () => { doc.edits.images.push(imgEntry); },
      });
      window.renderActiveOverlays();
      window.showStatus('Image added. Drag, resize, rotate, or set MS Word Layout Options.');
    } catch (err) {
      window.showStatus(`Image error: ${err.message}`);
    }
  }

  function createImageModel(pageNum, pdfX, pdfTop, pdfWidth, pdfHeight, dataUrl) {
    return {
      id: genId('img'),
      pageNum,
      pdfX,
      pdfTop,
      pdfWidth,
      pdfHeight,
      dataUrl,
      rawDataUrl: dataUrl,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
      brightness: 100,
      opacity: 1,
      angleDeg: 0,
      flipH: false,
      flipV: false,
      lockAspect: true,
      zIndex: 42,
      layoutMode: 'In Front of Text',
      moveWithText: true,
      fixPosition: false,
    };
  }

  async function renderCroppedDataUrl(rawUrl, crop) {
    return await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => {
        const cTop = Math.max(0, Math.min(0.45, crop?.top ?? 0));
        const cRight = Math.max(0, Math.min(0.45, crop?.right ?? 0));
        const cBottom = Math.max(0, Math.min(0.45, crop?.bottom ?? 0));
        const cLeft = Math.max(0, Math.min(0.45, crop?.left ?? 0));
        const sx = Math.round(im.width * cLeft);
        const sy = Math.round(im.height * cTop);
        const sw = Math.max(2, Math.round(im.width * Math.max(0.05, 1 - cLeft - cRight)));
        const sh = Math.max(2, Math.round(im.height * Math.max(0.05, 1 - cTop - cBottom)));
        const c = document.createElement('canvas');
        c.width = sw;
        c.height = sh;
        c.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
        resolve({ dataUrl: c.toDataURL('image/png'), width: sw, height: sh });
      };
      im.onerror = () => reject(new Error('Image crop decode failed'));
      im.src = rawUrl;
    });
  }

  async function prepareImagesForPdfExport(images) {
    const out = [];
    for (const item of images || []) {
      const hasBr = typeof item.brightness === 'number' && Math.abs(item.brightness - 100) >= 1;
      const hasFlip = Boolean(item.flipH || item.flipV);
      if (!hasBr && !hasFlip) {
        out.push(item);
        continue;
      }
      const processedUrl = await new Promise((resolve) => {
        const im = new Image();
        im.onload = () => {
          const c = document.createElement('canvas');
          c.width = Math.max(1, im.width);
          c.height = Math.max(1, im.height);
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.translate(c.width / 2, c.height / 2);
          ctx.scale(item.flipH ? -1 : 1, item.flipV ? -1 : 1);
          ctx.drawImage(im, -c.width / 2, -c.height / 2);
          if (hasBr) {
            const factor = Math.max(0.15, Math.min(2.5, (item.brightness ?? 100) / 100));
            const frame = ctx.getImageData(0, 0, c.width, c.height);
            const px = frame.data;
            for (let i = 0; i < px.length; i += 4) {
              if (px[i + 3] === 0) continue;
              px[i] = Math.min(255, Math.round(px[i] * factor));
              px[i + 1] = Math.min(255, Math.round(px[i + 1] * factor));
              px[i + 2] = Math.min(255, Math.round(px[i + 2] * factor));
            }
            ctx.putImageData(frame, 0, 0);
          }
          resolve(c.toDataURL('image/png'));
        };
        im.onerror = () => resolve(item.dataUrl);
        im.src = item.dataUrl;
      });
      out.push({ ...item, dataUrl: processedUrl });
    }
    return out;
  }

  function renderImagesAndMasksLayer() {
    const doc = getActiveDoc();
    const layer = document.getElementById('imageOverlaysContainer');
    if (!layer) return;
    layer.innerHTML = '';
    if (!doc) return;

    const scale = doc.scale || 1;

    // 1. Render whiteout image masks
    doc.edits.imageMasks
      .filter((m) => m.pageNum === doc.pageNumber)
      .forEach((mask) => {
        const div = document.createElement('div');
        div.className = 'absolute pointer-events-none';
        div.style.left = `${mask.pdfX * scale}px`;
        div.style.top = `${mask.pdfTop * scale}px`;
        div.style.width = `${mask.pdfWidth * scale}px`;
        div.style.height = `${mask.pdfHeight * scale}px`;
        div.style.backgroundColor = mask.bgColorHex || '#ffffff';
        div.style.zIndex = '20';
        layer.appendChild(div);
      });

    // 2. Render placed image objects
    doc.edits.images
      .filter((im) => im.pageNum === doc.pageNumber)
      .forEach((imgData) => {
        const isSelected = AppState.selectedObject && AppState.selectedObject.type === 'image' && AppState.selectedObject.id === imgData.id;

        const wrapper = document.createElement('div');
        wrapper.className = 'absolute pointer-events-auto cursor-move select-none';
        wrapper.dataset.imgBox = imgData.id;
        wrapper.style.left = `${imgData.pdfX * scale}px`;
        wrapper.style.top = `${imgData.pdfTop * scale}px`;
        wrapper.style.width = `${imgData.pdfWidth * scale}px`;
        wrapper.style.height = `${imgData.pdfHeight * scale}px`;
        wrapper.style.zIndex = String(
          imgData.layoutMode === 'Behind Text'
            ? 5
            : imgData.layoutMode === 'In Line with Text'
              ? 21
              : Math.max(42, imgData.zIndex),
        );
        wrapper.style.mixBlendMode = imgData.layoutMode === 'Behind Text' ? 'multiply' : 'normal';
        wrapper.style.opacity = String(imgData.opacity ?? 1);
        const fh = imgData.flipH ? -1 : 1;
        const fv = imgData.flipV ? -1 : 1;
        wrapper.style.transform = `rotate(${imgData.angleDeg || 0}deg) scale(${fh}, ${fv})`;

        if (imgData.layoutMode === 'Square') wrapper.style.boxShadow = '0 0 0 12px rgba(59,130,246,0.18)';
        else if (imgData.layoutMode === 'Tight') wrapper.style.boxShadow = '0 0 0 4px rgba(59,130,246,0.28)';
        else if (imgData.layoutMode === 'In Line with Text') wrapper.style.boxShadow = '0 0 0 2px rgba(79,70,229,0.38)';
        else if (imgData.layoutMode === 'In Front of Text') wrapper.style.boxShadow = '0 8px 24px rgba(0,0,0,0.18)';

        if (isSelected) {
          wrapper.style.outline = '2px solid #10b981';
          wrapper.style.outlineOffset = '2px';
        }

        const imgEl = document.createElement('img');
        imgEl.src = imgData.dataUrl;
        imgEl.className = 'w-full h-full block pointer-events-none';
        imgEl.style.objectFit = 'fill';
        imgEl.style.filter = `brightness(${imgData.brightness ?? 100}%)`;
        wrapper.appendChild(imgEl);

        // MS Word Style Layout Options trigger & menu (when selected)
        if (isSelected) {
          const layoutBtn = document.createElement('button');
          layoutBtn.className = 'absolute -top-7 right-0 z-50 flex items-center gap-1 px-2 py-0.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded shadow text-[10px] font-bold cursor-pointer';
          layoutBtn.innerHTML = '<i class="fa-solid fa-align-left text-blue-600"></i><span>Layout Options</span>';
          // Unflip child button if image is flipped
          layoutBtn.style.transform = `scale(${fh}, ${fv})`;

          const layoutMenu = document.createElement('div');
          layoutMenu.className = 'hidden absolute top-0 right-0 translate-x-full ml-2 z-50 w-52 bg-white border border-slate-300 rounded-xl shadow-2xl p-2 text-xs text-slate-700 flex flex-col gap-1';
          layoutMenu.style.transform = `scale(${fh}, ${fv})`;
          const modes = ['In Line with Text', 'Square', 'Tight', 'Through', 'Top and Bottom', 'Behind Text', 'In Front of Text'];
          layoutMenu.innerHTML = `
            <div class="font-bold text-[10px] uppercase text-slate-400 border-b pb-1 mb-0.5">With Text Wrapping</div>
            ${modes.map((m) => `
              <button data-mode="${m}" class="text-left px-2 py-1 rounded font-medium flex items-center justify-between hover:bg-blue-50 ${imgData.layoutMode === m ? 'bg-blue-50 text-blue-700 font-bold' : ''}">
                <span>${m}</span>
                ${imgData.layoutMode === m ? '<i class="fa-solid fa-check text-[10px]"></i>' : ''}
              </button>
            `).join('')}
            <div class="border-t my-1"></div>
            <label class="flex items-center gap-1.5 px-2 py-0.5 text-[11px] cursor-pointer"><input type="checkbox" ${imgData.moveWithText ? 'checked' : ''} class="accent-blue-600" id="cbMoveWithText"> Move with Text</label>
            <label class="flex items-center gap-1.5 px-2 py-0.5 text-[11px] cursor-pointer"><input type="checkbox" ${imgData.fixPosition ? 'checked' : ''} class="accent-blue-600" id="cbFixPos"> Fix Position on Page</label>
          `;

          layoutBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            layoutMenu.classList.toggle('hidden');
          });
          layoutMenu.addEventListener('click', (e) => e.stopPropagation());
          layoutMenu.addEventListener('mousedown', (e) => e.stopPropagation());

          layoutMenu.querySelectorAll('button[data-mode]').forEach((b) => {
            b.onclick = () => {
              const mode = b.getAttribute('data-mode');
              const prevMode = imgData.layoutMode, prevZ = imgData.zIndex, prevOp = imgData.opacity, prevTop = imgData.pdfTop;
              imgData.layoutMode = mode;
              if (mode === 'Behind Text') { imgData.zIndex = 5; if ((imgData.opacity ?? 1) === 1) imgData.opacity = 0.65; }
              else if (mode === 'In Front of Text') { imgData.zIndex = 42; imgData.opacity = 1; }
              else if (mode === 'In Line with Text') {
                imgData.zIndex = 21;
                imgData.opacity = 1;
                const spans = Array.from(document.querySelectorAll('#existingTextLayer .existing-text-item'));
                if (spans.length > 0 && doc.scale) {
                  let bestTop = imgData.pdfTop;
                  let bestDist = Infinity;
                  spans.forEach((sp) => {
                    const topPdf = (parseFloat(sp.style.top) || 0) / doc.scale;
                    const d = Math.abs(topPdf - imgData.pdfTop);
                    if (d < bestDist) { bestDist = d; bestTop = topPdf; }
                  });
                  imgData.pdfTop = bestTop;
                }
              } else { imgData.zIndex = 30; imgData.opacity = 1; }
              pushHistoryAction({
                label: `Layout: ${mode}`,
                undo: () => { imgData.layoutMode = prevMode; imgData.zIndex = prevZ; imgData.opacity = prevOp; imgData.pdfTop = prevTop; },
                redo: () => {
                  imgData.layoutMode = mode;
                  imgData.zIndex = mode === 'Behind Text' ? 5 : mode === 'In Front of Text' ? 42 : mode === 'In Line with Text' ? 21 : 30;
                  imgData.opacity = mode === 'Behind Text' ? 0.65 : 1;
                },
              });
              renderImagesAndMasksLayer();
              window.showStatus(`Applied Word Layout Option: ${mode}`);
            };
          });

          layoutMenu.querySelector('#cbMoveWithText').onchange = (e) => {
            imgData.moveWithText = e.target.checked;
            imgData.fixPosition = !e.target.checked;
          };
          layoutMenu.querySelector('#cbFixPos').onchange = (e) => {
            imgData.fixPosition = e.target.checked;
            imgData.moveWithText = !e.target.checked;
          };

          wrapper.appendChild(layoutBtn);
          wrapper.appendChild(layoutMenu);

          // 8-point resize handles
          const handleDefs = [
            { dir: 'nw', cls: '-top-1.5 -left-1.5 cursor-nw-resize' },
            { dir: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-n-resize' },
            { dir: 'ne', cls: '-top-1.5 -right-1.5 cursor-ne-resize' },
            { dir: 'e', cls: 'top-1/2 -translate-y-1/2 -right-1.5 cursor-e-resize' },
            { dir: 'se', cls: '-bottom-1.5 -right-1.5 cursor-se-resize' },
            { dir: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-s-resize' },
            { dir: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-sw-resize' },
            { dir: 'w', cls: 'top-1/2 -translate-y-1/2 -left-1.5 cursor-w-resize' },
          ];
          handleDefs.forEach((h) => {
            const hd = document.createElement('div');
            hd.className = `absolute w-3 h-3 bg-emerald-600 border-2 border-white rounded-full z-50 ${h.cls}`;
            hd.dataset.resizeDir = h.dir;
            hd.addEventListener('mousedown', (e) => startTransform('resize', h.dir, e));
            wrapper.appendChild(hd);
          });

          const rotHandle = document.createElement('div');
          rotHandle.className = 'absolute -top-7 left-1/2 -translate-x-1/2 w-5 h-5 bg-emerald-600 text-white rounded-full flex items-center justify-center cursor-grab text-[9px] shadow z-50';
          rotHandle.innerHTML = '<i class="fa-solid fa-rotate-right"></i>';
          rotHandle.addEventListener('mousedown', (e) => startTransform('rotate', null, e));
          wrapper.appendChild(rotHandle);

          showImageToolbar(imgData, wrapper);
        }

        let actionMode = null;
        let resizeDir = null;
        let sx = 0, sy = 0, ox = 0, oy = 0, ow = 0, oh = 0, oa = 0;

        function startTransform(type, dir, e) {
          e.stopPropagation();
          e.preventDefault();
          if (imgData.fixPosition && type === 'drag') {
            window.showStatus('Image is set to "Fix Position on Page".');
            return;
          }
          actionMode = type;
          resizeDir = dir;
          sx = e.clientX;
          sy = e.clientY;
          ox = imgData.pdfX;
          oy = imgData.pdfTop;
          ow = imgData.pdfWidth;
          oh = imgData.pdfHeight;
          oa = imgData.angleDeg || 0;
        }

        wrapper.addEventListener('click', (e) => {
          e.stopPropagation();
          if (AppState.selectedObject?.id !== imgData.id) {
            window.clearAllObjectSelections(false);
            AppState.selectedObject = { type: 'image', id: imgData.id };
            renderImagesAndMasksLayer();
          }
        });

        wrapper.addEventListener('mousedown', (e) => {
          if (e.target.dataset.resizeDir || e.target.closest('button') || e.target.closest('input')) return;
          startTransform('drag', null, e);
        });

        function onMove(e) {
          if (!actionMode) return;
          const dxPdf = (e.clientX - sx) / scale;
          const dyPdf = (e.clientY - sy) / scale;
          if (actionMode === 'drag') {
            imgData.pdfX = ox + dxPdf;
            imgData.pdfTop = oy + dyPdf;
            wrapper.style.left = `${imgData.pdfX * scale}px`;
            wrapper.style.top = `${imgData.pdfTop * scale}px`;
            const bar = document.getElementById('imageToolbar');
            if (bar && bar.style.display !== 'none') {
              bar.style.left = wrapper.style.left;
              bar.style.top = `${Math.max(4, imgData.pdfTop * scale - 46)}px`;
            }
          } else if (actionMode === 'resize') {
            let nw = ow, nh = oh, nx = ox, ny = oy;
            if (resizeDir.includes('e')) nw = Math.max(24, ow + dxPdf);
            if (resizeDir.includes('w')) {
              nw = Math.max(24, ow - dxPdf);
              if (nw > 24) nx = ox + dxPdf;
            }
            if (resizeDir.includes('s')) nh = Math.max(20, oh + dyPdf);
            if (resizeDir.includes('n')) {
              nh = Math.max(20, oh - dyPdf);
              if (nh > 20) ny = oy + dyPdf;
            }
            if (imgData.lockAspect) {
              const ratio = ow / Math.max(1, oh);
              if (resizeDir === 'n' || resizeDir === 's') nw = Math.max(24, nh * ratio);
              else nh = Math.max(20, nw / ratio);
            }
            imgData.pdfWidth = nw;
            imgData.pdfHeight = nh;
            imgData.pdfX = nx;
            imgData.pdfTop = ny;
            wrapper.style.width = `${nw * scale}px`;
            wrapper.style.height = `${nh * scale}px`;
            wrapper.style.left = `${nx * scale}px`;
            wrapper.style.top = `${ny * scale}px`;
          } else if (actionMode === 'rotate') {
            imgData.angleDeg = Math.round((oa + (e.clientX - sx)) % 360);
            wrapper.style.transform = `rotate(${imgData.angleDeg}deg) scale(${fh}, ${fv})`;
          }
        }

        function onUp() {
          if (!actionMode) return;
          const finished = actionMode;
          actionMode = null;
          if (finished === 'drag' && (imgData.pdfX !== ox || imgData.pdfTop !== oy)) {
            const nx = imgData.pdfX, ny = imgData.pdfTop;
            pushHistoryAction({
              label: 'Move Image',
              undo: () => { imgData.pdfX = ox; imgData.pdfTop = oy; },
              redo: () => { imgData.pdfX = nx; imgData.pdfTop = ny; },
            });
          } else if (finished === 'resize' && (imgData.pdfWidth !== ow || imgData.pdfHeight !== oh)) {
            const nw = imgData.pdfWidth, nh = imgData.pdfHeight, nx = imgData.pdfX, ny = imgData.pdfTop;
            pushHistoryAction({
              label: 'Resize Image',
              undo: () => { imgData.pdfWidth = ow; imgData.pdfHeight = oh; imgData.pdfX = ox; imgData.pdfTop = oy; },
              redo: () => { imgData.pdfWidth = nw; imgData.pdfHeight = nh; imgData.pdfX = nx; imgData.pdfTop = ny; },
            });
          } else if (finished === 'rotate' && imgData.angleDeg !== oa) {
            const na = imgData.angleDeg;
            pushHistoryAction({
              label: 'Rotate Image',
              undo: () => { imgData.angleDeg = oa; },
              redo: () => { imgData.angleDeg = na; },
            });
          }
        }

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        layer.appendChild(wrapper);
      });
  }

  function openDesktopImageCropModal(imgData) {
    let modal = document.getElementById('desktopImgCropModal');
    if (modal) modal.remove();
    const rawUrl = imgData.rawDataUrl || imgData.dataUrl;
    const draft = { ...(imgData.crop || { top: 0, right: 0, bottom: 0, left: 0 }) };
    modal = document.createElement('div');
    modal.id = 'desktopImgCropModal';
    modal.className = 'fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4';
    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
        <div class="px-4 py-3 border-b bg-slate-50 flex items-center justify-between">
          <span class="text-sm font-bold text-slate-800"><i class="fa-solid fa-crop text-emerald-600 mr-1.5"></i>Crop Image Margins</span>
          <button id="dCropClose" class="text-slate-400 hover:text-slate-700 cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="p-4 space-y-3">
          <div class="relative bg-slate-100 rounded-xl border h-52 overflow-hidden flex items-center justify-center">
            <div class="relative inline-block max-h-48">
              <img src="${rawUrl}" class="max-h-48 max-w-full block select-none" />
              <div id="dCropBox" style="top:${draft.top * 100}%;left:${draft.left * 100}%;right:${draft.right * 100}%;bottom:${draft.bottom * 100}%;box-shadow:0 0 0 9999px rgba(15,23,42,0.56);" class="absolute border-2 border-dashed border-emerald-400 pointer-events-none"></div>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs font-semibold text-slate-700">
            <label>Top (<span id="dCropTLbl">${Math.round(draft.top * 100)}%</span>)<input id="dCropT" type="range" min="0" max="45" value="${Math.round(draft.top * 100)}" class="w-full" /></label>
            <label>Bottom (<span id="dCropBLbl">${Math.round(draft.bottom * 100)}%</span>)<input id="dCropB" type="range" min="0" max="45" value="${Math.round(draft.bottom * 100)}" class="w-full" /></label>
            <label>Left (<span id="dCropLLbl">${Math.round(draft.left * 100)}%</span>)<input id="dCropL" type="range" min="0" max="45" value="${Math.round(draft.left * 100)}" class="w-full" /></label>
            <label>Right (<span id="dCropRLbl">${Math.round(draft.right * 100)}%</span>)<input id="dCropR" type="range" min="0" max="45" value="${Math.round(draft.right * 100)}" class="w-full" /></label>
          </div>
        </div>
        <div class="px-4 py-2.5 border-t bg-slate-50 flex justify-between">
          <button id="dCropReset" class="px-3 py-1 bg-slate-200 rounded text-xs font-bold cursor-pointer">Reset</button>
          <div class="flex gap-2">
            <button id="dCropCancel" class="px-3 py-1 bg-white border rounded text-xs font-bold cursor-pointer">Cancel</button>
            <button id="dCropApply" class="px-3.5 py-1 bg-emerald-600 text-white rounded text-xs font-bold cursor-pointer">Apply Crop</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    const syncOverlay = () => {
      const box = modal.querySelector('#dCropBox');
      box.style.top = `${draft.top * 100}%`;
      box.style.bottom = `${draft.bottom * 100}%`;
      box.style.left = `${draft.left * 100}%`;
      box.style.right = `${draft.right * 100}%`;
      modal.querySelector('#dCropTLbl').textContent = `${Math.round(draft.top * 100)}%`;
      modal.querySelector('#dCropBLbl').textContent = `${Math.round(draft.bottom * 100)}%`;
      modal.querySelector('#dCropLLbl').textContent = `${Math.round(draft.left * 100)}%`;
      modal.querySelector('#dCropRLbl').textContent = `${Math.round(draft.right * 100)}%`;
    };
    modal.querySelector('#dCropT').oninput = (e) => { draft.top = Number(e.target.value) / 100; syncOverlay(); };
    modal.querySelector('#dCropB').oninput = (e) => { draft.bottom = Number(e.target.value) / 100; syncOverlay(); };
    modal.querySelector('#dCropL').oninput = (e) => { draft.left = Number(e.target.value) / 100; syncOverlay(); };
    modal.querySelector('#dCropR').oninput = (e) => { draft.right = Number(e.target.value) / 100; syncOverlay(); };
    modal.querySelector('#dCropReset').onclick = () => {
      draft.top = 0; draft.bottom = 0; draft.left = 0; draft.right = 0;
      modal.querySelector('#dCropT').value = 0;
      modal.querySelector('#dCropB').value = 0;
      modal.querySelector('#dCropL').value = 0;
      modal.querySelector('#dCropR').value = 0;
      syncOverlay();
    };
    modal.querySelector('#dCropClose').onclick = () => modal.remove();
    modal.querySelector('#dCropCancel').onclick = () => modal.remove();
    modal.querySelector('#dCropApply').onclick = async () => {
      const prevData = imgData.dataUrl;
      const prevCrop = { ...(imgData.crop || { top: 0, right: 0, bottom: 0, left: 0 }) };
      const prevH = imgData.pdfHeight;
      const baked = await renderCroppedDataUrl(rawUrl, draft);
      imgData.rawDataUrl = rawUrl;
      imgData.crop = { ...draft };
      imgData.dataUrl = baked.dataUrl;
      imgData.pdfHeight = Math.max(20, (imgData.pdfWidth * baked.height) / Math.max(1, baked.width));
      const nextH = imgData.pdfHeight;
      pushHistoryAction({
        label: 'Crop Image',
        undo: () => { imgData.dataUrl = prevData; imgData.crop = prevCrop; imgData.pdfHeight = prevH; },
        redo: () => { imgData.dataUrl = baked.dataUrl; imgData.crop = { ...draft }; imgData.pdfHeight = nextH; },
      });
      modal.remove();
      renderImagesAndMasksLayer();
      window.showStatus('Cropped image cleanly.');
    };
  }

  function showImageToolbar(imgData, wrapper) {
    const doc = getActiveDoc();
    if (!doc) return;
    let bar = document.getElementById('imageToolbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'imageToolbar';
      bar.className = 'absolute z-50 flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 bg-slate-900 text-white rounded-lg shadow-2xl text-[11px] font-bold pointer-events-auto max-w-2xl';
      document.getElementById('textAnnotationsContainer').appendChild(bar);
      bar.addEventListener('mousedown', (e) => e.stopPropagation());
      bar.addEventListener('click', (e) => e.stopPropagation());
    }

    const opPct = Math.round((imgData.opacity ?? 1) * 100);
    const brPct = Math.round(imgData.brightness ?? 100);

    bar.innerHTML = `
      <button id="imgReplaceBtn" class="hover:bg-emerald-600 px-1.5 py-0.5 rounded flex items-center gap-1 cursor-pointer"><i class="fa-solid fa-folder-open"></i> Replace</button>
      <button id="imgCropBtn" class="hover:bg-emerald-600 px-1.5 py-0.5 rounded flex items-center gap-1 cursor-pointer"><i class="fa-solid fa-crop"></i> Crop</button>
      <button id="imgDupBtn" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer" title="Duplicate"><i class="fa-solid fa-clone"></i></button>
      <button id="imgFlipHBtn" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer" title="Flip Horizontal"><i class="fa-solid fa-arrows-left-right"></i></button>
      <button id="imgFlipVBtn" class="hover:bg-slate-700 px-1.5 py-0.5 rounded cursor-pointer" title="Flip Vertical"><i class="fa-solid fa-arrows-up-down"></i></button>
      <label class="flex items-center gap-1 text-[10px] cursor-pointer bg-slate-800 px-1.5 py-0.5 rounded"><input type="checkbox" id="imgLockAspectCb" class="accent-emerald-500" ${imgData.lockAspect ? 'checked' : ''}> Lock</label>
      <span class="w-px h-4 bg-slate-700 mx-0.5"></span>
      <button id="imgModeFront" class="${imgData.layoutMode === 'In Front of Text' ? 'bg-blue-600' : 'hover:bg-slate-700'} px-1.5 py-0.5 rounded cursor-pointer">In Front</button>
      <button id="imgModeBehind" class="${imgData.layoutMode === 'Behind Text' ? 'bg-blue-600' : 'hover:bg-slate-700'} px-1.5 py-0.5 rounded cursor-pointer">Behind Text</button>
      <button id="imgModeInline" class="${imgData.layoutMode === 'In Line with Text' ? 'bg-blue-600' : 'hover:bg-slate-700'} px-1.5 py-0.5 rounded cursor-pointer">In Line</button>
      <span class="w-px h-4 bg-slate-700 mx-0.5"></span>
      <label class="flex items-center gap-1 text-[10px]">Op <input type="range" id="imgOpacitySlider" min="10" max="100" step="5" value="${opPct}" class="w-12 accent-emerald-400" /><span id="imgOpVal">${opPct}%</span></label>
      <label class="flex items-center gap-1 text-[10px]">Br <input type="range" id="imgBrightSlider" min="30" max="200" step="5" value="${brPct}" class="w-12 accent-amber-400" /><span id="imgBrVal">${brPct}%</span></label>
      <label class="flex items-center gap-1 text-[10px]">Size <input type="range" id="imgSizeSlider" min="30" max="540" step="5" value="${Math.round(imgData.pdfWidth)}" class="w-12 accent-sky-400" /></label>
      <span class="w-px h-4 bg-slate-700 mx-0.5"></span>
      <button id="alLeft" class="hover:bg-slate-700 px-1 py-0.5 rounded cursor-pointer" title="Align Left"><i class="fa-solid fa-align-left"></i></button>
      <button id="alCenterH" class="hover:bg-slate-700 px-1 py-0.5 rounded cursor-pointer" title="Center Horizontal"><i class="fa-solid fa-align-center"></i></button>
      <button id="alRight" class="hover:bg-slate-700 px-1 py-0.5 rounded cursor-pointer" title="Align Right"><i class="fa-solid fa-align-right"></i></button>
      <button id="imgDelBtn" class="hover:bg-red-600 px-1.5 py-0.5 rounded text-red-300 hover:text-white cursor-pointer" title="Delete"><i class="fa-solid fa-trash"></i></button>
    `;

    bar.style.display = 'flex';
    bar.style.left = wrapper.style.left;
    bar.style.top = `${Math.max(4, parseFloat(wrapper.style.top) - 52)}px`;

    const baseVp = doc.pageViewports[doc.pageNumber];
    const pagePdfW = baseVp ? baseVp.width : 612;

    const mutate = (label, fn) => {
      const prev = { ...imgData };
      fn();
      const next = { ...imgData };
      pushHistoryAction({
        label,
        undo: () => Object.assign(imgData, prev),
        redo: () => Object.assign(imgData, next),
      });
      renderImagesAndMasksLayer();
    };

    bar.querySelector('#imgReplaceBtn').onclick = () => triggerImageSelection({ mode: 'replace', replaceId: imgData.id });
    bar.querySelector('#imgCropBtn').onclick = () => openDesktopImageCropModal(imgData);
    bar.querySelector('#imgDupBtn').onclick = () => {
      const dup = createImageModel(doc.pageNumber, imgData.pdfX + 18, imgData.pdfTop + 18, imgData.pdfWidth, imgData.pdfHeight, imgData.dataUrl);
      dup.rawDataUrl = imgData.rawDataUrl || imgData.dataUrl;
      dup.crop = { ...(imgData.crop || { top: 0, right: 0, bottom: 0, left: 0 }) };
      dup.opacity = imgData.opacity;
      dup.brightness = imgData.brightness;
      doc.edits.images.push(dup);
      AppState.selectedObject = { type: 'image', id: dup.id };
      pushHistoryAction({
        label: 'Duplicate Image',
        undo: () => { doc.edits.images = doc.edits.images.filter((i) => i.id !== dup.id); },
        redo: () => { doc.edits.images.push(dup); },
      });
      renderImagesAndMasksLayer();
    };
    bar.querySelector('#imgFlipHBtn').onclick = () => mutate('Flip Image Horizontal', () => { imgData.flipH = !imgData.flipH; });
    bar.querySelector('#imgFlipVBtn').onclick = () => mutate('Flip Image Vertical', () => { imgData.flipV = !imgData.flipV; });
    bar.querySelector('#imgLockAspectCb').onchange = (e) => { imgData.lockAspect = e.target.checked; };
    bar.querySelector('#imgModeFront').onclick = () => mutate('Layer: In Front of Text', () => { imgData.layoutMode = 'In Front of Text'; imgData.zIndex = 42; imgData.opacity = 1; });
    bar.querySelector('#imgModeBehind').onclick = () => mutate('Layer: Behind Text', () => { imgData.layoutMode = 'Behind Text'; imgData.zIndex = 5; if ((imgData.opacity ?? 1) === 1) imgData.opacity = 0.65; });
    bar.querySelector('#imgModeInline').onclick = () => mutate('Layer: In Line with Text', () => { imgData.layoutMode = 'In Line with Text'; imgData.zIndex = 21; imgData.opacity = 1; });
    bar.querySelector('#imgOpacitySlider').oninput = (e) => {
      const val = Number(e.target.value) / 100;
      imgData.opacity = val;
      wrapper.style.opacity = String(val);
      bar.querySelector('#imgOpVal').textContent = `${e.target.value}%`;
    };
    bar.querySelector('#imgBrightSlider').oninput = (e) => {
      const val = Number(e.target.value);
      imgData.brightness = val;
      const imEl = wrapper.querySelector('img');
      if (imEl) imEl.style.filter = `brightness(${val}%)`;
      bar.querySelector('#imgBrVal').textContent = `${val}%`;
    };
    bar.querySelector('#imgSizeSlider').oninput = (e) => {
      const nw = Number(e.target.value);
      const aspect = imgData.pdfWidth / Math.max(1, imgData.pdfHeight);
      imgData.pdfWidth = nw;
      if (imgData.lockAspect) imgData.pdfHeight = Math.max(16, nw / aspect);
      const scale = doc.scale || 1;
      wrapper.style.width = `${imgData.pdfWidth * scale}px`;
      wrapper.style.height = `${imgData.pdfHeight * scale}px`;
    };
    bar.querySelector('#alLeft').onclick = () => mutate('Align Left', () => { imgData.pdfX = 0; });
    bar.querySelector('#alCenterH').onclick = () => mutate('Center Horizontal', () => { imgData.pdfX = Math.max(0, (pagePdfW - imgData.pdfWidth) / 2); });
    bar.querySelector('#alRight').onclick = () => mutate('Align Right', () => { imgData.pdfX = Math.max(0, pagePdfW - imgData.pdfWidth); });
    bar.querySelector('#imgDelBtn').onclick = () => {
      const removed = { ...imgData };
      doc.edits.images = doc.edits.images.filter((i) => i.id !== imgData.id);
      AppState.selectedObject = null;
      bar.style.display = 'none';
      pushHistoryAction({
        label: 'Delete Image',
        undo: () => doc.edits.images.push(removed),
        redo: () => { doc.edits.images = doc.edits.images.filter((i) => i.id !== removed.id); },
      });
      renderImagesAndMasksLayer();
    };
  }

  function showEditImageMarqueePrompt(pdfX, pdfTop, pdfWidth, pdfHeight) {
    const doc = getActiveDoc();
    if (!doc) return;
    const scale = doc.scale || 1;
    const existingPrompt = document.getElementById('editImageMarqueePrompt');
    if (existingPrompt) existingPrompt.remove();

    const prompt = document.createElement('div');
    prompt.id = 'editImageMarqueePrompt';
    prompt.className = 'absolute z-50 border-2 border-dashed border-emerald-600 bg-emerald-500/15 pointer-events-auto';
    prompt.style.left = `${pdfX * scale}px`;
    prompt.style.top = `${pdfTop * scale}px`;
    prompt.style.width = `${pdfWidth * scale}px`;
    prompt.style.height = `${pdfHeight * scale}px`;
    prompt.innerHTML = `
      <div class="absolute -top-9 left-0 flex items-center gap-1.5 bg-slate-900 text-white px-2.5 py-1 rounded shadow-xl text-[11px] font-bold whitespace-nowrap">
        <button id="btnMaskAndReplace" class="bg-emerald-600 hover:bg-emerald-700 px-2 py-0.5 rounded cursor-pointer">Replace with New Image</button>
        <button id="btnMaskOnly" class="bg-slate-700 hover:bg-slate-600 px-2 py-0.5 rounded cursor-pointer">Mask / Remove</button>
        <button id="btnCancelMarquee" class="text-slate-300 hover:text-white px-1 cursor-pointer">✕</button>
      </div>
    `;
    prompt.addEventListener('click', (e) => e.stopPropagation());
    prompt.addEventListener('mousedown', (e) => e.stopPropagation());
    document.getElementById('textAnnotationsContainer').appendChild(prompt);

    prompt.querySelector('#btnMaskAndReplace').onclick = () => {
      prompt.remove();
      triggerImageSelection({
        mode: 'mask-replace',
        maskBounds: { pdfX, pdfTop, pdfWidth, pdfHeight },
      });
    };
    prompt.querySelector('#btnMaskOnly').onclick = () => {
      prompt.remove();
      const maskEntry = {
        id: genId('imask'),
        pageNum: doc.pageNumber,
        pdfX,
        pdfTop,
        pdfWidth,
        pdfHeight,
        bgColorHex: '#ffffff',
      };
      doc.edits.imageMasks.push(maskEntry);
      pushHistoryAction({
        label: 'Mask PDF Image',
        undo: () => { doc.edits.imageMasks = doc.edits.imageMasks.filter((m) => m.id !== maskEntry.id); },
        redo: () => { doc.edits.imageMasks.push(maskEntry); },
      });
      setActiveTool('select');
      window.renderActiveOverlays();
      window.showStatus('Masked selected image region.');
    };
    prompt.querySelector('#btnCancelMarquee').onclick = () => prompt.remove();
  }

  window.PDFForWorkImageTools = {
    triggerImageSelection,
    handlePickedImageDataUrl,
    renderImagesAndMasksLayer,
    showEditImageMarqueePrompt,
    prepareImagesForPdfExport,
    openDesktopImageCropModal,
  };
})();
