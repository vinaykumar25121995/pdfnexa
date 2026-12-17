/**
 * PDFforWORK Document Conversion Helpers
 * Real structured extraction to Word-compatible .doc, RFC-4180 .csv, .html, and .txt.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PDFForWorkConverters = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Groups raw PDF.js text items on a page into visually ordered lines and cells.
   */
  function groupItemsIntoLines(items) {
    const clean = (items || []).filter((it) => it && it.str && it.str.trim());
    const rows = [];
    for (const it of clean) {
      const tx = it.transform || [12, 0, 0, 12, 0, 0];
      const x = tx[4] || 0;
      const y = tx[5] || 0;
      const h = it.height || Math.abs(tx[3]) || 12;
      let targetRow = rows.find((r) => Math.abs(r.y - y) < Math.max(4, h * 0.45));
      if (!targetRow) {
        targetRow = { y, fontSize: h, cells: [] };
        rows.push(targetRow);
      }
      targetRow.cells.push({ x, str: it.str, width: it.width || 0, fontSize: h });
    }
    rows.sort((a, b) => b.y - a.y);
    rows.forEach((r) => r.cells.sort((a, b) => a.x - b.x));
    return rows;
  }

  function buildWordDocFromPages(title, pagesItems) {
    const sections = pagesItems.map((items, idx) => {
      const rows = groupItemsIntoLines(items);
      const bodyLines = rows.map((row) => {
        const lineText = row.cells.map((c) => c.str).join(' ');
        if (row.fontSize >= 18) return `<h2 style="font-family:Segoe UI,Arial,sans-serif;margin:10px 0 4px;">${escapeHtml(lineText)}</h2>`;
        if (row.fontSize >= 14) return `<h3 style="font-family:Segoe UI,Arial,sans-serif;margin:8px 0 4px;">${escapeHtml(lineText)}</h3>`;
        return `<p style="font-family:Segoe UI,Arial,sans-serif;font-size:11pt;margin:3px 0;">${escapeHtml(lineText)}</p>`;
      }).join('\n');
      return `<div class="page" style="page-break-after:always;">${bodyLines || '<p></p>'}</div>`;
    }).join('\n');

    return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body>${sections}</body>
</html>`;
  }

  function buildCsvFromPages(pagesItems) {
    const csvRows = [];
    pagesItems.forEach((items, pageIndex) => {
      const rows = groupItemsIntoLines(items);
      rows.forEach((row) => {
        const cols = [];
        let buf = '';
        let prevEnd = null;
        for (const cell of row.cells) {
          if (prevEnd !== null && (cell.x - prevEnd) > 16) {
            cols.push(buf.trim());
            buf = cell.str;
          } else {
            buf += (buf ? ' ' : '') + cell.str;
          }
          prevEnd = cell.x + (cell.width || cell.str.length * 5);
        }
        if (buf.trim()) cols.push(buf.trim());
        if (cols.length > 0) {
          const escaped = [String(pageIndex + 1), ...cols].map((v) => `"${String(v).replace(/"/g, '""')}"`);
          csvRows.push(escaped.join(','));
        }
      });
    });
    return csvRows.length > 0 ? ['"Page","Column 1","Column 2","Column 3","Column 4"', ...csvRows].join('\r\n') : '"Page","Text"\r\n"1",""';
  }

  function buildPlainTextFromPages(pagesItems) {
    return pagesItems.map((items, idx) => {
      const rows = groupItemsIntoLines(items);
      const text = rows.map((r) => r.cells.map((c) => c.str).join(' ')).join('\n');
      return `--- Page ${idx + 1} ---\n${text}`;
    }).join('\n\n');
  }

  return {
    groupItemsIntoLines,
    buildWordDocFromPages,
    buildCsvFromPages,
    buildPlainTextFromPages,
  };
});
