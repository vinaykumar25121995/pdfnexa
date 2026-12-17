/**
 * PDFforWORK Real PDF Serializer & Document Utilities
 * Converts editor overlays (in-place text edits, floating text, images with Word layout/rotation/masks,
 * highlights, redactions, signatures, watermarks, page numbers, rotations, crops, page deletions)
 * into valid PDF binary output via pdf-lib without mutating source ArrayBuffers.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('pdf-lib'),
      require('./style-matcher')
    );
  } else {
    root.PDFForWorkSerializer = factory(root.PDFLib, root.PDFForWorkStyles);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PDFLib, StyleHelpers) {
  function safeCloneBytes(source) {
    if (source instanceof Uint8Array) return new Uint8Array(source).slice();
    if (source instanceof ArrayBuffer) return new Uint8Array(source.slice(0));
    if (Buffer && Buffer.isBuffer && Buffer.isBuffer(source)) return new Uint8Array(source);
    throw new Error('Unsupported PDF byte buffer type.');
  }

  function dataUrlToUint8Array(dataUrl) {
    const idx = dataUrl.indexOf(',');
    if (idx === -1) throw new Error('Invalid image data URL.');
    const base64 = dataUrl.slice(idx + 1);
    if (typeof atob === 'function') {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }

  const _fontkitRef = (typeof require === 'function' ? (() => { try { return require('@pdf-lib/fontkit'); } catch { return null; } })() : null) || (typeof globalThis !== 'undefined' ? globalThis.fontkit : null);
  const _ttfCache = new Map();

  async function loadSystemFontBytes(cacheKey) {
    if (_ttfCache.has(cacheKey)) return _ttfCache.get(cacheKey);
    let bytes = null;
    try {
      if (typeof globalThis !== 'undefined' && globalThis.pdfForWorkAPI && typeof globalThis.pdfForWorkAPI.readSystemFont === 'function') {
        const res = await globalThis.pdfForWorkAPI.readSystemFont(cacheKey);
        if (res && res.length) bytes = res instanceof Uint8Array ? res : new Uint8Array(res);
      } else if (typeof require === 'function' && typeof process !== 'undefined' && process.versions?.node) {
        const fs = require('fs');
        const path = require('path');
        const map = {
          Arial_R: ['arial.ttf'], Arial_B: ['arialbd.ttf'], Arial_I: ['ariali.ttf'], Arial_BI: ['arialbi.ttf'],
          Calibri_R: ['calibri.ttf'], Calibri_B: ['calibrib.ttf'], Calibri_I: ['calibrii.ttf'], Calibri_BI: ['calibriz.ttf'],
          TimesNewRoman_R: ['times.ttf'], TimesNewRoman_B: ['timesbd.ttf'], TimesNewRoman_I: ['timesi.ttf'], TimesNewRoman_BI: ['timesbi.ttf'],
          Georgia_R: ['georgia.ttf'], Georgia_B: ['georgiab.ttf'], Georgia_I: ['georgiai.ttf'], Georgia_BI: ['georgiaz.ttf'],
          Cambria_R: ['georgia.ttf'], Cambria_B: ['cambriab.ttf'], Cambria_I: ['cambriai.ttf'], Cambria_BI: ['cambriaz.ttf'],
          SegoeUI_R: ['segoeui.ttf'], SegoeUI_B: ['segoeuib.ttf'], SegoeUI_I: ['segoeuii.ttf'], SegoeUI_BI: ['segoeuiz.ttf'],
          Verdana_R: ['verdana.ttf'], Verdana_B: ['verdanab.ttf'], Verdana_I: ['verdanai.ttf'], Verdana_BI: ['verdanaz.ttf'],
          Tahoma_R: ['tahoma.ttf'], Tahoma_B: ['tahomabd.ttf'], Tahoma_I: ['ariali.ttf'], Tahoma_BI: ['arialbi.ttf'],
          TrebuchetMS_R: ['trebuc.ttf'], TrebuchetMS_B: ['trebucbd.ttf'], TrebuchetMS_I: ['trebucit.ttf'], TrebuchetMS_BI: ['trebucbi.ttf'],
          CourierNew_R: ['cour.ttf'], CourierNew_B: ['courbd.ttf'], CourierNew_I: ['couri.ttf'], CourierNew_BI: ['courbi.ttf'],
          Consolas_R: ['consola.ttf'], Consolas_B: ['consolab.ttf'], Consolas_I: ['consolai.ttf'], Consolas_BI: ['consolaz.ttf'],
        };
        for (const f of map[cacheKey] || []) {
          const p = path.join('C:\\Windows\\Fonts', f);
          if (fs.existsSync(p)) {
            bytes = new Uint8Array(fs.readFileSync(p));
            break;
          }
        }
      }
    } catch {
      bytes = null;
    }
    _ttfCache.set(cacheKey, bytes);
    return bytes;
  }

  async function resolveFontSet(pdfDoc) {
    const { StandardFonts } = PDFLib;
    return {
      Helvetica: {
        regular: await pdfDoc.embedFont(StandardFonts.Helvetica),
        bold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
        italic: await pdfDoc.embedFont(StandardFonts.HelveticaOblique),
        boldItalic: await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
      },
      TimesRoman: {
        regular: await pdfDoc.embedFont(StandardFonts.TimesRoman),
        bold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
        italic: await pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
        boldItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
      },
      Courier: {
        regular: await pdfDoc.embedFont(StandardFonts.Courier),
        bold: await pdfDoc.embedFont(StandardFonts.CourierBold),
        italic: await pdfDoc.embedFont(StandardFonts.CourierOblique),
        boldItalic: await pdfDoc.embedFont(StandardFonts.CourierBoldOblique),
      },
      _dynamic: new Map(),
      _fontkitReady: false,
    };
  }

  async function pickResolvedFont(pdfDoc, fontSet, familyHint, isBold, isItalic) {
    const meta = StyleHelpers.mapPdfFontMeta(familyHint || '');
    const key = meta.fontKey || 'Arial';
    const isStandardPS = key === 'Helvetica' || key === 'TimesRoman' || key === 'Courier';
    if (!isStandardPS && _fontkitRef) {
      const suffix = isBold && isItalic ? 'BI' : isBold ? 'B' : isItalic ? 'I' : 'R';
      const cacheKey = `${key}_${suffix}`;
      if (fontSet._dynamic.has(cacheKey)) {
        return { font: fontSet._dynamic.get(cacheKey), isStandard: false };
      }
      const bytes = await loadSystemFontBytes(cacheKey);
      if (bytes && bytes.length > 0) {
        try {
          if (!fontSet._fontkitReady) {
            pdfDoc.registerFontkit(_fontkitRef);
            fontSet._fontkitReady = true;
          }
          const emb = await pdfDoc.embedFont(bytes, { subset: true });
          fontSet._dynamic.set(cacheKey, emb);
          return { font: emb, isStandard: false };
        } catch {
          // Fallback to StandardFonts
        }
      }
    }
    const fam = fontSet[meta.pdfStandardFamily] || fontSet.Helvetica;
    const font = isBold && isItalic ? fam.boldItalic : isBold ? fam.bold : isItalic ? fam.italic : fam.regular;
    return { font, isStandard: true };
  }

  function sanitizeWinAnsi(text) {
    // Standard PDF fonts use WinAnsi; replace unsupported glyphs gracefully so pdf-lib never throws
    return String(text || '').replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '?');
  }

  function drawMultilineText(page, text, opts) {
    const raw = String(text || '');
    const lines = (opts.isStandard !== false ? sanitizeWinAnsi(raw) : raw).split(/\r?\n/);
    const lineHeight = opts.lineHeight || opts.size * 1.2;
    let curY = opts.startY;
    for (const line of lines) {
      if (line.length > 0) {
        page.drawText(line, {
          x: opts.x,
          y: curY,
          size: opts.size,
          font: opts.font,
          color: opts.color,
          opacity: opts.opacity,
          rotate: opts.rotate,
        });
      }
      curY -= lineHeight;
    }
  }

  async function embedImageAuto(pdfDoc, item) {
    if (item.pngBytes) {
      return pdfDoc.embedPng(item.pngBytes);
    }
    const url = item.dataUrl || '';
    if (url.startsWith('data:image/jpeg') || url.startsWith('data:image/jpg')) {
      return pdfDoc.embedJpg(dataUrlToUint8Array(url));
    }
    if (url.startsWith('data:image/png')) {
      return pdfDoc.embedPng(dataUrlToUint8Array(url));
    }
    throw new Error('Image must be PNG or JPEG bytes before embedding in PDF.');
  }

  /**
   * Computes adjusted x, y for pdf-lib when rotating around the rectangle center.
   */
  function rotatedTopLeftToPdfCenterCoords(pdfX, pdfY, w, h, angleDeg) {
    const rad = (-angleDeg * Math.PI) / 180;
    const cx = pdfX + w / 2;
    const cy = pdfY + h / 2;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rx = (-w / 2) * cos - (-h / 2) * sin;
    const ry = (-w / 2) * sin + (-h / 2) * cos;
    return { x: cx + rx, y: cy + ry, radDeg: -angleDeg };
  }

  async function exportEditedPdf(sourceBytes, edits = {}) {
    const { rgb, degrees, BlendMode } = PDFLib;
    const clone = safeCloneBytes(sourceBytes);
    const pdfDoc = await PDFLib.PDFDocument.load(clone, { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    const fontSet = await resolveFontSet(pdfDoc);

    const byPage = (arr) => {
      const map = new Map();
      for (const item of arr || []) {
        const p = parseInt(item.pageNum, 10);
        if (!p || p < 1 || p > pages.length) continue;
        if (!map.has(p)) map.set(p, []);
        map.get(p).push(item);
      }
      return map;
    };

    const editedMap = byPage(edits.editedTexts);
    const floatingMap = byPage(edits.floatingTexts);
    const imagesMap = byPage(edits.images);
    const masksMap = byPage(edits.imageMasks);
    const highlightsMap = byPage(edits.highlights);
    const redactionsMap = byPage(edits.redactions);
    const signaturesMap = byPage(edits.signatures);
    const watermarksMap = byPage(edits.watermarks);
    const pageNumMap = byPage(edits.pageNumbers);

    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      const pageNum = pIdx + 1;
      const page = pages[pIdx];
      const { width: pageW, height: pageH } = page.getSize();

      // 1. Behind-text images
      const pageImages = (imagesMap.get(pageNum) || []).slice().sort((a, b) => (a.zIndex || 30) - (b.zIndex || 30));
      for (const imgItem of pageImages.filter((i) => (i.zIndex || 30) < 10 || i.layoutMode === 'Behind Text')) {
        const embedded = await embedImageAuto(pdfDoc, imgItem);
        const w = Math.max(4, imgItem.pdfWidth || 100);
        const h = Math.max(4, imgItem.pdfHeight || 80);
        const x = imgItem.pdfX || 0;
        const y = pageH - (imgItem.pdfTop || 0) - h;
        const pos = rotatedTopLeftToPdfCenterCoords(x, y, w, h, imgItem.angleDeg || 0);
        page.drawImage(embedded, {
          x: pos.x,
          y: pos.y,
          width: w,
          height: h,
          opacity: imgItem.opacity !== undefined ? imgItem.opacity : 1,
          rotate: degrees(pos.radDeg),
          ...(BlendMode && BlendMode.Multiply ? { blendMode: BlendMode.Multiply } : {}),
        });
      }

      // 2. Highlights
      for (const hl of highlightsMap.get(pageNum) || []) {
        const [r, g, b] = StyleHelpers.hexToRgbTuple(hl.colorHex || '#fbbf24', [0.98, 0.75, 0.14]);
        const h = Math.max(4, hl.pdfHeight || 16);
        page.drawRectangle({
          x: hl.pdfX || 0,
          y: pageH - (hl.pdfTop || 0) - h,
          width: Math.max(4, hl.pdfWidth || 40),
          height: h,
          color: rgb(r, g, b),
          opacity: hl.opacity !== undefined ? hl.opacity : 0.4,
        });
      }

      // 3. Image masks (Edit Image mask-to-replace regions)
      for (const mask of masksMap.get(pageNum) || []) {
        const [r, g, b] = StyleHelpers.hexToRgbTuple(mask.bgColorHex || '#ffffff', [1, 1, 1]);
        const h = Math.max(4, mask.pdfHeight || 40);
        page.drawRectangle({
          x: mask.pdfX || 0,
          y: pageH - (mask.pdfTop || 0) - h,
          width: Math.max(4, mask.pdfWidth || 40),
          height: h,
          color: rgb(r, g, b),
        });
      }

      // 4. In-place & dragged Existing Text Edits (mask old spot + render with transparent destination background)
      for (const ed of editedMap.get(pageNum) || []) {
        const boxW = Math.max(8, ed.pdfWidth || 40);
        const boxH = Math.max(8, ed.pdfHeight || 14);
        const pdfX = ed.pdfX || 0;
        const origTop = ed.pdfTop || 0;
        const pdfY = pageH - origTop - boxH;
        const hasMoved =
          (ed.targetPdfX !== undefined && Math.abs(ed.targetPdfX - pdfX) > 0.5) ||
          (ed.targetPdfTop !== undefined && Math.abs(ed.targetPdfTop - origTop) > 0.5);
        const destX = hasMoved && ed.targetPdfX !== undefined ? ed.targetPdfX : pdfX;
        const destTop = hasMoved && ed.targetPdfTop !== undefined ? ed.targetPdfTop : origTop;
        const destPdfY = pageH - destTop - boxH;
        const [mr, mg, mb] = StyleHelpers.hexToRgbTuple(ed.bgColorHex || '#ffffff', [1, 1, 1]);

        // Mask strictly original glyph bounds so moved/transparent text adopts underlying page background
        page.drawRectangle({
          x: Math.max(0, pdfX - 1),
          y: Math.max(0, pdfY - 1.5),
          width: boxW + 2,
          height: boxH + 3,
          color: rgb(mr, mg, mb),
        });

        if (!ed.deleted && ed.newText && String(ed.newText).length > 0) {
          const meta = StyleHelpers.mapPdfFontMeta(ed.fontFamily || '');
          const { font, isStandard } = await pickResolvedFont(
            pdfDoc,
            fontSet,
            ed.fontFamily || '',
            ed.bold ?? meta.isBold,
            ed.italic ?? meta.isItalic,
          );
          let size = Math.max(6, parseFloat(ed.fontSize) || boxH * 0.82);
          const cleanText = isStandard ? sanitizeWinAnsi(ed.newText) : String(ed.newText);
          // Only constrain width while strictly in-place (not when dragged to free location)
          if (!hasMoved && ed.constrainWidth && boxW > 12) {
            const measured = font.widthOfTextAtSize(cleanText, size);
            if (measured > boxW * 1.15) {
              size = Math.max(6, size * ((boxW * 1.1) / measured));
            }
          }
          const [tr, tg, tb] = StyleHelpers.hexToRgbTuple(ed.colorHex || '#1e293b', [0.1, 0.1, 0.1]);
          drawMultilineText(page, cleanText, {
            x: destX,
            startY: destPdfY + boxH * 0.22,
            size,
            font,
            isStandard,
            color: rgb(tr, tg, tb),
            opacity: ed.opacity !== undefined ? ed.opacity : 1,
          });
        }
      }

      // 5. Normal / Foreground Images
      for (const imgItem of pageImages.filter((i) => (i.zIndex || 30) >= 10 && i.layoutMode !== 'Behind Text')) {
        const embedded = await embedImageAuto(pdfDoc, imgItem);
        const w = Math.max(4, imgItem.pdfWidth || 100);
        const h = Math.max(4, imgItem.pdfHeight || 80);
        const x = imgItem.pdfX || 0;
        const y = pageH - (imgItem.pdfTop || 0) - h;
        const pos = rotatedTopLeftToPdfCenterCoords(x, y, w, h, imgItem.angleDeg || 0);
        page.drawImage(embedded, {
          x: pos.x,
          y: pos.y,
          width: w,
          height: h,
          opacity: imgItem.opacity !== undefined ? imgItem.opacity : 1,
          rotate: degrees(pos.radDeg),
        });
      }

      // 6. Smart Floating Added Text
      for (const fl of floatingMap.get(pageNum) || []) {
        if (!fl.text || !String(fl.text).trim()) continue;
        const meta = StyleHelpers.mapPdfFontMeta(fl.fontFamily || '');
        const { font, isStandard } = await pickResolvedFont(
          pdfDoc,
          fontSet,
          fl.fontFamily || '',
          fl.bold ?? meta.isBold,
          fl.italic ?? meta.isItalic,
        );
        const size = Math.max(6, parseFloat(fl.fontSize) || 14);
        const [tr, tg, tb] = StyleHelpers.hexToRgbTuple(fl.colorHex || '#1e293b', [0.1, 0.1, 0.1]);
        const x = fl.pdfX || 0;
        const boxH = Math.max(size * 1.2, fl.pdfHeight || size * 1.3);
        const startY = pageH - (fl.pdfTop || 0) - size;
        drawMultilineText(page, fl.text, {
          x,
          startY,
          size,
          lineHeight: fl.lineHeight || size * 1.25,
          font,
          isStandard,
          color: rgb(tr, tg, tb),
          opacity: fl.opacity !== undefined ? fl.opacity : 1,
          rotate: fl.angleDeg ? degrees(-fl.angleDeg) : undefined,
        });
      }

      // 7. Signatures (drawn/uploaded image or typed signature)
      for (const sig of signaturesMap.get(pageNum) || []) {
        const w = Math.max(20, sig.pdfWidth || 140);
        const h = Math.max(12, sig.pdfHeight || 50);
        const x = sig.pdfX || 0;
        const y = pageH - (sig.pdfTop || 0) - h;
        if (sig.pngBytes || sig.dataUrl) {
          const embedded = await embedImageAuto(pdfDoc, sig);
          page.drawImage(embedded, { x, y, width: w, height: h });
        } else if (sig.text) {
          const font = fontSet.TimesRoman.boldItalic;
          const [sr, sg, sb] = StyleHelpers.hexToRgbTuple(sig.colorHex || '#1e1b4b', [0.1, 0.1, 0.4]);
          page.drawText(sanitizeWinAnsi(sig.text), { x: x + 4, y: y + h * 0.3, size: 16, font, color: rgb(sr, sg, sb) });
        }
      }

      // 8. Watermarks
      for (const wm of watermarksMap.get(pageNum) || []) {
        const font = fontSet.Helvetica.bold;
        const size = wm.fontSize || 38;
        const [wr, wg, wb] = StyleHelpers.hexToRgbTuple(wm.colorHex || '#94a3b8', [0.58, 0.64, 0.72]);
        page.drawText(sanitizeWinAnsi(wm.text || 'CONFIDENTIAL'), {
          x: pageW * 0.18,
          y: pageH * 0.42,
          size,
          font,
          color: rgb(wr, wg, wb),
          opacity: wm.opacity !== undefined ? wm.opacity : 0.35,
          rotate: degrees(wm.angleDeg !== undefined ? wm.angleDeg : 30),
        });
      }

      // 9. Page numbers
      for (const pn of pageNumMap.get(pageNum) || []) {
        const font = fontSet.Helvetica.regular;
        page.drawText(sanitizeWinAnsi(pn.text || `Page ${pageNum}`), {
          x: pn.pdfX !== undefined ? pn.pdfX : pageW / 2 - 20,
          y: pn.pdfY !== undefined ? pn.pdfY : 20,
          size: pn.fontSize || 11,
          font,
          color: rgb(0.28, 0.33, 0.41),
        });
      }

      // 10. Permanent Redactions (drawn on top)
      for (const red of redactionsMap.get(pageNum) || []) {
        const h = Math.max(4, red.pdfHeight || 16);
        page.drawRectangle({
          x: red.pdfX || 0,
          y: pageH - (red.pdfTop || 0) - h,
          width: Math.max(4, red.pdfWidth || 40),
          height: h,
          color: rgb(0, 0, 0),
        });
      }

      // 11. Page Rotation & Crop
      if (edits.rotations && edits.rotations[pageNum]) {
        const currentRot = page.getRotation().angle || 0;
        page.setRotation(degrees((currentRot + edits.rotations[pageNum]) % 360));
      }
      if (edits.crops && edits.crops[pageNum]) {
        const c = edits.crops[pageNum];
        const cropY = Math.max(0, pageH - c.pdfTop - c.pdfHeight);
        page.setCropBox(Math.max(0, c.pdfX), cropY, Math.max(20, c.pdfWidth), Math.max(20, c.pdfHeight));
      }
    }

    // 12. Remove deleted pages in reverse index order
    if (Array.isArray(edits.deletedPages) && edits.deletedPages.length > 0) {
      const sorted = Array.from(new Set(edits.deletedPages))
        .map((n) => parseInt(n, 10) - 1)
        .filter((i) => i >= 0 && i < pdfDoc.getPageCount())
        .sort((a, b) => b - a);
      for (const idx of sorted) {
        if (pdfDoc.getPageCount() > 1) {
          pdfDoc.removePage(idx);
        }
      }
    }

    return pdfDoc.save({ useObjectStreams: true });
  }

  async function mergePdfDocuments(buffers) {
    const merged = await PDFLib.PDFDocument.create();
    for (const buf of buffers) {
      const doc = await PDFLib.PDFDocument.load(safeCloneBytes(buf), { ignoreEncryption: true });
      const copied = await merged.copyPages(doc, doc.getPageIndices());
      copied.forEach((p) => merged.addPage(p));
    }
    return merged.save();
  }

  async function extractPdfPages(sourceBytes, oneBasedPageNumbers) {
    const src = await PDFLib.PDFDocument.load(safeCloneBytes(sourceBytes), { ignoreEncryption: true });
    const out = await PDFLib.PDFDocument.create();
    const total = src.getPageCount();
    const indices = oneBasedPageNumbers
      .map((n) => parseInt(n, 10) - 1)
      .filter((i) => i >= 0 && i < total);
    if (indices.length === 0) throw new Error('No valid page numbers specified.');
    const copied = await out.copyPages(src, indices);
    copied.forEach((p) => out.addPage(p));
    return out.save();
  }

  async function imagesToPdfDocument(imageItems) {
    const doc = await PDFLib.PDFDocument.create();
    for (const item of imageItems) {
      const embedded = await embedImageAuto(doc, item);
      const dims = embedded.scale(1);
      const page = doc.addPage([dims.width, dims.height]);
      page.drawImage(embedded, { x: 0, y: 0, width: dims.width, height: dims.height });
    }
    return doc.save();
  }

  return {
    safeCloneBytes,
    exportEditedPdf,
    mergePdfDocuments,
    extractPdfPages,
    imagesToPdfDocument,
  };
});
