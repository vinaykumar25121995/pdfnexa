/**
 * PDFforWORK Style & Geometry Helpers
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PDFForWorkStyles = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function parseCssColorToHex(colorStr, fallback = '#1e293b') {
    if (!colorStr || colorStr === 'transparent') return fallback;
    const str = String(colorStr).trim();
    if (/^#[0-9a-fA-F]{6}$/.test(str)) return str.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(str)) {
      const r = str[1], g = str[2], b = str[3];
      return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    const rgbMatch = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (rgbMatch) {
      const toHex = (n) => clamp(parseInt(n, 10), 0, 255).toString(16).padStart(2, '0');
      return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
    }
    return fallback;
  }

  function hexToRgbTuple(hex, fallback = [0.1, 0.1, 0.1]) {
    const clean = parseCssColorToHex(hex, '');
    if (!clean) return fallback;
    const r = parseInt(clean.slice(1, 3), 16) / 255;
    const g = parseInt(clean.slice(3, 5), 16) / 255;
    const b = parseInt(clean.slice(5, 7), 16) / 255;
    return [r, g, b];
  }

  function resolveFontKeyFromFamily(fontFamily = '') {
    const raw = String(fontFamily || '').replace(/^[A-Z]{6}\+/, '');
    const lower = raw.toLowerCase();
    const isSansExplicit = /\bsans-serif\b|\bhelvetica\b|\barial\b|\bcalibri\b|\bsegoe\b|\bverdana\b|\btahoma\b|\btrebuc/.test(lower);
    const cleaned = lower.replace(/\bsans-serif\b/g, '');

    if (/calibri|carlito|aptos/.test(cleaned)) return { fontKey: 'Calibri', known: true };
    if (/segoe/.test(cleaned)) return { fontKey: 'SegoeUI', known: true };
    if (/consola/.test(cleaned)) return { fontKey: 'Consolas', known: true };
    if (/cour/.test(cleaned)) {
      return /courier\s*new|cournew|courps/.test(cleaned)
        ? { fontKey: 'CourierNew', known: true }
        : { fontKey: 'Courier', known: true };
    }
    if (/mono|menlo|monaco|inconsolata|firamono|sourcecode/.test(cleaned)) return { fontKey: 'CourierNew', known: false };
    if (/georgia/.test(cleaned)) return { fontKey: 'Georgia', known: true };
    if (/cambria|caladea/.test(cleaned)) return { fontKey: 'Cambria', known: true };
    if (/timesnewroman|times_new_roman|timesps|times-roman|timesroman|tinos|liberationserif|nimbusrom/.test(cleaned)) {
      return /times-roman|timesroman/.test(cleaned) && !/timesnewroman/.test(cleaned)
        ? { fontKey: 'TimesRoman', known: true }
        : { fontKey: 'TimesNewRoman', known: true };
    }
    if (/times/.test(cleaned)) return { fontKey: 'TimesNewRoman', known: true };
    if (
      /garamond|palatino|bookantiqua|baskerville|bodoni|didot|century|minion|merriweather|playfair|\bcmr\d|\bcmbx\d|\bcmti\d|\bcmmi\d/.test(cleaned) ||
      (!isSansExplicit && /\bserif\b/.test(cleaned))
    ) {
      return { fontKey: 'TimesNewRoman', known: false };
    }
    if (/verdana/.test(cleaned)) return { fontKey: 'Verdana', known: true };
    if (/tahoma/.test(cleaned)) return { fontKey: 'Tahoma', known: true };
    if (/trebuc/.test(cleaned)) return { fontKey: 'TrebuchetMS', known: true };
    if (/arial/.test(cleaned)) return { fontKey: 'Arial', known: true };
    if (/helvetica|nimbussan|texgyreheros/.test(cleaned)) return { fontKey: 'Helvetica', known: true };
    return { fontKey: 'Arial', known: false };
  }

  function mapPdfFontMeta(pdfFontName = '', pdfLoadedFontFamily = '') {
    const cleanName = String(pdfFontName || '').replace(/^[A-Z]{6}\+/, '');
    const combined = `${cleanName} ${pdfLoadedFontFamily}`.toLowerCase();
    const isBold =
      /bold|black|heavy|semibold|semi-bold|demi|extrabold|xbold|\bw[6-9]\b|\b[6-9]00\b|,bold|[-_]bd\b/.test(combined);
    const isItalic = /italic|oblique|\bslant\b|kursiv|,italic|[-_]it\b|[-_]bi\b/.test(combined);
    const weightExplicit = isBold || /regular|normal|book|roman|light|thin|\bw[1-5]\b|\b[1-5]00\b|psmt\b/.test(combined);

    const primary = resolveFontKeyFromFamily(cleanName);
    const resolved =
      cleanName &&
      (primary.known || /times|georgia|cambria|calibri|arial|helvetica|segoe|verdana|tahoma|trebuc|consol|cour|serif|mono/.test(cleanName.toLowerCase()))
        ? primary
        : resolveFontKeyFromFamily(combined);

    const familyByKey = {
      Calibri: 'Calibri, "Segoe UI", Arial, sans-serif',
      SegoeUI: '"Segoe UI", Calibri, Arial, sans-serif',
      Arial: 'Arial, Helvetica, sans-serif',
      Helvetica: 'Helvetica, Arial, sans-serif',
      Verdana: 'Verdana, Arial, sans-serif',
      Tahoma: 'Tahoma, Arial, sans-serif',
      TrebuchetMS: '"Trebuchet MS", Arial, sans-serif',
      TimesNewRoman: '"Times New Roman", Times, serif',
      TimesRoman: '"Times New Roman", Times, serif',
      Georgia: 'Georgia, "Times New Roman", serif',
      Cambria: 'Cambria, Georgia, "Times New Roman", serif',
      CourierNew: '"Courier New", Courier, monospace',
      Courier: '"Courier New", Courier, monospace',
      Consolas: 'Consolas, "Courier New", monospace',
    };

    let pdfStandardFamily = 'Helvetica';
    if (resolved.fontKey === 'TimesNewRoman' || resolved.fontKey === 'TimesRoman' || resolved.fontKey === 'Georgia' || resolved.fontKey === 'Cambria') {
      pdfStandardFamily = 'TimesRoman';
    } else if (resolved.fontKey === 'CourierNew' || resolved.fontKey === 'Courier' || resolved.fontKey === 'Consolas') {
      pdfStandardFamily = 'Courier';
    }

    const cssFamily = familyByKey[resolved.fontKey] || 'Arial, Helvetica, sans-serif';
    return {
      cssFamily,
      fontFamily: cssFamily,
      fontKey: resolved.fontKey,
      pdfStandardFamily,
      fontWeight: isBold ? '700' : '400',
      fontStyle: isItalic ? 'italic' : 'normal',
      isBold,
      isItalic,
      bold: isBold,
      italic: isItalic,
      weightExplicit,
      fontKnown: resolved.known,
    };
  }

  /**
   * Finds the nearest text candidate within maxDistance viewport pixels.
   */
  function findNearestTextStyle(boxX, boxY, candidates, maxDistance = 600) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    let best = null;
    let minDist = maxDistance;
    for (const item of candidates) {
      if (!item || !item.str || !String(item.str).trim()) continue;
      const dx = boxX - (item.x || 0);
      const dy = boxY - (item.y || 0);
      const sameLineBonus = Math.abs(dy) < 16 ? 0.65 : 1.0;
      const dist = Math.hypot(dx, dy) * sameLineBonus;
      if (dist < minDist) {
        minDist = dist;
        best = item;
      }
    }
    return best;
  }

  /**
   * Samples local perimeter background and foreground ink colors directly from RGBA pixel buffer.
   * Works reliably for dark-on-light, colored ink (red/blue/green), and white-on-dark banners.
   */
  function sampleRegionAppearanceFromRgba(rgba, imgW, imgH, rx, ry, rw, rh) {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(imgW, Math.ceil(rx + Math.max(2, rw)));
    const y1 = Math.min(imgH, Math.ceil(ry + Math.max(2, rh)));
    if (!rgba || x1 <= x0 || y1 <= y0) {
      return { inkHex: '#1e293b', bgHex: '#ffffff', inferredBold: false };
    }

    const toHex = (r, g, b) =>
      '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

    // Sample a thin 1-2px perimeter ring right around the box to detect true background color
    const bgSamples = [];
    const pushPx = (px, py) => {
      if (px < 0 || py < 0 || px >= imgW || py >= imgH) return;
      const idx = (py * imgW + px) * 4;
      if (rgba[idx + 3] < 20) return;
      bgSamples.push([rgba[idx], rgba[idx + 1], rgba[idx + 2]]);
    };
    const pxLeft = Math.max(0, x0 - 2);
    const pxRight = Math.min(imgW - 1, x1 + 1);
    const pyTop = Math.max(0, y0 - 2);
    const pyBottom = Math.min(imgH - 1, y1 + 1);
    for (let x = pxLeft; x <= pxRight; x += 2) {
      pushPx(x, pyTop);
      pushPx(x, pyBottom);
    }
    for (let y = pyTop; y <= pyBottom; y += 2) {
      pushPx(pxLeft, y);
      pushPx(pxRight, y);
    }

    let bgRgb = [255, 255, 255];
    if (bgSamples.length > 0) {
      const rs = bgSamples.map((p) => p[0]).sort((a, b) => a - b);
      const gs = bgSamples.map((p) => p[1]).sort((a, b) => a - b);
      const bs = bgSamples.map((p) => p[2]).sort((a, b) => a - b);
      const mid = Math.floor(bgSamples.length / 2);
      bgRgb = [rs[mid], gs[mid], bs[mid]];
    }

    // Collect interior ink pixels contrasting with bgRgb
    const inkCandidates = [];
    let totalBoxPixels = 0;
    let maxInkDist = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        totalBoxPixels++;
        const idx = (y * imgW + x) * 4;
        if (rgba[idx + 3] < 25) continue;
        const r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2];
        const dist = Math.hypot(r - bgRgb[0], g - bgRgb[1], b - bgRgb[2]);
        if (dist >= 32) {
          if (dist > maxInkDist) maxInkDist = dist;
          inkCandidates.push({ x, y, r, g, b, dist });
        }
      }
    }

    const boxW = Math.max(1, x1 - x0);
    const boxH = Math.max(1, y1 - y0);
    const coreThresh = Math.max(44, maxInkDist * 0.36);
    const coreGrid = new Uint8Array(boxW * boxH);
    let coreMinY = y1;
    let coreMaxY = y0 - 1;
    let coreArea = 0;
    for (const c of inkCandidates) {
      if (c.dist >= coreThresh) {
        coreGrid[(c.y - y0) * boxW + (c.x - x0)] = 1;
        coreArea += 1;
        if (c.y < coreMinY) coreMinY = c.y;
        if (c.y > coreMaxY) coreMaxY = c.y;
      }
    }
    let corePerim = 0;
    if (coreArea > 0) {
      for (let ly = 0; ly < boxH; ly++) {
        for (let lx = 0; lx < boxW; lx++) {
          if (!coreGrid[ly * boxW + lx]) continue;
          if (
            lx === 0 || !coreGrid[ly * boxW + (lx - 1)] ||
            lx === boxW - 1 || !coreGrid[ly * boxW + (lx + 1)] ||
            ly === 0 || !coreGrid[(ly - 1) * boxW + lx] ||
            ly === boxH - 1 || !coreGrid[(ly + 1) * boxW + lx]
          ) {
            corePerim++;
          }
        }
      }
    }

    let inkRgb = bgRgb[0] + bgRgb[1] + bgRgb[2] < 360 ? [255, 255, 255] : [30, 41, 59];
    if (inkCandidates.length > 0) {
      inkCandidates.sort((a, b) => b.dist - a.dist);
      // Sample deepest core stroke spine (top 10%) so sub-pixel anti-aliasing never dilutes ink color
      const coreCount = Math.min(inkCandidates.length, Math.max(2, Math.ceil(inkCandidates.length * 0.10)));
      const rs = inkCandidates.slice(0, coreCount).map((c) => c.r).sort((a, b) => a - b);
      const gs = inkCandidates.slice(0, coreCount).map((c) => c.g).sort((a, b) => a - b);
      const bs = inkCandidates.slice(0, coreCount).map((c) => c.b).sort((a, b) => a - b);
      const mid = Math.floor(coreCount / 2);
      inkRgb = [rs[mid], gs[mid], bs[mid]];
    }

    const inkRatio = totalBoxPixels > 0 ? inkCandidates.length / totalBoxPixels : 0;
    const hasCore = coreMaxY >= coreMinY;
    return {
      inkHex: toHex(inkRgb[0], inkRgb[1], inkRgb[2]),
      bgHex: toHex(bgRgb[0], bgRgb[1], bgRgb[2]),
      inferredBold: inkRatio > 0.38,
      coreTopPx: hasCore ? coreMinY : y0,
      coreBottomPx: hasCore ? coreMaxY + 1 : y1,
      coreHeightPx: hasCore ? (coreMaxY - coreMinY + 1) : boxH,
      strokeWidthPx: corePerim > 0 ? (2 * coreArea) / corePerim : 0,
    };
  }

  function measureVisualWordMetrics(measureCtx, word, fontFamily, bold, italic, coreHeightPdf, strokeWidthPdf, fallbackSizePdf = 11) {
    let ascentFrac = 0.72;
    let descentFrac = 0;
    let spanFrac = 0.72;
    const hasVisibleGlyph = /[A-Za-z0-9$€£₹%&@#?+]/.test(String(word || ''));
    if (measureCtx && hasVisibleGlyph) {
      measureCtx.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}100px ${fontFamily}`;
      const tm = measureCtx.measureText(word);
      if (tm.actualBoundingBoxAscent > 0) {
        ascentFrac = tm.actualBoundingBoxAscent / 100;
        descentFrac = Math.max(0, (tm.actualBoundingBoxDescent || 0) / 100);
        spanFrac = Math.max(0.25, ascentFrac + descentFrac);
      }
    }
    const visualFontSizePdf =
      hasVisibleGlyph && coreHeightPdf >= 3 && spanFrac >= 0.25
        ? Math.max(6, coreHeightPdf / spanFrac)
        : Math.max(6, fallbackSizePdf);
    const refSize = Math.max(6, fallbackSizePdf || visualFontSizePdf);
    const strokePerEm = strokeWidthPdf > 0 ? strokeWidthPdf / refSize : 0;
    return {
      visualFontSizePdf,
      spanFrac,
      descentFrac,
      strokePerEm,
      strokeBold: strokePerEm >= 0.135,
    };
  }

  /**
   * Splits a PDF.js multi-word text item into clean word-by-word tokens preserving exact PDF baseline offsets.
   */
  function splitPdfTextItemIntoWords(item, measureWidthFn) {
    if (!item || !item.str) return [];
    const rawStr = String(item.str);
    if (!rawStr.trim()) return [];
    const tokens = [];
    const regex = /\S+/g;
    let m;
    while ((m = regex.exec(rawStr)) !== null) {
      tokens.push({ word: m[0], start: m.index, end: m.index + m[0].length });
    }
    if (tokens.length <= 1) {
      return [item];
    }

    const tx = item.transform || [12, 0, 0, 12, 0, 0];
    const baseFontSize = Math.max(7, item.height || Math.hypot(tx[2], tx[3]) || Math.abs(tx[0]) || 12);
    const totalPdfW = Math.max(12, item.width || rawStr.length * baseFontSize * 0.52);

    const measure = typeof measureWidthFn === 'function'
      ? measureWidthFn
      : (s) => Math.max(0.5, s.length);

    const fullMeasured = Math.max(1, measure(rawStr));
    // Direction vector along PDF baseline (handles horizontal & rotated runs cleanly)
    const runAngle = Math.atan2(tx[1] || 0, tx[0] || 1);
    const cosA = Math.cos(runAngle);
    const sinA = Math.sin(runAngle);

    return tokens.map((tok) => {
      const prefix = rawStr.slice(0, tok.start);
      const fracStart = measure(prefix) / fullMeasured;
      const fracLen = Math.max(0.02, measure(tok.word) / fullMeasured);
      const offsetPdf = totalPdfW * fracStart;
      const wordWidthPdf = Math.max(6, totalPdfW * fracLen);
      return {
        ...item,
        str: tok.word,
        width: wordWidthPdf,
        height: baseFontSize,
        transform: [
          tx[0],
          tx[1],
          tx[2],
          tx[3],
          (tx[4] || 0) + offsetPdf * cosA,
          (tx[5] || 0) + offsetPdf * sinA,
        ],
      };
    });
  }

  function hexToRgb255(hex) {
    const clean = parseCssColorToHex(hex, '#1e293b').slice(1);
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }

  function rgb255ToHex(r, g, b) {
    return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  }

  /**
   * Automatic Background Style, Color & Design Reconciliation Engine:
   * Checks an edited word/text block against unedited peer words on the same horizontal line
   * (within the same color family) and auto-corrects subtle ink, bg, font, weight, italic, or size drift.
   */
  function reconcileEditStyleConsistency(target, peerCandidates, manualLocks = {}) {
    if (!target || !Array.isArray(peerCandidates) || peerCandidates.length === 0) {
      return { corrected: target, adjustments: [] };
    }

    const tSize = Math.max(6, Number(target.fontSizePdf || target.fontSize || 11));
    const tY = Number(target.yPdf !== undefined ? target.yPdf : target.pdfY || 0);
    const tColorHex = parseCssColorToHex(target.color || target.colorHex || '#1e293b');
    const tColorRgb = hexToRgb255(tColorHex);

    // Collect unedited peers on the same baseline line and within the same ink color cohort
    let cohort = peerCandidates.filter((p) => {
      if (!p || p.id === target.id) return false;
      const pY = Number(p.yPdf !== undefined ? p.yPdf : p.pdfY || 0);
      if (Math.abs(pY - tY) > Math.max(5, tSize * 0.45)) return false;
      const pSize = Math.max(6, Number(p.fontSizePdf || p.fontSize || 11));
      if (Math.abs(pSize - tSize) > tSize * 0.3) return false;
      const pRgb = hexToRgb255(p.color || p.colorHex || '#1e293b');
      return Math.hypot(pRgb[0] - tColorRgb[0], pRgb[1] - tColorRgb[1], pRgb[2] - tColorRgb[2]) <= 78;
    });

    // Fallback: widen to same page & size/color cohort if line had only 1 word
    if (cohort.length === 0) {
      cohort = peerCandidates.filter((p) => {
        if (!p || p.id === target.id) return false;
        const pSize = Math.max(6, Number(p.fontSizePdf || p.fontSize || 11));
        if (Math.abs(pSize - tSize) > tSize * 0.15) return false;
        const pRgb = hexToRgb255(p.color || p.colorHex || '#1e293b');
        return Math.hypot(pRgb[0] - tColorRgb[0], pRgb[1] - tColorRgb[1], pRgb[2] - tColorRgb[2]) <= 55;
      });
    }

    if (cohort.length === 0) {
      return { corrected: target, adjustments: [] };
    }

    const targetBold = Boolean(target.bold);
    const weightMatched = cohort.filter((p) => Boolean(p.bold) === targetBold);
    const styleCohort = weightMatched.length > 0 ? weightMatched : cohort;

    const updated = { ...target };
    const adjustments = [];

    // 1. Consensus Ink Color (use richest non-washed median across same-weight cohort)
    if (!manualLocks.color) {
      const bgRgb = hexToRgb255(target.bgColor || target.bgColorHex || '#ffffff');
      const isDarkBg = (bgRgb[0] + bgRgb[1] + bgRgb[2]) < 360;
      const peerColors = styleCohort.map((p) => {
        const hex = parseCssColorToHex(p.color || p.colorHex || tColorHex);
        const rgbArr = hexToRgb255(hex);
        const contrast = Math.hypot(rgbArr[0] - bgRgb[0], rgbArr[1] - bgRgb[1], rgbArr[2] - bgRgb[2]);
        return { hex, rgb: rgbArr, contrast };
      });
      peerColors.sort((a, b) => b.contrast - a.contrast);
      const richCount = Math.max(1, Math.ceil(peerColors.length * 0.4));
      const slice = peerColors.slice(0, richCount);
      const rs = slice.map((c) => c.rgb[0]).sort((a, b) => a - b);
      const gs = slice.map((c) => c.rgb[1]).sort((a, b) => a - b);
      const bs = slice.map((c) => c.rgb[2]).sort((a, b) => a - b);
      const mid = Math.floor(slice.length / 2);
      const consensusHex = rgb255ToHex(rs[mid], gs[mid], bs[mid]);
      const delta = Math.hypot(rs[mid] - tColorRgb[0], gs[mid] - tColorRgb[1], bs[mid] - tColorRgb[2]);
      if (delta >= 6 || (isDarkBg && tColorHex !== consensusHex)) {
        if ('color' in updated) updated.color = consensusHex;
        if ('colorHex' in updated) updated.colorHex = consensusHex;
        adjustments.push('color');
      }
    }

    // 2. Consensus Background Fill Color
    if (!manualLocks.bgColor && styleCohort.some((p) => p.bgColor || p.bgColorHex)) {
      const bgs = styleCohort
        .map((p) => p.bgColor || p.bgColorHex)
        .filter(Boolean)
        .map(hexToRgb255);
      if (bgs.length > 0) {
        const rs = bgs.map((c) => c[0]).sort((a, b) => a - b);
        const gs = bgs.map((c) => c[1]).sort((a, b) => a - b);
        const bs = bgs.map((c) => c[2]).sort((a, b) => a - b);
        const mid = Math.floor(bgs.length / 2);
        const consensusBg = rgb255ToHex(rs[mid], gs[mid], bs[mid]);
        const curBg = parseCssColorToHex(target.bgColor || target.bgColorHex || '#ffffff');
        if (curBg !== consensusBg) {
          if ('bgColor' in updated) updated.bgColor = consensusBg;
          if ('bgColorHex' in updated) updated.bgColorHex = consensusBg;
          adjustments.push('background');
        }
      }
    }

    const trustNativeMeta = Boolean(target.fontKnown && target.source !== 'ocr');

    // 3. Consensus Font Family (when unbundled/OCR)
    if (!manualLocks.fontFamily && !trustNativeMeta) {
      const freq = new Map();
      for (const p of styleCohort) {
        if (!p.fontFamily) continue;
        freq.set(p.fontFamily, (freq.get(p.fontFamily) || 0) + 1);
      }
      let topFont = null;
      let topCount = 0;
      for (const [k, v] of freq.entries()) {
        if (v > topCount) {
          topFont = k;
          topCount = v;
        }
      }
      if (topFont && topFont !== target.fontFamily && topCount >= Math.ceil(styleCohort.length * 0.6)) {
        updated.fontFamily = topFont;
        adjustments.push('font');
      }
    }

    // 4. Consensus Bold & Italic Style (protect explicit native bold labels)
    if (!manualLocks.bold && !(trustNativeMeta && target.weightExplicit)) {
      const boldVotes = cohort.filter((p) => Boolean(p.bold)).length;
      const boldShare = boldVotes / cohort.length;
      const majorityBold = boldShare >= 0.72 ? true : boldShare <= 0.28 ? false : targetBold;
      if (targetBold !== majorityBold && (target.source === 'ocr' || !target.weightExplicit)) {
        updated.bold = majorityBold;
        adjustments.push('weight');
      }
    }
    if (!manualLocks.italic && !(trustNativeMeta && target.weightExplicit)) {
      const italicVotes = cohort.filter((p) => Boolean(p.italic)).length;
      const italicShare = italicVotes / cohort.length;
      const majorityItalic = italicShare >= 0.72 ? true : italicShare <= 0.28 ? false : Boolean(target.italic);
      if (Boolean(target.italic) !== majorityItalic && (target.source === 'ocr' || !target.weightExplicit)) {
        updated.italic = majorityItalic;
        adjustments.push('italic');
      }
    }

    // 5. Consensus Font Size (same-weight median)
    if (!manualLocks.fontSize && (!trustNativeMeta || target.source === 'ocr')) {
      const sizes = styleCohort.map((p) => Number(p.fontSizePdf || p.fontSize || tSize)).sort((a, b) => a - b);
      const medSize = sizes[Math.floor(sizes.length / 2)];
      if (Math.abs(medSize - tSize) >= 0.35 && Math.abs(medSize - tSize) <= tSize * 0.28) {
        if ('fontSizePdf' in updated) updated.fontSizePdf = medSize;
        if ('fontSize' in updated) updated.fontSize = medSize;
        adjustments.push('size');
      }
    }

    return { corrected: updated, adjustments };
  }

  return {
    clamp,
    parseCssColorToHex,
    hexToRgbTuple,
    resolveFontKeyFromFamily,
    mapPdfFontMeta,
    findNearestTextStyle,
    sampleRegionAppearanceFromRgba,
    measureVisualWordMetrics,
    splitPdfTextItemIntoWords,
    reconcileEditStyleConsistency,
  };
});
