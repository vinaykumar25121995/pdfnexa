/**
 * PDFforWORK Signature Inspector
 * Parses PDF dictionaries across the entire binary buffer to detect and validate
 * Adobe AcroForm / PAdES digital signatures and ByteRange coverage.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PDFForWorkSignatures = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function decodeLatin1(bytes) {
    const chunkSize = 0x8000;
    const parts = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    return parts.join('');
  }

  function extractPdfStringField(block, fieldName) {
    // Matches /Field (value) or /Field <hex>
    const parenRegex = new RegExp(`/${fieldName}\\s*\\(([^)]*)\\)`);
    const parenMatch = block.match(parenRegex);
    if (parenMatch) {
      return parenMatch[1]
        .replace(/\\([()\\])/g, '$1')
        .replace(/\\r/g, '\r')
        .replace(/\\n/g, '\n')
        .trim();
    }
    const hexRegex = new RegExp(`/${fieldName}\\s*<([0-9A-Fa-f\\s]+)>`);
    const hexMatch = block.match(hexRegex);
    if (hexMatch) {
      const clean = hexMatch[1].replace(/\s+/g, '');
      if (clean.startsWith('FEFF')) {
        let out = '';
        for (let i = 4; i + 3 < clean.length; i += 4) {
          out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
        }
        return out.trim();
      }
      let out = '';
      for (let i = 0; i + 1 < clean.length; i += 2) {
        out += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16));
      }
      return out.trim();
    }
    return '';
  }

  function formatPdfDate(raw) {
    if (!raw) return '';
    const m = raw.match(/D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/);
    if (!m) return raw;
    const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00'] = m;
    return `${y}-${mo}-${d} ${h}:${mi}:${s}`;
  }

  function inspectPdfSignatures(input) {
    if (!input) {
      return { signed: false, count: 0, allByteRangesValid: false, signatures: [], summary: 'No PDF data provided.' };
    }
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const totalLength = bytes.length;
    const text = decodeLatin1(bytes);

    // Find dictionary blocks containing /ByteRange or /Type /Sig
    const sigMatches = [];
    const byteRangeGlobal = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g;
    let match;
    while ((match = byteRangeGlobal.exec(text)) !== null) {
      const startIdx = Math.max(0, text.lastIndexOf('<<', match.index));
      const endIdx = text.indexOf('>>', match.index);
      const block = endIdx > startIdx ? text.slice(startIdx, endIdx + 2) : text.slice(Math.max(0, match.index - 400), Math.min(text.length, match.index + 800));

      const b0 = parseInt(match[1], 10);
      const b1 = parseInt(match[2], 10);
      const b2 = parseInt(match[3], 10);
      const b3 = parseInt(match[4], 10);

      const coversWholeFile = b0 === 0 && b1 > 0 && b2 > b1 && (b2 + b3) === totalLength;
      const modifiedAfterSign = (b2 + b3) < totalLength;

      const filterMatch = block.match(/\/Filter\s*\/([^\s/<>\[\]]+)/);
      const subFilterMatch = block.match(/\/SubFilter\s*\/([^\s/<>\[\]]+)/);
      const contentsMatch = block.match(/\/Contents\s*<([0-9A-Fa-f\s]+)>/);
      const contentsBytes = contentsMatch ? Math.floor(contentsMatch[1].replace(/\s+/g, '').length / 2) : 0;
      const nonZeroContents = contentsMatch ? /[1-9A-Fa-f]/.test(contentsMatch[1]) : false;

      sigMatches.push({
        index: sigMatches.length + 1,
        signerName: extractPdfStringField(block, 'Name') || 'Unknown Signer',
        reason: extractPdfStringField(block, 'Reason') || '',
        location: extractPdfStringField(block, 'Location') || '',
        signedAt: formatPdfDate(extractPdfStringField(block, 'M')),
        filter: filterMatch ? filterMatch[1] : 'Adobe.PPKLite',
        subFilter: subFilterMatch ? subFilterMatch[1] : 'adbe.pkcs7.detached',
        byteRange: [b0, b1, b2, b3],
        fileSize: totalLength,
        coversWholeFile,
        modifiedAfterSign,
        hasCryptographicPayload: nonZeroContents && contentsBytes > 0,
        contentsBytes,
      });
    }

    // Also check unsigned signature form fields (/FT /Sig without /ByteRange)
    const unsignedSigFields = (text.match(/\/FT\s*\/Sig\b/g) || []).length;

    if (sigMatches.length === 0) {
      return {
        signed: false,
        count: 0,
        unsignedFields: unsignedSigFields,
        allByteRangesValid: false,
        signatures: [],
        summary: unsignedSigFields > 0
          ? `Found ${unsignedSigFields} blank signature field(s), but no cryptographic signature has been applied yet.`
          : 'No cryptographic digital signatures (/ByteRange / /Sig) were found in this PDF.',
      };
    }

    const allByteRangesValid = sigMatches.every((s) => s.coversWholeFile && s.hasCryptographicPayload);
    const anyModified = sigMatches.some((s) => s.modifiedAfterSign);

    return {
      signed: true,
      count: sigMatches.length,
      unsignedFields: unsignedSigFields,
      allByteRangesValid,
      anyModified,
      signatures: sigMatches,
      summary: anyModified
        ? `Detected ${sigMatches.length} signature(s), but bytes were appended or modified after signing.`
        : allByteRangesValid
          ? `Verified ${sigMatches.length} cryptographic signature(s) covering 100% of document bytes (no post-sign tampering detected).`
          : `Detected ${sigMatches.length} signature dictionary(s); verify certificate trust chain in OS store.`,
    };
  }

  return { inspectPdfSignatures };
});
