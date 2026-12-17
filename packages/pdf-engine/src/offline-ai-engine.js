/**
 * PDFforWORK 100% Offline AI Document Intelligence Engine
 * Pure UMD module running identically in Node, Electron Desktop, and Next.js Web
 * Zero cloud APIs, zero external uploads, strict anti-fabrication grounding with [Page X] citations.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PDFForWorkOfflineAI = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const DEFAULT_HIGHLIGHT_CATEGORIES = {
    concepts: { key: 'concepts', label: 'Important Concepts', color: '#fde047', enabled: true },
    definitions: { key: 'definitions', label: 'Definitions', color: '#86efac', enabled: true },
    facts: { key: 'facts', label: 'Facts & Explanations', color: '#93c5fd', enabled: true },
    stats: { key: 'stats', label: 'Dates, Figures & Stats', color: '#f9a8d4', enabled: true },
    formulas: { key: 'formulas', label: 'Formulas & Key Info', color: '#fdba74', enabled: true },
  };

  const STOP_WORDS = new Set([
    'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by', 'can', 'could',
    'did', 'do', 'does', 'for', 'from', 'had', 'has', 'have', 'he', 'her', 'here', 'his', 'how',
    'i', 'if', 'in', 'into', 'is', 'it', 'its', 'may', 'might', 'more', 'most', 'no', 'not',
    'of', 'on', 'or', 'our', 'out', 'shall', 'she', 'should', 'so', 'some', 'such', 'than',
    'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'to',
    'too', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'will',
    'with', 'would', 'you', 'your',
  ]);

  /* ==================== HELPER TOKENIZERS & SIMILARITY ==================== */
  function tokenize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s%$.-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  }

  function jaccardSimilarity(aStr, bStr) {
    const aSet = new Set(tokenize(aStr));
    const bSet = new Set(tokenize(bStr));
    if (aSet.size === 0 || bSet.size === 0) return 0;
    let inter = 0;
    for (const w of aSet) {
      if (bSet.has(w)) inter += 1;
    }
    return inter / Math.max(1, aSet.size + bSet.size - inter);
  }

  function simplifySentencePlainEnglish(sentence) {
    let s = String(sentence || '').replace(/\s+/g, ' ').trim();
    // Strip minor reference bracket noise inside prose cleanly without touching equations/citations
    s = s.replace(/\s*\((?:e\.g\.|i\.e\.|cf\.|see[^)]{0,30})\)/gi, '');
    s = s.replace(/^\s*(?:furthermore|moreover|consequently|additionally|nonetheless|however),?\s+/i, '');
    // Capitalize clean start
    if (s.length > 1) s = s.charAt(0).toUpperCase() + s.slice(1);
    return s;
  }

  function splitLongParagraphIntoPoints(text) {
    const raw = String(text || '').replace(/\s+/g, ' ').trim();
    if (!raw) return [];
    // First break by sentences
    const parts = raw.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/).map((p) => p.trim()).filter((p) => p.length > 6);
    const bullets = [];
    for (const part of parts) {
      if (part.length > 190 && (part.includes(';') || part.includes(', which ') || part.includes(', and '))) {
        const sub = part.split(/;\s+|,\s+(?=which\s+|however\s+|therefore\s+)/i).map((x) => x.trim()).filter((x) => x.length > 8);
        bullets.push(...sub.map(simplifySentencePlainEnglish));
      } else {
        bullets.push(simplifySentencePlainEnglish(part));
      }
    }
    return bullets;
  }

  /* ==================== 1. RECONSTRUCT LINES & DETECT DOCUMENT STRUCTURE ==================== */
  function reconstructPageLines(page) {
    const pdfWidth = Math.max(1, Number(page.pdfWidth || 612));
    const pdfHeight = Math.max(1, Number(page.pdfHeight || 792));
    const runs = Array.isArray(page.runs) ? page.runs : [];
    const normalizedRuns = runs
      .map((r, idx) => {
        const fontSize = Math.max(6, Number(r.fontSizePdf || r.fontSize || 11));
        const xPdf = r.xPdf !== undefined ? Number(r.xPdf) : Number(r.xRatio || 0) * pdfWidth;
        const widthPdf = r.widthPdf !== undefined ? Number(r.widthPdf) : Number(r.wRatio || 0.08) * pdfWidth;
        const heightPdf = r.heightPdf !== undefined ? Number(r.heightPdf) : Math.max(fontSize * 1.15, Number(r.hRatio || 0.02) * pdfHeight);
        // Support both bottom-up yPdf and top-down yRatio consistently
        const topRatio =
          r.textTopRatio !== undefined
            ? Number(r.textTopRatio)
            : r.yRatio !== undefined
              ? Number(r.yRatio)
              : Math.max(0, (pdfHeight - Number(r.yPdf || pdfHeight * 0.5) - heightPdf) / pdfHeight);
        const topPdf = topRatio * pdfHeight;
        return {
          id: r.id || `r_${page.pageNumber}_${idx}`,
          text: String(r.text || '').trim(),
          xPdf,
          topPdf,
          yPdf: r.yPdf !== undefined ? Number(r.yPdf) : Math.max(0, pdfHeight - topPdf - heightPdf),
          widthPdf: Math.max(2, widthPdf),
          heightPdf: Math.max(8, heightPdf),
          fontSize,
          bold: Boolean(r.bold),
          italic: Boolean(r.italic),
        };
      })
      .filter((r) => r.text.length > 0);

    // Group by vertical visual top baseline
    normalizedRuns.sort((a, b) => a.topPdf - b.topPdf || a.xPdf - b.xPdf);

    const groups = [];
    for (const run of normalizedRuns) {
      const tol = Math.max(4, run.fontSize * 0.55);
      let matched = null;
      for (let i = groups.length - 1; i >= Math.max(0, groups.length - 6); i -= 1) {
        if (Math.abs(groups[i].anchorTop - run.topPdf) <= tol) {
          matched = groups[i];
          break;
        }
      }
      if (!matched) {
        matched = { anchorTop: run.topPdf, runs: [] };
        groups.push(matched);
      }
      matched.runs.push(run);
    }

    return groups.map((g, idx) => {
      g.runs.sort((a, b) => a.xPdf - b.xPdf);
      let colSegments = 1;
      let joined = '';
      for (let i = 0; i < g.runs.length; i += 1) {
        const cur = g.runs[i];
        if (i > 0) {
          const prev = g.runs[i - 1];
          const gap = cur.xPdf - (prev.xPdf + prev.widthPdf);
          if (gap > Math.max(22, cur.fontSize * 2.1)) {
            colSegments += 1;
            joined += '  |  ';
          } else if (gap > 1.2 || (!joined.endsWith('-') && !cur.text.startsWith(','))) {
            joined += ' ';
          }
        }
        joined += cur.text;
      }

      const minX = Math.min(...g.runs.map((r) => r.xPdf));
      const maxX = Math.max(...g.runs.map((r) => r.xPdf + r.widthPdf));
      const minTop = Math.min(...g.runs.map((r) => r.topPdf));
      const maxBot = Math.max(...g.runs.map((r) => r.topPdf + r.heightPdf));
      const avgSize = g.runs.reduce((s, r) => s + r.fontSize, 0) / g.runs.length;
      const boldCount = g.runs.filter((r) => r.bold).length;

      return {
        lineId: `line_p${page.pageNumber}_${idx}`,
        pageNumber: page.pageNumber,
        text: joined.replace(/\s+\|\s+/g, ' | ').trim(),
        rawSpaceText: g.runs.map((r) => r.text).join(' ').trim(),
        fontSize: Number(avgSize.toFixed(2)),
        isBold: boldCount >= Math.ceil(g.runs.length * 0.6),
        isItalic: g.runs.some((r) => r.italic),
        colSegments,
        pdfX: minX,
        pdfTop: minTop,
        pdfWidth: Math.max(12, maxX - minX),
        pdfHeight: Math.max(10, maxBot - minTop),
        xRatio: Math.max(0, Math.min(0.99, minX / pdfWidth)),
        yRatio: Math.max(0, Math.min(0.99, minTop / pdfHeight)),
        wRatio: Math.max(0.02, Math.min(0.98, (maxX - minX) / pdfWidth)),
        hRatio: Math.max(0.012, Math.min(0.25, (maxBot - minTop) / pdfHeight)),
      };
    });
  }

  function isFormulaLine(text) {
    const t = String(text || '').trim();
    if (t.length < 4 || t.length > 160) return false;
    const hasMathSym = /[=∑∫√±≤≥≠≈×÷^]|->|=>/.test(t);
    if (!hasMathSym) return false;
    // Exclude URLs or key=val code URL params
    if (/https?:\/\/|www\./i.test(t)) return false;
    const hasVariableOrNum = /[a-zA-Z0-9]\s*[=<>≤≥]\s*[a-zA-Z0-9(√∑∫\-+]|^[a-zA-Z]\([^)]+\)\s*=/.test(t);
    const hasEquationTag = /\(\d+(?:\.\d+)?\)\s*$/.test(t);
    return hasVariableOrNum || hasEquationTag;
  }

  function isDefinitionSentence(text) {
    const t = String(text || '').trim();
    if (t.length < 18 || t.length > 340) return false;
    return (
      /\b(?:is defined as|are defined as|refers to|is known as|means that|stands for|denotes a)\b/i.test(t) ||
      /^[A-Z][A-Za-z0-9\s/-]{2,34}:\s+[A-Za-z0-9]/.test(t) ||
      /\b(?:is a|is an|are the)\s+(?:process|method|system|technique|framework|type|algorithm|principle|measure|rate|ratio|law|rule)\b/i.test(t)
    );
  }

  function hasStatsOrDates(text) {
    const t = String(text || '').trim();
    if (t.length < 10) return false;
    return (
      /\d+(?:\.\d+)?\s*%/.test(t) ||
      /(?:\$|USD|EUR|INR|Rs\.?|£|€)\s?\d[\d,]*/i.test(t) ||
      /\b(?:19|20)\d{2}\b/.test(t) ||
      /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}\b/i.test(t) ||
      /\b\d+(?:\.\d+)?\s+(?:million|billion|thousand|kg|mg|km|ms|MB|GB|TB|users|items|patients|units|years|days)\b/i.test(t)
    );
  }

  function buildDocumentModel(pagesInput) {
    const safePages = (Array.isArray(pagesInput) ? pagesInput : []).filter(Boolean);
    const pages = safePages.map((p) => ({
      pageNumber: p.pageNumber || 1,
      pdfWidth: p.pdfWidth || 612,
      pdfHeight: p.pdfHeight || 792,
      imageCount: Number(p.imageCount || 0),
      lines: reconstructPageLines(p),
    }));

    const allLines = pages.flatMap((p) => p.lines);
    const bodyFontSizes = allLines
      .filter((l) => l.rawSpaceText.split(/\s+/).length >= 4)
      .map((l) => l.fontSize)
      .sort((a, b) => a - b);
    const medianFontSize = bodyFontSizes.length > 0 ? bodyFontSizes[Math.floor(bodyFontSizes.length / 2)] : 11.5;

    const chapters = [];
    const headings = [];
    const topics = [];
    const tables = [];
    const figures = [];
    const definitions = [];
    const formulas = [];
    const sentences = [];

    let currentChapter = 'Document Overview';
    let currentTopic = 'Introduction';

    // Classify headings, tables, figures, formulas
    for (const pg of pages) {
      if (pg.imageCount > 0) {
        const figCaption = pg.lines.find((l) => /^(?:fig(?:ure)?|diagram|chart|graph|illustration)\s*\.?\s*\d*/i.test(l.rawSpaceText));
        figures.push({
          id: `fig_p${pg.pageNumber}_${figures.length}`,
          title: figCaption ? figCaption.rawSpaceText.slice(0, 72) : `Diagram / Embedded Graphic (${pg.imageCount}) on Page ${pg.pageNumber}`,
          pageNumber: pg.pageNumber,
          yRatio: figCaption ? figCaption.yRatio : 0.12,
        });
      }

      let tableRunCount = 0;
      let tableStartLine = null;
      let tablePreviewRows = [];

      for (let idx = 0; idx < pg.lines.length; idx += 1) {
        const line = pg.lines[idx];
        const txt = line.rawSpaceText;
        const wc = txt.split(/\s+/).filter(Boolean).length;

        // Figure / Diagram captions even without paintImageXObject flag
        if (/^(?:fig(?:ure)?|diagram|chart|graph|exhibit|illustration)\s+\d+/i.test(txt)) {
          if (!figures.some((f) => f.pageNumber === pg.pageNumber && Math.abs(f.yRatio - line.yRatio) < 0.04)) {
            figures.push({
              id: `figcap_${pg.pageNumber}_${idx}`,
              title: txt.slice(0, 80),
              pageNumber: pg.pageNumber,
              yRatio: line.yRatio,
            });
          }
        }

        // Table detection (multi-column runs or Table captions)
        if (/^(?:table|tab\.?)\s+\d+/i.test(txt)) {
          tables.push({
            id: `tbl_cap_${pg.pageNumber}_${idx}`,
            title: txt.slice(0, 80),
            pageNumber: pg.pageNumber,
            yRatio: line.yRatio,
            rowCount: 1,
            previewRows: [line.text],
          });
        }
        if (line.colSegments >= 2 && wc >= 2) {
          if (tableRunCount === 0) {
            tableStartLine = line;
            tablePreviewRows = [];
          }
          tableRunCount += 1;
          if (tablePreviewRows.length < 4) tablePreviewRows.push(line.text);
        } else {
          if (tableRunCount >= 2 && tableStartLine) {
            tables.push({
              id: `tbl_p${pg.pageNumber}_${tables.length}`,
              title: `Table on Page ${pg.pageNumber} (${tableRunCount} rows): ${tablePreviewRows[0].slice(0, 48)}`,
              pageNumber: pg.pageNumber,
              yRatio: tableStartLine.yRatio,
              rowCount: tableRunCount,
              previewRows: tablePreviewRows,
            });
          }
          tableRunCount = 0;
          tableStartLine = null;
          tablePreviewRows = [];
        }

        // Formulas detection
        if (isFormulaLine(txt)) {
          formulas.push({
            id: `frm_p${pg.pageNumber}_${formulas.length}`,
            text: txt,
            pageNumber: pg.pageNumber,
            yRatio: line.yRatio,
            xRatio: line.xRatio,
            wRatio: line.wRatio,
            hRatio: line.hRatio,
            pdfX: line.pdfX,
            pdfTop: line.pdfTop,
            pdfWidth: line.pdfWidth,
            pdfHeight: line.pdfHeight,
          });
        }

        // Headings, Chapters, Topics detection
        const isChapterMatch = /^(?:chapter|unit|module|part|appendix|section)\s+([0-9ivxlcdm]+|[A-Z])\b[:.\s-]*/i.test(txt);
        const isNumberedHeading = /^(?:\d+(?:\.\d+){0,2}|[IVXLCDM]+\.)\s+[A-Z]/.test(txt) && wc <= 12 && !/[.!?]$/.test(txt);
        const isLargeText = line.fontSize >= medianFontSize * 1.15 && wc <= 14;
        const isBoldHeader = line.isBold && wc >= 1 && wc <= 11 && !/[.,;]$/.test(txt) && txt.length >= 3 && !isFormulaLine(txt);
        const isPageFooterNoise = /^page\s+\d+(?:\s+of\s+\d+)?$/i.test(txt) || /^\d+$/.test(txt);

        if (!isPageFooterNoise && (isChapterMatch || isNumberedHeading || isLargeText || isBoldHeader)) {
          let level = 3;
          let kind = 'subheading';
          if (isChapterMatch || line.fontSize >= medianFontSize * 1.32) {
            level = 1;
            kind = 'chapter';
            currentChapter = txt;
            currentTopic = txt;
            chapters.push({
              id: `ch_${pg.pageNumber}_${idx}`,
              title: txt,
              level: 1,
              startPage: pg.pageNumber,
              endPage: pg.pageNumber,
              yRatio: line.yRatio,
            });
          } else if (isNumberedHeading || line.fontSize >= medianFontSize * 1.15 || (line.isBold && wc <= 8)) {
            level = 2;
            kind = 'topic';
            currentTopic = txt;
            topics.push({
              id: `top_${pg.pageNumber}_${idx}`,
              title: txt,
              chapterTitle: currentChapter,
              pageNumber: pg.pageNumber,
              yRatio: line.yRatio,
            });
          }
          headings.push({
            id: `hd_${pg.pageNumber}_${idx}`,
            level,
            kind,
            title: txt,
            chapterTitle: currentChapter,
            pageNumber: pg.pageNumber,
            yRatio: line.yRatio,
          });
        }

        // Split line text or multi-line spans into sentence records grounded with exact coordinates
        if (wc >= 3 || isFormulaLine(txt)) {
          const splitSent = txt.includes('.') && wc > 8
            ? txt.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean)
            : [txt];

          for (let si = 0; si < splitSent.length; si += 1) {
            const st = splitSent[si];
            if (st.length < 6) continue;
            const sentObj = {
              id: `s_p${pg.pageNumber}_${idx}_${si}`,
              pageNumber: pg.pageNumber,
              lineId: line.lineId,
              text: st,
              chapterTitle: currentChapter,
              topicTitle: currentTopic,
              fontSize: line.fontSize,
              isBold: line.isBold,
              xRatio: line.xRatio,
              yRatio: line.yRatio,
              widthRatio: line.wRatio,
              heightRatio: line.hRatio,
              pdfX: line.pdfX,
              pdfTop: line.pdfTop,
              pdfWidth: line.pdfWidth,
              pdfHeight: line.pdfHeight,
            };
            sentences.push(sentObj);

            if (isDefinitionSentence(st)) {
              const colonSplit = st.match(/^([A-Za-z0-9\s/-]{2,36}):\s+(.+)$/);
              const defVerb = st.match(/^(.{2,42}?)\s+(?:is defined as|are defined as|refers to|means|stands for)\s+(.+)$/i);
              const term = colonSplit ? colonSplit[1].trim() : defVerb ? defVerb[1].trim() : st.split(/\s+/).slice(0, 3).join(' ');
              definitions.push({
                id: `def_${pg.pageNumber}_${definitions.length}`,
                term,
                definition: st,
                pageNumber: pg.pageNumber,
                yRatio: line.yRatio,
                xRatio: line.xRatio,
                wRatio: line.wRatio,
                hRatio: line.hRatio,
              });
            }
          }
        }
      }

      if (tableRunCount >= 2 && tableStartLine) {
        tables.push({
          id: `tbl_p${pg.pageNumber}_${tables.length}`,
          title: `Table on Page ${pg.pageNumber} (${tableRunCount} rows): ${tablePreviewRows[0].slice(0, 48)}`,
          pageNumber: pg.pageNumber,
          yRatio: tableStartLine.yRatio,
          rowCount: tableRunCount,
          previewRows: tablePreviewRows,
        });
      }
    }

    // Backfill chapter endPage bounds
    for (let i = 0; i < chapters.length; i += 1) {
      const nextStart = chapters[i + 1] ? chapters[i + 1].startPage : pages.length || 1;
      chapters[i].endPage = Math.max(chapters[i].startPage, i + 1 < chapters.length ? Math.max(chapters[i].startPage, nextStart - 1) : nextStart);
    }
    if (chapters.length === 0 && pages.length > 0) {
      chapters.push({
        id: 'ch_overview',
        title: (headings[0] && headings[0].title) || 'Document Content',
        level: 1,
        startPage: 1,
        endPage: pages.length,
        yRatio: 0.05,
      });
    }

    const totalWords = allLines.reduce((acc, l) => acc + l.rawSpaceText.split(/\s+/).filter(Boolean).length, 0);

    return {
      pages,
      sentences,
      structure: {
        chapters,
        headings,
        topics: topics.length > 0 ? topics : chapters.map((c) => ({ id: `t_${c.id}`, title: c.title, chapterTitle: c.title, pageNumber: c.startPage, yRatio: c.yRatio })),
        tables,
        figures,
        definitions,
        formulas,
      },
      stats: {
        pageCount: pages.length,
        wordCount: totalWords,
        sentenceCount: sentences.length,
        medianFontSize,
      },
    };
  }

  /* ==================== 2. CENTRALITY RANKING (TEXTRANK / BM25 / OPTIONAL ONNX SCORES) ==================== */
  function scoreSentences(docModel, queryText = '', onnxScores = null) {
    const sents = docModel.sentences || [];
    if (sents.length === 0) return [];

    // Document word frequencies (TF)
    const df = new Map();
    for (const s of sents) {
      const unique = new Set(tokenize(s.text));
      for (const w of unique) df.set(w, (df.get(w) || 0) + 1);
    }
    const N = Math.max(1, sents.length);
    const qTerms = tokenize(queryText);

    return sents.map((s, idx) => {
      const tokens = tokenize(s.text);
      if (tokens.length === 0) return { s, score: 0, idx };

      // 1. TF-IDF centrality
      let tfidf = 0;
      for (const tok of tokens) {
        const idf = Math.log(1 + N / (df.get(tok) || 1));
        tfidf += idf;
      }
      tfidf /= Math.sqrt(tokens.length + 1);

      // 2. Cue salience (definitions, conclusions, causal explanations, statistics)
      let cue = 0;
      if (isDefinitionSentence(s.text)) cue += 1.6;
      if (isFormulaLine(s.text)) cue += 1.5;
      if (hasStatsOrDates(s.text)) cue += 1.1;
      if (/\b(?:therefore|consequently|because|key|important|essential|primary|concludes|summary|main|critical|must|result)\b/i.test(s.text)) {
        cue += 0.85;
      }
      if (tokens.length < 3) cue -= 1.0;

      // 3. Lexical query overlap if Q&A / Topic query supplied
      let qBoost = 0;
      if (qTerms.length > 0) {
        const sLower = s.text.toLowerCase();
        for (const qt of qTerms) {
          if (sLower.includes(qt)) qBoost += 2.2;
        }
        if (sLower.includes(String(queryText || '').toLowerCase().trim())) qBoost += 4.0;
      }

      // 4. Optional local ONNX neural similarity boost
      const onnxSim = onnxScores && typeof onnxScores[idx] === 'number' ? onnxScores[idx] * 6.0 : 0;

      return {
        s,
        idx,
        qBoost,
        onnxSim,
        score: tfidf + cue + qBoost + onnxSim,
      };
    });
  }

  function pickNonRepetitiveRanked(scoredList, limit = 8) {
    const sorted = [...scoredList].filter((x) => x.score > 0.2).sort((a, b) => b.score - a.score);
    const chosen = [];
    for (const cand of sorted) {
      if (chosen.length >= limit) break;
      const isDup = chosen.some((c) => jaccardSimilarity(c.s.text, cand.s.text) > 0.6);
      if (!isDup) chosen.push(cand);
    }
    return chosen.sort((a, b) => a.s.pageNumber - b.s.pageNumber || a.idx - b.idx);
  }

  /* ==================== 3. AI STUDY NOTES GENERATOR ==================== */
  function generateAiNotes(docModel, options = {}) {
    const mode = options.mode || 'chapters';
    const doc = docModel || { sentences: [], structure: { chapters: [], topics: [], definitions: [], formulas: [] }, stats: {} };
    const sents = doc.sentences || [];
    const sections = [];

    if (sents.length === 0) {
      return {
        mode,
        title: 'AI Study Notes',
        sections: [{ id: 'empty', title: 'No Readable Text', pageRange: 'Page 1', pageNumber: 1, bullets: [{ id: 'b0', text: 'Run Offline OCR on scanned pages first to generate notes.', category: 'info', pageNumber: 1, sourceQuote: '' }] }],
        markdownText: '# No Readable Text\nRun Offline OCR on scanned pages first.',
      };
    }

    if (mode === 'concepts') {
      const conceptSents = pickNonRepetitiveRanked(
        scoreSentences({ sentences: sents }).filter((x) => x.s.text.split(/\s+/).length >= 5),
        14,
      );
      const defs = doc.structure.definitions || [];
      sections.push({
        id: 'sec_defs',
        title: `Key Definitions (${defs.length})`,
        pageRange: 'All Pages',
        pageNumber: defs[0] ? defs[0].pageNumber : 1,
        bullets: (defs.length > 0 ? defs : conceptSents.slice(0, 4).map((x) => ({ id: x.s.id, term: '', definition: x.s.text, pageNumber: x.s.pageNumber }))).map((d, i) => ({
          id: `note_def_${i}`,
          text: `${simplifySentencePlainEnglish(d.definition)} [Page ${d.pageNumber}]`,
          category: 'definition',
          pageNumber: d.pageNumber,
          sourceQuote: d.definition,
        })),
      });
      sections.push({
        id: 'sec_concepts',
        title: 'Important Concepts',
        pageRange: 'All Pages',
        pageNumber: 1,
        bullets: conceptSents.map((c, i) => ({
          id: `note_con_${i}`,
          text: `${simplifySentencePlainEnglish(c.s.text)} [Page ${c.s.pageNumber}]`,
          category: 'concept',
          pageNumber: c.s.pageNumber,
          sourceQuote: c.s.text,
        })),
      });
    } else if (mode === 'facts-formulas') {
      const formulas = doc.structure.formulas || [];
      const statSents = sents.filter((s) => hasStatsOrDates(s.text)).slice(0, 14);
      const entities = extractStructuredEntitiesLocal(sents.map((s) => s.text).join('\n'));
      sections.push({
        id: 'sec_formulas',
        title: `Formulas & Equations (${formulas.length})`,
        pageRange: 'Document Formulas',
        pageNumber: formulas[0] ? formulas[0].pageNumber : 1,
        bullets: formulas.length > 0
          ? formulas.map((f, i) => ({
              id: `note_frm_${i}`,
              text: `${f.text} [Page ${f.pageNumber}]`,
              category: 'formula',
              pageNumber: f.pageNumber,
              sourceQuote: f.text,
            }))
          : [{ id: 'note_frm_none', text: 'No explicit mathematical equations detected in this PDF.', category: 'info', pageNumber: 1, sourceQuote: '' }],
      });
      sections.push({
        id: 'sec_stats',
        title: 'Important Facts, Dates, Names & Statistics',
        pageRange: 'All Pages',
        pageNumber: statSents[0] ? statSents[0].pageNumber : 1,
        bullets: [
          ...statSents.map((st, i) => ({
            id: `note_stat_${i}`,
            text: `${simplifySentencePlainEnglish(st.text)} [Page ${st.pageNumber}]`,
            category: 'stat',
            pageNumber: st.pageNumber,
            sourceQuote: st.text,
          })),
          ...(entities.dates.length ? [{ id: 'note_dates', text: `Key Dates Mentioned: ${entities.dates.join(', ')}`, category: 'stat', pageNumber: 1, sourceQuote: '' }] : []),
          ...(entities.amounts.length ? [{ id: 'note_amts', text: `Monetary Figures Mentioned: ${entities.amounts.join(', ')}`, category: 'stat', pageNumber: 1, sourceQuote: '' }] : []),
        ],
      });
    } else if (mode === 'revision') {
      const topRevision = pickNonRepetitiveRanked(scoreSentences(doc), 10);
      sections.push({
        id: 'sec_rev',
        title: 'Quick High-Yield Revision Sheet',
        pageRange: `Pages 1–${doc.stats.pageCount || 1}`,
        pageNumber: 1,
        bullets: topRevision.map((r, i) => ({
          id: `note_rev_${i}`,
          text: `${simplifySentencePlainEnglish(r.s.text)} [Page ${r.s.pageNumber}]`,
          category: 'revision',
          pageNumber: r.s.pageNumber,
          sourceQuote: r.s.text,
        })),
      });
    } else if (mode === 'topics') {
      const topicList = doc.structure.topics || [];
      for (let ti = 0; ti < topicList.length; ti += 1) {
        const tp = topicList[ti];
        const matching = sents.filter((s) => s.topicTitle === tp.title);
        const targetSents = matching.length > 0 ? matching : sents.filter((s) => s.pageNumber === tp.pageNumber);
        const ranked = pickNonRepetitiveRanked(scoreSentences({ sentences: targetSents }), 5);
        if (ranked.length === 0) continue;
        sections.push({
          id: `note_top_${ti}`,
          title: tp.title,
          pageRange: `Page ${tp.pageNumber}`,
          pageNumber: tp.pageNumber,
          bullets: ranked.map((r, bi) => ({
            id: `note_tp_${ti}_${bi}`,
            text: `${simplifySentencePlainEnglish(r.s.text)} [Page ${r.s.pageNumber}]`,
            category: 'topic',
            pageNumber: r.s.pageNumber,
            sourceQuote: r.s.text,
          })),
        });
      }
    } else {
      // 'chapters' or 'detailed'
      const chapters = doc.structure.chapters || [];
      for (let ci = 0; ci < chapters.length; ci += 1) {
        const ch = chapters[ci];
        const chSents = sents.filter((s) => s.pageNumber >= ch.startPage && s.pageNumber <= ch.endPage);
        let chosen;
        if (mode === 'detailed') {
          const allExpanded = [];
          for (const st of chSents) {
            const subBullets = splitLongParagraphIntoPoints(st.text);
            for (const sb of subBullets) {
              if (!allExpanded.some((prev) => jaccardSimilarity(prev.text, sb) > 0.72)) {
                allExpanded.push({ text: sb, pageNumber: st.pageNumber, sourceQuote: st.text });
              }
            }
          }
          chosen = allExpanded.slice(0, 18);
        } else {
          chosen = pickNonRepetitiveRanked(scoreSentences({ sentences: chSents }), 7).map((r) => ({
            text: simplifySentencePlainEnglish(r.s.text),
            pageNumber: r.s.pageNumber,
            sourceQuote: r.s.text,
          }));
        }
        if (chosen.length === 0) continue;
        sections.push({
          id: `note_ch_${ci}`,
          title: ch.title,
          pageRange: ch.startPage === ch.endPage ? `Page ${ch.startPage}` : `Pages ${ch.startPage}–${ch.endPage}`,
          pageNumber: ch.startPage,
          bullets: chosen.map((item, bi) => ({
            id: `note_${ci}_${bi}`,
            text: `${item.text} [Page ${item.pageNumber}]`,
            category: mode === 'detailed' ? 'detailed' : 'chapter',
            pageNumber: item.pageNumber,
            sourceQuote: item.sourceQuote,
          })),
        });
      }
    }

    const markdownLines = [`# PDFforWORK Offline Study Notes (${mode})`];
    for (const sec of sections) {
      markdownLines.push(`\n## ${sec.title} (${sec.pageRange})`);
      for (const b of sec.bullets) {
        markdownLines.push(`- ${b.text}`);
      }
    }

    return {
      mode,
      title: `Study Notes (${mode})`,
      generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      sections,
      markdownText: markdownLines.join('\n'),
    };
  }

  /* ==================== 4. INTELLIGENT PDF SUMMARIZER (ALL 8 MODES) ==================== */
  function generateIntelligentSummary(docModel, options = {}) {
    const mode = options.mode || 'entire';
    const doc = docModel || { sentences: [], structure: { chapters: [], topics: [] }, stats: { pageCount: 1 } };
    const onnxScores = options.onnxScores || null;

    if (mode === 'selected-text') {
      const sel = String(options.selectedText || '').trim();
      if (!sel) {
        return {
          mode,
          title: 'Selected Text Summary',
          summaryText: 'Select or paste any paragraph from the PDF first to generate a grounded summary.',
          sections: [],
        };
      }
      const miniSents = sel.split(/(?<=[.!?])\s+/).map((t, i) => ({
        id: `sel_${i}`,
        pageNumber: options.targetPage || 1,
        text: t.trim(),
      })).filter((x) => x.text.length > 6);
      const ranked = pickNonRepetitiveRanked(scoreSentences({ sentences: miniSents }), Math.min(5, Math.max(2, Math.ceil(miniSents.length * 0.6))));
      const lines = (ranked.length ? ranked.map((r) => r.s.text) : [sel]).map(simplifySentencePlainEnglish);
      return {
        mode,
        title: 'Selected Passage Summary',
        summaryText: `• ${lines.join('\n• ')}\n\n[Source: Selected PDF excerpt${options.targetPage ? `, Page ${options.targetPage}` : ''}]`,
        sections: [{ heading: 'Key Points from Selection', points: lines }],
      };
    }

    if (mode === 'page') {
      const pNum = Number(options.targetPage || 1);
      const pSents = (doc.sentences || []).filter((s) => s.pageNumber === pNum);
      if (pSents.length === 0) {
        return { mode, title: `Page ${pNum} Summary`, summaryText: `No extractable text found on Page ${pNum}. Run Offline OCR if this page is scanned.`, sections: [] };
      }
      const chosen = pickNonRepetitiveRanked(scoreSentences({ sentences: pSents }), 6);
      const lines = chosen.map((c) => `${simplifySentencePlainEnglish(c.s.text)} [Page ${pNum}]`);
      return {
        mode,
        title: `Page ${pNum} Summary`,
        summaryText: `• ${lines.join('\n• ')}`,
        sections: [{ heading: `Page ${pNum}`, points: lines }],
      };
    }

    if (mode === 'chapters' || mode === 'topics') {
      const groups = mode === 'chapters'
        ? (doc.structure.chapters || []).map((c) => ({
            title: `${c.title} (Pages ${c.startPage}–${c.endPage})`,
            list: doc.sentences.filter((s) => s.pageNumber >= c.startPage && s.pageNumber <= c.endPage),
          }))
        : (doc.structure.topics || []).map((t) => ({
            title: `${t.title} (Page ${t.pageNumber})`,
            list: doc.sentences.filter((s) => s.topicTitle === t.title || s.pageNumber === t.pageNumber),
          }));

      const sections = [];
      const textBlocks = [];
      for (const g of groups) {
        const picked = pickNonRepetitiveRanked(scoreSentences({ sentences: g.list }), 4);
        if (picked.length === 0) continue;
        const pts = picked.map((p) => `${simplifySentencePlainEnglish(p.s.text)} [Page ${p.s.pageNumber}]`);
        sections.push({ heading: g.title, points: pts });
        textBlocks.push(`${g.title}\n• ${pts.join('\n• ')}`);
      }
      return {
        mode,
        title: mode === 'chapters' ? 'Chapter-wise Summary' : 'Topic-wise Summary',
        summaryText: textBlocks.join('\n\n') || 'No structured sections detected.',
        sections,
      };
    }

    if (mode === 'executive') {
      const ranked = pickNonRepetitiveRanked(scoreSentences(doc, '', onnxScores), 8);
      const statsSents = (doc.sentences || []).filter((s) => hasStatsOrDates(s.text)).slice(0, 4);
      const overview = ranked.slice(0, 3).map((r) => `${simplifySentencePlainEnglish(r.s.text)} [Page ${r.s.pageNumber}]`);
      const takeaways = ranked.slice(3, 8).map((r) => `${simplifySentencePlainEnglish(r.s.text)} [Page ${r.s.pageNumber}]`);
      const metrics = statsSents.map((st) => `${simplifySentencePlainEnglish(st.text)} [Page ${st.pageNumber}]`);
      return {
        mode,
        title: 'One-Page Executive Summary',
        summaryText: [
          `EXECUTIVE OVERVIEW (${doc.stats.pageCount} pages, ~${doc.stats.wordCount} words)`,
          ...overview.map((x) => `• ${x}`),
          '',
          'KEY TAKEAWAYS',
          ...(takeaways.length ? takeaways.map((x) => `• ${x}`) : ['• Covered in overview above.']),
          ...(metrics.length ? ['', 'CRITICAL FIGURES & DATES', ...metrics.map((m) => `• ${m}`)] : []),
        ].join('\n'),
        sections: [
          { heading: 'Executive Overview', points: overview },
          { heading: 'Key Takeaways', points: takeaways },
          ...(metrics.length ? [{ heading: 'Critical Figures & Dates', points: metrics }] : []),
        ],
      };
    }

    if (mode === 'revision') {
      const top = pickNonRepetitiveRanked(scoreSentences(doc, '', onnxScores), 6);
      const pts = top.map((r) => `${simplifySentencePlainEnglish(r.s.text)} [Page ${r.s.pageNumber}]`);
      return {
        mode,
        title: 'Quick Revision Summary',
        summaryText: pts.map((p) => `• ${p}`).join('\n'),
        sections: [{ heading: 'Quick Revision Bullets', points: pts }],
      };
    }

    if (mode === 'detailed') {
      const chapters = doc.structure.chapters || [];
      const blocks = [];
      const sections = [];
      for (const ch of chapters) {
        const list = doc.sentences.filter((s) => s.pageNumber >= ch.startPage && s.pageNumber <= ch.endPage);
        const picked = pickNonRepetitiveRanked(scoreSentences({ sentences: list }), 8);
        if (picked.length === 0) continue;
        const pts = picked.map((p) => `${simplifySentencePlainEnglish(p.s.text)} [Page ${p.s.pageNumber}]`);
        sections.push({ heading: ch.title, points: pts });
        blocks.push(`${ch.title} (Pages ${ch.startPage}–${ch.endPage})\n${pts.map((x) => `• ${x}`).join('\n')}`);
      }
      return {
        mode,
        title: 'Detailed Grounded Explanation',
        summaryText: blocks.join('\n\n'),
        sections,
      };
    }

    // Default: 'entire' PDF summary
    const allChosen = pickNonRepetitiveRanked(scoreSentences(doc, '', onnxScores), 9);
    const points = allChosen.map((r) => `${simplifySentencePlainEnglish(r.s.text)} [Page ${r.s.pageNumber}]`);
    return {
      mode: 'entire',
      title: 'Complete PDF Summary',
      summaryText: points.length ? points.map((p) => `• ${p}`).join('\n') : 'No extractable text found.',
      sections: [{ heading: 'Summary Highlights', points }],
    };
  }

  /* ==================== 5. AUTOMATIC IMPORTANT LINE HIGHLIGHTER ==================== */
  function detectAutoHighlights(docModel, options = {}) {
    const enabled = {
      concepts: true,
      definitions: true,
      facts: true,
      stats: true,
      formulas: true,
      ...(options.categories || {}),
    };
    const colors = {
      concepts: DEFAULT_HIGHLIGHT_CATEGORIES.concepts.color,
      definitions: DEFAULT_HIGHLIGHT_CATEGORIES.definitions.color,
      facts: DEFAULT_HIGHLIGHT_CATEGORIES.facts.color,
      stats: DEFAULT_HIGHLIGHT_CATEGORIES.stats.color,
      formulas: DEFAULT_HIGHLIGHT_CATEGORIES.formulas.color,
      ...(options.colors || {}),
    };

    const sents = docModel && docModel.sentences ? docModel.sentences : [];
    const results = [];
    const perPageCounts = new Map();

    // Rank candidates per page so we highlight genuine high-value lines
    const scored = scoreSentences(docModel);

    for (const item of scored) {
      const s = item.s;
      const txt = s.text.trim();
      if (txt.length < 10) continue;
      const wc = txt.split(/\s+/).length;

      let cat = null;
      let reason = '';

      if (enabled.formulas && isFormulaLine(txt)) {
        cat = 'formulas';
        reason = 'Detected mathematical formula / quantitative equation or constraint on this page.';
      } else if (enabled.definitions && isDefinitionSentence(txt)) {
        cat = 'definitions';
        reason = 'Explicit definition introducing or clarifying a core concept in the document.';
      } else if (enabled.stats && hasStatsOrDates(txt) && wc >= 4) {
        cat = 'stats';
        reason = 'Contains quantitative dates, figures, monetary values, or percentages.';
      } else if (enabled.facts && wc >= 6 && /\b(?:because|therefore|consequently|causes|leads to|demonstrates|results in|shows that|requires|must|evidence)\b/i.test(txt)) {
        cat = 'facts';
        reason = 'Causal explanation or factual mechanism stated in the document.';
      } else if (enabled.concepts && wc >= 6 && item.score >= 2.2) {
        cat = 'concepts';
        reason = 'High-salience central concept identified by local semantic ranking.';
      }

      if (!cat) continue;

      const curCount = perPageCounts.get(s.pageNumber) || 0;
      if (curCount >= 8) continue;
      // Avoid duplicate lineId overlaps
      if (results.some((r) => r.pageNumber === s.pageNumber && Math.abs(r.yRatio - s.yRatio) < 0.008)) continue;

      perPageCounts.set(s.pageNumber, curCount + 1);
      results.push({
        id: `aihl_${s.pageNumber}_${results.length}`,
        pageNumber: s.pageNumber,
        xRatio: s.xRatio,
        yRatio: s.yRatio,
        widthRatio: Math.max(0.08, s.widthRatio),
        heightRatio: Math.max(0.016, s.heightRatio),
        pdfX: s.pdfX,
        pdfTop: s.pdfTop,
        pdfWidth: s.pdfWidth,
        pdfHeight: s.pdfHeight,
        color: colors[cat] || DEFAULT_HIGHLIGHT_CATEGORIES[cat].color,
        aiGenerated: true,
        aiCategory: cat,
        aiLabel: DEFAULT_HIGHLIGHT_CATEGORIES[cat].label,
        aiReason: reason,
        sourceText: txt,
      });
    }

    return results;
  }

  /* ==================== 6. OFFLINE AI EXPLANATION ENGINE (8 MODES + OFFLINE TRANSLATION) ==================== */
  const OFFLINE_VOCAB_GLOSSARY = {
    algorithm: 'A step-by-step rule or procedure used to solve a problem or compute a result.',
    amortization: 'Spreading a cost or loan repayment evenly over a scheduled period.',
    api: 'Application Programming Interface — a defined contract allowing two software parts to communicate.',
    compliance: 'Following applicable rules, policies, legal requirements, or standards.',
    deprecation: 'Marking a feature as outdated and scheduled to be phased out.',
    entropy: 'A measure of uncertainty, randomness, or disorder within a system.',
    latency: 'Time delay between starting an action/request and observing its response.',
    margin: 'Difference between revenue and cost, or whitespace boundary around page content.',
    ocr: 'Optical Character Recognition — converting scanned pixel text into editable characters.',
    onnx: 'Open Neural Network Exchange — a cross-platform format for running local ML models offline.',
    pdf: 'Portable Document Format — fixed-layout document standard preserving fonts and graphics.',
    probability: 'Likelihood of an event occurring, measured between 0 (impossible) and 1 (certain).',
    regression: 'Statistical method estimating relationships between input variables and an output.',
    throughput: 'Volume of work or data completed per unit of time.',
    variance: 'Statistical spread measuring how far numbers vary from their average.',
  };

  const OFFLINE_PHRASE_TRANSLATIONS = {
    Hindi: {
      dict: {
        document: 'दस्तावेज़', summary: 'सारांश', important: 'महत्वपूर्ण', concept: 'अवधारणा',
        definition: 'परिभाषा', example: 'उदाहरण', total: 'कुल', invoice: 'चालान',
        date: 'तिथि', page: 'पृष्ठ', report: 'रिपोर्ट', system: 'प्रणाली', process: 'प्रक्रिया',
        data: 'डेटा', text: 'पाठ', file: 'फ़ाइल', note: 'टिप्पणी', software: 'सॉफ़्टवेयर',
        pdf: 'पीडीएफ', security: 'सुरक्षा', encryption: 'एन्क्रिप्शन',
      },
      header: 'हिंदी अनुवाद (ऑफ़लाइन स्थानीय शब्दकोश आधारित)',
    },
    Spanish: {
      dict: {
        document: 'documento', summary: 'resumen', important: 'importante', concept: 'concepto',
        definition: 'definición', example: 'ejemplo', total: 'total', invoice: 'factura',
        date: 'fecha', page: 'página', report: 'informe', system: 'sistema', process: 'proceso',
        data: 'datos', text: 'texto', file: 'archivo', note: 'nota', software: 'software',
        pdf: 'PDF', security: 'seguridad', encryption: 'cifrado',
      },
      header: 'Traducción al Español (Motor Offline PDFforWORK)',
    },
    French: {
      dict: {
        document: 'document', summary: 'résumé', important: 'important', concept: 'concept',
        definition: 'définition', example: 'exemple', total: 'total', invoice: 'facture',
        date: 'date', page: 'page', report: 'rapport', system: 'système', process: 'processus',
        data: 'données', text: 'texte', file: 'fichier', note: 'note', software: 'logiciel',
        pdf: 'PDF', security: 'sécurité', encryption: 'chiffrement',
      },
      header: 'Traduction Française (Moteur Hors Ligne PDFforWORK)',
    },
    German: {
      dict: {
        document: 'Dokument', summary: 'Zusammenfassung', important: 'wichtig', concept: 'Konzept',
        definition: 'Definition', example: 'Beispiel', total: 'Gesamt', invoice: 'Rechnung',
        date: 'Datum', page: 'Seite', report: 'Bericht', system: 'System', process: 'Prozess',
        data: 'Daten', text: 'Text', file: 'Datei', note: 'Notiz', software: 'Software',
        pdf: 'PDF', security: 'Sicherheit', encryption: 'Verschlüsselung',
      },
      header: 'Deutsche Übersetzung (Offline-Engine PDFforWORK)',
    },
    Portuguese: {
      dict: {
        document: 'documento', summary: 'resumo', important: 'importante', concept: 'conceito',
        definition: 'definição', example: 'exemplo', total: 'total', invoice: 'fatura',
        date: 'data', page: 'página', report: 'relatório', system: 'sistema', process: 'processo',
        data: 'dados', text: 'texto', file: 'arquivo', note: 'nota', software: 'software',
        pdf: 'PDF', security: 'segurança', encryption: 'criptografia',
      },
      header: 'Tradução em Português (Motor Offline PDFforWORK)',
    },
    Arabic: {
      dict: {
        document: 'مستند', summary: 'ملخص', important: 'مهم', concept: 'مفهوم',
        definition: 'تعريف', example: 'مثال', total: 'الإجمالي', invoice: 'فاتورة',
        date: 'تاريخ', page: 'صفحة', report: 'تقرير', system: 'نظام', process: 'عملية',
        data: 'بيانات', text: 'نص', file: 'ملف', note: 'ملاحظة', software: 'برمجيات',
        pdf: 'PDF', security: 'أمان', encryption: 'تشفير',
      },
      header: 'الترجمة العربية (محرك غير متصل PDFforWORK)',
    },
  };

  function findRelatedContextInDoc(docModel, selectionText, limit = 3) {
    const scored = scoreSentences(docModel, selectionText);
    return scored
      .filter((x) => x.score > 1.0 && !selectionText.toLowerCase().includes(x.s.text.toLowerCase()))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => x.s);
  }

  function explainTextOffline(docModel, selectionText, mode = 'simple', options = {}) {
    const sel = String(selectionText || '').trim();
    if (!sel) {
      return {
        mode,
        title: 'AI Line Explanation',
        statedInDocument: [],
        explanatoryNotes: ['Select or paste any sentence, line, or term from the PDF to explain it.'],
        formattedText: 'Select or paste any sentence, line, or term from the PDF first.',
      };
    }

    const related = findRelatedContextInDoc(docModel || { sentences: [] }, sel, 3);
    const matchingPage = related[0] ? related[0].pageNumber : options.pageNumber || 1;
    const plain = simplifySentencePlainEnglish(sel);
    const relatedLines = related.map((r) => `${r.text} [Page ${r.pageNumber}]`);
    const statedInDocument = [
      `Selected PDF Statement [Page ${matchingPage}]: "${sel}"`,
      ...relatedLines.map((rl) => `Supporting Document Context: ${rl}`),
    ];

    let explanatoryNotes = [];

    if (mode === 'simple') {
      explanatoryNotes = [
        `Plain-English Meaning (Clarification): In simpler words, this states: ${plain}.`,
        ...(related.length ? [`Connected Context Found: Related details appear on Page ${related.map((r) => r.pageNumber).join(', ')}.`] : []),
      ];
    } else if (mode === 'detailed') {
      const subParts = splitLongParagraphIntoPoints(sel);
      explanatoryNotes = [
        'Detailed Step-by-Step Breakdown (Clarification):',
        ...subParts.map((p, idx) => `${idx + 1}. ${p}`),
      ];
    } else if (mode === 'practical') {
      const statsMatch = hasStatsOrDates(sel);
      explanatoryNotes = [
        `Practical Application (Illustrative Aid — Not Directly Stated in PDF): To apply "${plain.slice(0, 90)}" in practice, verify how ${
          statsMatch ? 'the stated numeric threshold impacts concrete inputs' : 'each step is executed against your real input workflow'
        } before final sign-off.`,
      ];
    } else if (mode === 'beginner') {
      const difficult = tokenize(sel).filter((w) => w.length >= 7).slice(0, 4);
      explanatoryNotes = [
        `Beginner Friendly Explanation (Illustrative Aid — Outside PDF): Imagine explaining "${plain.slice(0, 90)}" to someone seeing this subject for the first time — focus on the main subject (${difficult.join(', ') || 'core action'}) and what changes as a result.`,
      ];
    } else if (mode === 'real-world') {
      explanatoryNotes = [
        `Real-World Analogy (Illustrative Aid — Not Stated in Document): Think of "${plain.slice(0, 85)}" like an everyday checklist or ledger rule where each condition must match before moving to the next step.`,
      ];
    } else if (mode === 'terminology') {
      const tokens = tokenize(sel);
      const glossaryHits = [];
      for (const tok of tokens) {
        if (OFFLINE_VOCAB_GLOSSARY[tok]) {
          glossaryHits.push(`• ${tok.toUpperCase()} [Offline Glossary — Outside PDF]: ${OFFLINE_VOCAB_GLOSSARY[tok]}`);
        }
      }
      // Also check PDF definitions
      const inDocDefs = (docModel && docModel.structure && docModel.structure.definitions ? docModel.structure.definitions : [])
        .filter((d) => sel.toLowerCase().includes(String(d.term || '').toLowerCase()));
      inDocDefs.forEach((d) => {
        glossaryHits.unshift(`• ${d.term} [Defined in PDF Page ${d.pageNumber}]: ${d.definition}`);
      });
      explanatoryNotes = glossaryHits.length > 0
        ? glossaryHits
        : [`Key Terms Extracted from Passage: ${tokens.slice(0, 6).join(', ') || sel}. (No separate glossary definition entry triggered.)`];
    } else if (mode === 'translate') {
      const lang = options.targetLanguage || 'Hindi';
      const pack = OFFLINE_PHRASE_TRANSLATIONS[lang] || OFFLINE_PHRASE_TRANSLATIONS.Spanish;
      const words = sel.split(/(\b)/);
      let hitCount = 0;
      const translatedWords = words.map((w) => {
        const mapped = pack.dict[w.toLowerCase()];
        if (mapped) {
          hitCount += 1;
          return mapped;
        }
        return w;
      });
      explanatoryNotes = [
        `${pack.header} -> ${lang} [Clarifying Translation]:`,
        translatedWords.join(''),
        hitCount === 0
          ? `(Note: Offline dictionary matched ${hitCount} technical keywords; load an optional local ONNX translation model for full neural translation of rare idioms.)`
          : `(Matched ${hitCount} key term(s) offline with 100% numeric & entity preservation.)`,
      ];
    } else {
      // 'revision-points'
      const pts = splitLongParagraphIntoPoints(sel);
      explanatoryNotes = [
        `Short Revision Takeaways [Page ${matchingPage}]:`,
        ...pts.map((p) => `• ${p}`),
      ];
    }

    const formattedText = [
      'DIRECTLY STATED IN PDF',
      ...statedInDocument.map((x) => `• ${x}`),
      '',
      'EXPLANATION & CONTEXT (CLEARLY SEPARATED)',
      ...explanatoryNotes,
    ].join('\n');

    return {
      mode,
      title: `Explain (${mode})`,
      statedInDocument,
      explanatoryNotes,
      formattedText,
    };
  }

  /* ==================== 7. Q&A & ENTITY EXTRACTION ==================== */
  function extractStructuredEntitiesLocal(text) {
    const clean = String(text || '');
    return {
      emails: Array.from(new Set(clean.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [])),
      phones: Array.from(new Set(clean.match(/(?:\+?\d[\d\s\-()]{7,15}\d)/g) || [])).map((p) => p.trim()),
      urls: Array.from(new Set(clean.match(/(?:https?:\/\/|www\.)[^\s,;)]+/gi) || [])),
      amounts: Array.from(new Set(clean.match(/(?:\$|USD|EUR|INR|Rs\.?|£|€)\s?\d[\d,]*(?:\.\d{1,2})?/gi) || [])),
      dates: Array.from(new Set(clean.match(/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/gi) || [])),
    };
  }

  function answerDocumentQuestionOffline(docModel, question, onnxScores = null) {
    const q = String(question || '').trim();
    const sents = docModel && docModel.sentences ? docModel.sentences : [];
    const fullText = sents.map((s) => s.text).join('\n');
    const extracted = extractStructuredEntitiesLocal(fullText);

    if (sents.length === 0) {
      return {
        mode: 'offline-local-nlp',
        answer: 'No readable text found in the PDF yet. Run Offline OCR on scanned pages first.',
        extracted,
        citations: [],
      };
    }

    const scored = scoreSentences(docModel, q, onnxScores)
      .filter((x) => (q ? x.qBoost > 0 || x.onnxSim >= 1.8 : x.score > 1.2))
      .sort((a, b) => b.score - a.score);
    const chosen = [];
    for (const c of scored) {
      if (chosen.length >= 4) break;
      if (!chosen.some((p) => jaccardSimilarity(p.s.text, c.s.text) > 0.65)) chosen.push(c);
    }

    if (chosen.length === 0) {
      return {
        mode: onnxScores ? 'offline-onnx-semantic' : 'offline-local-nlp',
        answer: `No exact match found in the loaded PDF for "${q}". PDFforWORK strictly refuses to invent facts not present in your document.`,
        extracted,
        citations: [],
      };
    }

    const answerLines = chosen.map((c) => `• ${c.s.text} [Page ${c.s.pageNumber}]`);
    return {
      mode: onnxScores ? 'offline-onnx-semantic' : 'offline-local-nlp',
      answer: `Grounded Answer From PDF:\n${answerLines.join('\n')}`,
      extracted,
      citations: chosen.map((c) => ({ pageNumber: c.s.pageNumber, text: c.s.text, yRatio: c.s.yRatio })),
    };
  }

  return {
    DEFAULT_HIGHLIGHT_CATEGORIES,
    buildDocumentModel,
    generateAiNotes,
    generateIntelligentSummary,
    detectAutoHighlights,
    explainTextOffline,
    answerDocumentQuestionOffline,
    extractStructuredEntitiesLocal,
  };
});
