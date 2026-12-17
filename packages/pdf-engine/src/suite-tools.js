/**
 * PDFforWORK Extended Suite Engine
 * Shared offline-capable engines for ZIP bundles, Split variants (Pages/Size/Bookmarks/Half/Text),
 * Alternate & Mix, Organize, Crop, Resize, Bates Numbering, Create Forms, Flatten, Shapes, Links,
 * PDF Bookmarks (/Outlines), Deskew, Protect (RC4-128), Unlock, Remove Annotations, Repair,
 * Rename, Word (.docx) -> PDF, HTML -> PDF, and PDF -> PowerPoint (.pptx).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('pdf-lib'));
  } else {
    root.PDFForWorkSuite = factory(root.PDFLib);
    root.PDFForWorkSuiteTools = root.PDFForWorkSuite;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PDFLib) {
  const { PDFDocument, PDFName, PDFArray, PDFDict, PDFString, PDFNumber, StandardFonts, rgb, degrees } = PDFLib;

  /* ==================== 1. PURE-JS ZIP (STORE + DEFLATE-RAW READ) ==================== */
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function u16LE(v) {
    return [v & 0xff, (v >>> 8) & 0xff];
  }
  function u32LE(v) {
    return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  }

  function createZipArchive(entries) {
    const enc = new TextEncoder();
    const localParts = [];
    const cdParts = [];
    let offset = 0;

    for (const entry of entries || []) {
      const nameBytes = enc.encode(String(entry.name || 'file.bin').replace(/^\/+/, ''));
      const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data || []);
      const crc = crc32(data);
      const sz = data.length;

      const localHeader = new Uint8Array([
        0x50, 0x4b, 0x03, 0x04,
        20, 0, 0, 0, 0, 0, // version, flags, STORE
        0, 0, 0, 0, // mod time/date
        ...u32LE(crc),
        ...u32LE(sz),
        ...u32LE(sz),
        ...u16LE(nameBytes.length),
        0, 0,
      ]);

      localParts.push(localHeader, nameBytes, data);

      const cdHeader = new Uint8Array([
        0x50, 0x4b, 0x01, 0x02,
        20, 0, 20, 0, 0, 0, 0, 0,
        0, 0, 0, 0,
        ...u32LE(crc),
        ...u32LE(sz),
        ...u32LE(sz),
        ...u16LE(nameBytes.length),
        0, 0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0,
        ...u32LE(offset),
      ]);
      cdParts.push(cdHeader, nameBytes);
      offset += localHeader.length + nameBytes.length + sz;
    }

    let cdSize = 0;
    for (const p of cdParts) cdSize += p.length;
    const count = (entries || []).length;
    const eocd = new Uint8Array([
      0x50, 0x4b, 0x05, 0x06,
      0, 0, 0, 0,
      ...u16LE(count),
      ...u16LE(count),
      ...u32LE(cdSize),
      ...u32LE(offset),
      0, 0,
    ]);

    const total = offset + cdSize + eocd.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const p of [...localParts, ...cdParts, eocd]) {
      out.set(p, pos);
      pos += p.length;
    }
    return out;
  }

  async function inflateDeflateRaw(compressed) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Deflate decompression unavailable in this runtime.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    await writer.write(compressed);
    await writer.close();
    const chunks = [];
    const reader = ds.readable.getReader();
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.length;
      }
    }
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }

  async function readZipEntries(zipInput) {
    const bytes = zipInput instanceof Uint8Array ? zipInput : new Uint8Array(zipInput);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const dec = new TextDecoder();
    const files = new Map();

    // Locate Central Directory via EOCD signature 0x06054b50 from tail
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) {
      throw new Error('Not a valid ZIP / DOCX archive.');
    }
    const totalEntries = view.getUint16(eocdOffset + 10, true);
    let cdPos = view.getUint32(eocdOffset + 16, true);

    for (let i = 0; i < totalEntries && cdPos + 46 <= bytes.length; i += 1) {
      if (view.getUint32(cdPos, true) !== 0x02014b50) break;
      const method = view.getUint16(cdPos + 10, true);
      const compSize = view.getUint32(cdPos + 20, true);
      const nameLen = view.getUint16(cdPos + 28, true);
      const extraLen = view.getUint16(cdPos + 30, true);
      const commentLen = view.getUint16(cdPos + 32, true);
      const localHeaderOffset = view.getUint32(cdPos + 42, true);
      const name = dec.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
      cdPos += 46 + nameLen + extraLen + commentLen;

      if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;
      const lNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

      if (!name.endsWith('/')) {
        if (method === 0) {
          files.set(name, new Uint8Array(rawSlice));
        } else if (method === 8) {
          files.set(name, await inflateDeflateRaw(rawSlice));
        }
      }
    }
    return files;
  }

  /* ==================== 2. PURE-JS MD5 + RC4 + PDF 1.4 ENCRYPTION ==================== */
  function md5Bytes(input) {
    const msg = input instanceof Uint8Array ? input : new Uint8Array(input);
    const bitLen = msg.length * 8;
    const padLen = ((56 - ((msg.length + 1) % 64)) + 64) % 64;
    const buf = new Uint8Array(msg.length + 1 + padLen + 8);
    buf.set(msg, 0);
    buf[msg.length] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(buf.length - 8, bitLen >>> 0, true);
    dv.setUint32(buf.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

    const S = [
      7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
      5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
      4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
      6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const K = new Uint32Array(64);
    for (let i = 0; i < 64; i += 1) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;

    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    for (let chunk = 0; chunk < buf.length; chunk += 64) {
      const M = new Uint32Array(16);
      for (let j = 0; j < 16; j += 1) M[j] = dv.getUint32(chunk + j * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i += 1) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        F = (F + A + K[i] + M[g]) >>> 0;
        A = D;
        D = C;
        C = B;
        B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) >>> 0;
      }
      a0 = (a0 + A) >>> 0;
      b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0;
      d0 = (d0 + D) >>> 0;
    }
    const out = new Uint8Array(16);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, a0, true);
    outView.setUint32(4, b0, true);
    outView.setUint32(8, c0, true);
    outView.setUint32(12, d0, true);
    return out;
  }

  function rc4(key, data) {
    const S = new Uint8Array(256);
    for (let i = 0; i < 256; i += 1) S[i] = i;
    let j = 0;
    for (let i = 0; i < 256; i += 1) {
      j = (j + S[i] + key[i % key.length]) & 0xff;
      const tmp = S[i]; S[i] = S[j]; S[j] = tmp;
    }
    const out = new Uint8Array(data.length);
    let i = 0; j = 0;
    for (let k = 0; k < data.length; k += 1) {
      i = (i + 1) & 0xff;
      j = (j + S[i]) & 0xff;
      const tmp = S[i]; S[i] = S[j]; S[j] = tmp;
      out[k] = data[k] ^ S[(S[i] + S[j]) & 0xff];
    }
    return out;
  }

  const PDF_PAD = new Uint8Array([
    0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
    0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
  ]);

  function padPdfPassword(pwd) {
    const raw = new TextEncoder().encode(String(pwd || ''));
    const out = new Uint8Array(32);
    const take = Math.min(32, raw.length);
    out.set(raw.subarray(0, take), 0);
    if (take < 32) out.set(PDF_PAD.subarray(0, 32 - take), take);
    return out;
  }

  function toHexUpper(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function parseHexBytes(hexStr) {
    const clean = String(hexStr || '').replace(/\s+/g, '');
    const padded = clean.length % 2 ? clean + '0' : clean;
    const out = new Uint8Array(padded.length / 2);
    for (let i = 0; i < out.length; i += 1) {
      out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
    }
    return out;
  }

  function decodePdfLiteralStringBytes(rawLatin1) {
    const bytes = [];
    for (let i = 0; i < rawLatin1.length; i += 1) {
      const ch = rawLatin1.charCodeAt(i);
      if (ch === 0x5c && i + 1 < rawLatin1.length) {
        const nxt = rawLatin1[i + 1];
        if (nxt === 'n') { bytes.push(10); i += 1; }
        else if (nxt === 'r') { bytes.push(13); i += 1; }
        else if (nxt === 't') { bytes.push(9); i += 1; }
        else if (nxt === 'b') { bytes.push(8); i += 1; }
        else if (nxt === 'f') { bytes.push(12); i += 1; }
        else if (nxt >= '0' && nxt <= '7') {
          let oct = nxt;
          if (i + 2 < rawLatin1.length && rawLatin1[i + 2] >= '0' && rawLatin1[i + 2] <= '7') {
            oct += rawLatin1[i + 2]; i += 1;
            if (i + 2 < rawLatin1.length && rawLatin1[i + 2] >= '0' && rawLatin1[i + 2] <= '7') {
              oct += rawLatin1[i + 2]; i += 1;
            }
          }
          bytes.push(parseInt(oct, 8) & 0xff);
          i += 1;
        } else {
          bytes.push(rawLatin1.charCodeAt(i + 1) & 0xff);
          i += 1;
        }
      } else {
        bytes.push(ch & 0xff);
      }
    }
    return new Uint8Array(bytes);
  }

  function encryptPdfDictStrings(dictSliceBytes, objKey) {
    const chunks = [];
    let i = 0;
    while (i < dictSliceBytes.length) {
      const b = dictSliceBytes[i];
      if (b === 0x28) {
        // Literal string (...) tracking balanced parens and backslash escapes
        let j = i + 1;
        let depth = 1;
        while (j < dictSliceBytes.length && depth > 0) {
          if (dictSliceBytes[j] === 0x5c) {
            j += 2;
            continue;
          }
          if (dictSliceBytes[j] === 0x28) depth += 1;
          else if (dictSliceBytes[j] === 0x29) depth -= 1;
          j += 1;
        }
        const innerBytes = dictSliceBytes.subarray(i + 1, j - 1);
        let rawStr = '';
        for (let k = 0; k < innerBytes.length; k += 1) rawStr += String.fromCharCode(innerBytes[k]);
        const plain = decodePdfLiteralStringBytes(rawStr);
        const enc = rc4(objKey, plain);
        chunks.push(new Uint8Array([0x3c]));
        for (const byteVal of enc) {
          const hex = byteVal.toString(16).padStart(2, '0').toUpperCase();
          chunks.push(new Uint8Array([hex.charCodeAt(0), hex.charCodeAt(1)]));
        }
        chunks.push(new Uint8Array([0x3e]));
        i = j;
        continue;
      }
      if (b === 0x3c && dictSliceBytes[i + 1] !== 0x3c) {
        // Hex string <...> (not '<<')
        let j = i + 1;
        while (j < dictSliceBytes.length && dictSliceBytes[j] !== 0x3e) j += 1;
        let hexStr = '';
        for (let k = i + 1; k < j; k += 1) hexStr += String.fromCharCode(dictSliceBytes[k]);
        const plain = parseHexBytes(hexStr);
        const enc = rc4(objKey, plain);
        const hexOut = `<${toHexUpper(enc)}>`;
        const outBytes = new Uint8Array(hexOut.length);
        for (let k = 0; k < hexOut.length; k += 1) outBytes[k] = hexOut.charCodeAt(k);
        chunks.push(outBytes);
        i = j + 1;
        continue;
      }
      if (b === 0x3c && dictSliceBytes[i + 1] === 0x3c) {
        chunks.push(dictSliceBytes.subarray(i, i + 2));
        i += 2;
        continue;
      }
      chunks.push(dictSliceBytes.subarray(i, i + 1));
      i += 1;
    }
    let total = 0;
    for (const c of chunks) total += c.length;
    const merged = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      merged.set(c, pos);
      pos += c.length;
    }
    return merged;
  }

  /**
   * Applies genuine PDF 1.4 Standard RC4-128 password encryption (/V 2 /R 3 /Length 128).
   */
  async function protectPdfWithPassword(sourceBytes, opts = {}) {
    const userPwd = String(opts.userPassword || '');
    const ownerPwd = String(opts.ownerPassword || userPwd || 'pdfforwork-owner');
    const allowPrint = opts.allowPrint !== false;
    const allowModify = Boolean(opts.allowModify);
    const allowCopy = opts.allowCopy !== false;
    const allowAnnot = opts.allowAnnotate !== false;

    const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const raw = await pdfDoc.save({ useObjectStreams: false });
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);

    // Permissions bitmask P per PDF Spec 1.7 Table 22 (signed 32-bit int, bits 1-2 = 0, bit 7..8 = 1 -> base -3904)
    let perms = -3904; // bits 7-32 high baseline with bits 3,4,5,6 zeroed
    if (allowPrint) perms |= 4 | 2048;
    if (allowModify) perms |= 8;
    if (allowCopy) perms |= 16;
    if (allowAnnot) perms |= 32;

    const docId = md5Bytes(new TextEncoder().encode(`pdfforwork-${Date.now()}-${bytes.length}`));

    // Algorithm 3.3: Compute Owner /O entry (R=3 -> 50 MD5 rounds)
    const oPad = padPdfPassword(ownerPwd);
    let oDigest = md5Bytes(oPad);
    for (let i = 0; i < 50; i += 1) oDigest = md5Bytes(oDigest);
    let oVal = padPdfPassword(userPwd);
    for (let i = 0; i < 20; i += 1) {
      const k = oDigest.slice(0, 16).map((b) => b ^ i);
      oVal = rc4(k, oVal);
    }

    // Algorithm 3.2: Compute File Encryption Key (R=3 -> 16 bytes)
    const uPad = padPdfPassword(userPwd);
    const pBuf = new Uint8Array(4);
    new DataView(pBuf.buffer).setInt32(0, perms, true);
    const seed = new Uint8Array(32 + 32 + 4 + docId.length);
    seed.set(uPad, 0);
    seed.set(oVal, 32);
    seed.set(pBuf, 64);
    seed.set(docId, 68);
    let fileKey = md5Bytes(seed);
    for (let i = 0; i < 50; i += 1) fileKey = md5Bytes(fileKey.subarray(0, 16));

    // Algorithm 3.5: Compute User /U entry (R=3)
    const uSeed = new Uint8Array(32 + docId.length);
    uSeed.set(PDF_PAD, 0);
    uSeed.set(docId, 32);
    let uHash = md5Bytes(uSeed);
    for (let i = 0; i < 20; i += 1) {
      const k = fileKey.slice(0, 16).map((b) => b ^ i);
      uHash = rc4(k, uHash);
    }
    const uVal = new Uint8Array(32);
    uVal.set(uHash, 0);
    uVal.set(docId, 16);

    // Parse indirect objects from unencrypted PDF
    let latin = '';
    for (let i = 0; i < bytes.length; i += 1) latin += String.fromCharCode(bytes[i]);
    const trailerIdx = latin.lastIndexOf('\ntrailer');
    const rootMatch = latin.slice(trailerIdx).match(/\/Root\s+(\d+\s+\d+\s+R)/);
    const infoMatch = latin.slice(trailerIdx).match(/\/Info\s+(\d+\s+\d+\s+R)/);
    const objRegex = /(?:^|\r?\n)(\d+)\s+(\d+)\s+obj\r?\n/g;
    const objHeaders = [];
    let m;
    while ((m = objRegex.exec(latin)) !== null && m.index < trailerIdx) {
      objHeaders.push({
        num: Number(m[1]),
        gen: Number(m[2]),
        headerStart: m.index + (latin[m.index] === '\n' ? 1 : latin[m.index] === '\r' ? 2 : 0),
        bodyStart: m.index + m[0].length,
      });
    }

    const encParts = [];
    const headerStr = '%PDF-1.7\n%\xFF\xFF\xFF\xFF\n\n';
    const headerArr = new Uint8Array(headerStr.length);
    for (let i = 0; i < headerStr.length; i += 1) headerArr[i] = headerStr.charCodeAt(i);
    encParts.push(headerArr);

    let cursor = headerArr.length;
    const offsets = new Map();
    let maxObjNum = 0;

    const strToLatinBytes = (s) => {
      const arr = new Uint8Array(s.length);
      for (let k = 0; k < s.length; k += 1) arr[k] = s.charCodeAt(k) & 0xff;
      return arr;
    };

    for (let idx = 0; idx < objHeaders.length; idx += 1) {
      const h = objHeaders[idx];
      if (h.num > maxObjNum) maxObjNum = h.num;
      const endObjIdx = latin.indexOf('endobj', h.bodyStart);
      if (endObjIdx < 0) continue;

      offsets.set(h.num, cursor);
      const bodyRaw = bytes.subarray(h.bodyStart, endObjIdx);
      const keyIn = new Uint8Array(21);
      keyIn.set(fileKey, 0);
      keyIn[16] = h.num & 0xff;
      keyIn[17] = (h.num >>> 8) & 0xff;
      keyIn[18] = (h.num >>> 16) & 0xff;
      keyIn[19] = h.gen & 0xff;
      keyIn[20] = (h.gen >>> 8) & 0xff;
      const objKey = md5Bytes(keyIn);

      let bodyStr = latin.slice(h.bodyStart, endObjIdx);
      const streamTokenIdx = bodyStr.indexOf('\nstream\n');
      const streamTokenCrIdx = bodyStr.indexOf('\r\nstream\r\n');
      const streamMarker =
        streamTokenCrIdx >= 0 ? { idx: streamTokenCrIdx + 2, markerLen: 8 } :
        streamTokenIdx >= 0 ? { idx: streamTokenIdx + 1, markerLen: 7 } : null;

      let transformedBody;
      if (streamMarker) {
        const endStreamPos = bodyStr.lastIndexOf('endstream');
        const dictPart = bodyRaw.subarray(0, streamMarker.idx);
        const encDict = encryptPdfDictStrings(dictPart, objKey);
        let sStart = streamMarker.idx + streamMarker.markerLen;
        let sEnd = endStreamPos;
        if (sEnd > sStart && bodyRaw[sEnd - 1] === 0x0a) sEnd -= 1;
        if (sEnd > sStart && bodyRaw[sEnd - 1] === 0x0d) sEnd -= 1;
        const encStream = rc4(objKey, bodyRaw.subarray(sStart, sEnd));
        const openStream = strToLatinBytes('stream\n');
        const closeStream = strToLatinBytes('\nendstream\n');
        transformedBody = new Uint8Array(encDict.length + openStream.length + encStream.length + closeStream.length);
        let p = 0;
        transformedBody.set(encDict, p); p += encDict.length;
        transformedBody.set(openStream, p); p += openStream.length;
        transformedBody.set(encStream, p); p += encStream.length;
        transformedBody.set(closeStream, p);
      } else {
        transformedBody = encryptPdfDictStrings(bodyRaw, objKey);
      }

      const objOpen = strToLatinBytes(`${h.num} ${h.gen} obj\n`);
      const objClose = strToLatinBytes(bodyStr.endsWith('\n') ? 'endobj\n\n' : '\nendobj\n\n');
      encParts.push(objOpen, transformedBody, objClose);
      cursor += objOpen.length + transformedBody.length + objClose.length;
    }

    const encryptObjNum = maxObjNum + 1;
    offsets.set(encryptObjNum, cursor);
    const encDictObj = strToLatinBytes(
      `${encryptObjNum} 0 obj\n<<\n/Filter /Standard\n/V 2\n/R 3\n/Length 128\n/P ${perms}\n/O <${toHexUpper(oVal)}>\n/U <${toHexUpper(uVal)}>\n>>\nendobj\n\n`,
    );
    encParts.push(encDictObj);
    cursor += encDictObj.length;

    const xrefOffset = cursor;
    const size = encryptObjNum + 1;
    let xrefStr = `xref\n0 ${size}\n0000000000 65535 f \n`;
    for (let id = 1; id < size; id += 1) {
      const off = offsets.get(id) ?? 0;
      const flag = offsets.has(id) ? 'n' : 'f';
      xrefStr += `${String(off).padStart(10, '0')} 00000 ${flag} \n`;
    }
    const idHex = toHexUpper(docId);
    const trailerStr = `\ntrailer\n<<\n/Size ${size}\n/Root ${rootMatch ? rootMatch[1] : '2 0 R'}\n${infoMatch ? `/Info ${infoMatch[1]}\n` : ''}/Encrypt ${encryptObjNum} 0 R\n/ID [<${idHex}> <${idHex}>]\n>>\n\nstartxref\n${xrefOffset}\n%%EOF\n`;
    encParts.push(strToLatinBytes(xrefStr + trailerStr));

    const totalLen = encParts.reduce((a, b) => a + b.length, 0);
    const finalBytes = new Uint8Array(totalLen);
    let pos = 0;
    for (const part of encParts) {
      finalBytes.set(part, pos);
      pos += part.length;
    }
    return finalBytes;
  }

  /* ==================== 3. SPLIT, MIX, ORGANIZE, CROP, RESIZE, BATES ==================== */
  function parsePageRangesSpec(specText, totalPages) {
    const clean = String(specText || '').trim();
    if (!clean) return [];
    const everyMatch = clean.match(/^every\s*:?\s*(\d+)$/i);
    if (everyMatch) {
      const n = Math.max(1, parseInt(everyMatch[1], 10));
      const groups = [];
      for (let i = 1; i <= totalPages; i += n) {
        const g = [];
        for (let k = i; k < Math.min(totalPages + 1, i + n); k += 1) g.push(k);
        groups.push(g);
      }
      return groups;
    }
    const chunks = clean.split(',').map((s) => s.trim()).filter(Boolean);
    const groups = [];
    for (const ch of chunks) {
      const r = ch.match(/^(\d+)\s*-\s*(\d+)$/);
      if (r) {
        const a = Math.max(1, Math.min(totalPages, parseInt(r[1], 10)));
        const b = Math.max(1, Math.min(totalPages, parseInt(r[2], 10)));
        const lo = Math.min(a, b), hi = Math.max(a, b);
        const arr = [];
        for (let p = lo; p <= hi; p += 1) arr.push(p);
        if (arr.length > 0) groups.push(arr);
      } else {
        const p = parseInt(ch, 10);
        if (p >= 1 && p <= totalPages) groups.push([p]);
      }
    }
    return groups;
  }

  async function splitPdfByRanges(sourceBytes, specText, baseName = 'Document') {
    const src = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const total = src.getPageCount();
    const groups = parsePageRangesSpec(specText, total);
    const effective = groups.length > 0 ? groups : Array.from({ length: total }, (_, i) => [i + 1]);
    const out = [];
    for (let i = 0; i < effective.length; i += 1) {
      const doc = await PDFDocument.create();
      const copied = await doc.copyPages(src, effective[i].map((p) => p - 1));
      copied.forEach((p) => doc.addPage(p));
      out.push({ name: `${baseName}_part_${i + 1}.pdf`, data: await doc.save() });
    }
    return out;
  }

  async function splitPdfBySize(sourceBytes, maxBytes, baseName = 'Document') {
    const src = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const total = src.getPageCount();
    const out = [];
    let currentPages = [];

    for (let i = 0; i < total; i += 1) {
      const candidate = [...currentPages, i];
      const testDoc = await PDFDocument.create();
      (await testDoc.copyPages(src, candidate)).forEach((p) => testDoc.addPage(p));
      const testBytes = await testDoc.save();
      if (testBytes.length > maxBytes && currentPages.length > 0) {
        const flushDoc = await PDFDocument.create();
        (await flushDoc.copyPages(src, currentPages)).forEach((p) => flushDoc.addPage(p));
        out.push({ name: `${baseName}_size_part_${out.length + 1}.pdf`, data: await flushDoc.save() });
        currentPages = [i];
      } else {
        currentPages = candidate;
      }
    }
    if (currentPages.length > 0) {
      const lastDoc = await PDFDocument.create();
      (await lastDoc.copyPages(src, currentPages)).forEach((p) => lastDoc.addPage(p));
      out.push({ name: `${baseName}_size_part_${out.length + 1}.pdf`, data: await lastDoc.save() });
    }
    return out;
  }

  async function splitPdfByBookmarks(sourceBytes, bookmarks, baseName = 'Document') {
    const src = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const total = src.getPageCount();
    const sorted = [...(bookmarks || [])]
      .filter((b) => b && Number(b.pageNumber) >= 1 && Number(b.pageNumber) <= total)
      .sort((a, b) => Number(a.pageNumber) - Number(b.pageNumber));
    const uniqueStarts = [];
    for (const b of sorted) {
      if (!uniqueStarts.some((u) => u.pageNumber === Number(b.pageNumber))) {
        uniqueStarts.push({ title: String(b.title || `Chapter_${b.pageNumber}`), pageNumber: Number(b.pageNumber) });
      }
    }
    if (uniqueStarts.length === 0) {
      uniqueStarts.push({ title: 'Document', pageNumber: 1 });
    }
    if (uniqueStarts[0].pageNumber > 1) {
      uniqueStarts.unshift({ title: 'Front_Matter', pageNumber: 1 });
    }
    const out = [];
    for (let i = 0; i < uniqueStarts.length; i += 1) {
      const start = uniqueStarts[i].pageNumber;
      const end = i + 1 < uniqueStarts.length ? uniqueStarts[i + 1].pageNumber - 1 : total;
      if (end < start) continue;
      const idxList = [];
      for (let p = start; p <= end; p += 1) idxList.push(p - 1);
      const doc = await PDFDocument.create();
      (await doc.copyPages(src, idxList)).forEach((p) => doc.addPage(p));
      const safeTitle = uniqueStarts[i].title.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 40) || `Section_${i + 1}`;
      out.push({ name: `${String(i + 1).padStart(2, '0')}_${safeTitle}.pdf`, data: await doc.save() });
    }
    return out;
  }

  async function splitPdfInHalf(sourceBytes, direction = 'vertical') {
    const src = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const outDoc = await PDFDocument.create();
    const pages = src.getPages();

    for (const page of pages) {
      const { width, height } = page.getSize();
      if (direction === 'horizontal') {
        const topBox = { left: 0, right: width, bottom: height / 2, top: height };
        const botBox = { left: 0, right: width, bottom: 0, top: height / 2 };
        const topEmb = await outDoc.embedPage(page, topBox);
        const botEmb = await outDoc.embedPage(page, botBox);
        const p1 = outDoc.addPage([width, height / 2]);
        p1.drawPage(topEmb, { x: 0, y: 0, width, height: height / 2 });
        const p2 = outDoc.addPage([width, height / 2]);
        p2.drawPage(botEmb, { x: 0, y: 0, width, height: height / 2 });
      } else {
        const leftBox = { left: 0, right: width / 2, bottom: 0, top: height };
        const rightBox = { left: width / 2, right: width, bottom: 0, top: height };
        const leftEmb = await outDoc.embedPage(page, leftBox);
        const rightEmb = await outDoc.embedPage(page, rightBox);
        const p1 = outDoc.addPage([width / 2, height]);
        p1.drawPage(leftEmb, { x: 0, y: 0, width: width / 2, height });
        const p2 = outDoc.addPage([width / 2, height]);
        p2.drawPage(rightEmb, { x: 0, y: 0, width: width / 2, height });
      }
    }
    return await outDoc.save();
  }

  async function splitPdfByTextChange(sourceBytes, pagesTexts, opts = {}, baseName = 'Document') {
    const src = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const total = src.getPageCount();
    const mode = opts.mode || 'line-change';
    const keyword = String(opts.keyword || '').trim().toLowerCase();
    const chunks = [];
    let current = [];
    let prevKey = null;

    for (let i = 0; i < total; i += 1) {
      const txt = String((pagesTexts && pagesTexts[i]) || '').trim();
      const firstLine = txt.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || `Page_${i + 1}`;
      let shouldSplit = false;

      if (mode === 'keyword' && keyword) {
        if (i > 0 && txt.toLowerCase().includes(keyword)) {
          shouldSplit = true;
        }
      } else {
        if (i > 0 && firstLine !== prevKey) {
          shouldSplit = true;
        }
        prevKey = firstLine;
      }

      if (shouldSplit && current.length > 0) {
        chunks.push(current);
        current = [i];
      } else {
        current.push(i);
      }
    }
    if (current.length > 0) chunks.push(current);

    const out = [];
    for (let c = 0; c < chunks.length; c += 1) {
      const d = await PDFDocument.create();
      (await d.copyPages(src, chunks[c])).forEach((p) => d.addPage(p));
      out.push({ name: `${baseName}_text_part_${c + 1}.pdf`, data: await d.save() });
    }
    return out;
  }

  async function alternateAndMixPdfs(pdfBuffers, reverseSecond = false) {
    if (!Array.isArray(pdfBuffers) || pdfBuffers.length === 0) throw new Error('Select at least 2 PDFs.');
    const loadedDocs = [];
    for (const buf of pdfBuffers) {
      loadedDocs.push(await PDFDocument.load(buf, { ignoreEncryption: true }));
    }
    const pageOrders = loadedDocs.map((doc, idx) => {
      const indices = doc.getPageIndices();
      return idx === 1 && reverseSecond ? [...indices].reverse() : indices;
    });
    const maxPages = Math.max(...pageOrders.map((arr) => arr.length));
    const merged = await PDFDocument.create();

    for (let p = 0; p < maxPages; p += 1) {
      for (let d = 0; d < loadedDocs.length; d += 1) {
        if (p < pageOrders[d].length) {
          const [copied] = await merged.copyPages(loadedDocs[d], [pageOrders[d][p]]);
          merged.addPage(copied);
        }
      }
    }
    return await merged.save();
  }

  async function reorderAndModifyPdf(sourceBytes, pagePlan) {
    const src = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const out = await PDFDocument.create();
    const valid = (pagePlan || []).filter((item) => item && item.sourcePageIndex >= 0 && item.sourcePageIndex < src.getPageCount());
    const copied = await out.copyPages(src, valid.map((v) => v.sourcePageIndex));
    copied.forEach((page, i) => {
      const rot = valid[i].rotationDeg || 0;
      if (rot) {
        const cur = page.getRotation().angle || 0;
        page.setRotation(degrees((cur + rot) % 360));
      }
      out.addPage(page);
    });
    return await out.save();
  }

  async function cropPdfPages(sourceBytes, marginsPt = { top: 24, right: 24, bottom: 24, left: 24 }, targetPages = null) {
    const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    const top = Math.max(0, Number(marginsPt.top || 0));
    const right = Math.max(0, Number(marginsPt.right || 0));
    const bottom = Math.max(0, Number(marginsPt.bottom || 0));
    const left = Math.max(0, Number(marginsPt.left || 0));

    pages.forEach((page, idx) => {
      if (Array.isArray(targetPages) && targetPages.length > 0 && !targetPages.includes(idx + 1)) return;
      const { width, height } = page.getSize();
      const newW = Math.max(60, width - left - right);
      const newH = Math.max(60, height - top - bottom);
      page.setCropBox(left, bottom, newW, newH);
      page.setMediaBox(left, bottom, newW, newH);
    });
    return await pdfDoc.save();
  }

  const PAGE_SIZE_PRESETS = {
    A4: [595.28, 841.89],
    Letter: [612, 792],
    Legal: [612, 1008],
    A3: [841.89, 1190.55],
    A5: [419.53, 595.28],
  };

  async function resizePdfPages(sourceBytes, opts = {}) {
    const preset = PAGE_SIZE_PRESETS[opts.preset || 'A4'];
    const targetW = Math.max(100, Number(opts.width || (preset ? preset[0] : 595.28)));
    const targetH = Math.max(100, Number(opts.height || (preset ? preset[1] : 841.89)));
    const marginPt = Math.max(0, Number(opts.marginPt || 0));

    const src = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const out = await PDFDocument.create();
    const srcPages = src.getPages();

    for (const sPage of srcPages) {
      const { width: sw, height: sh } = sPage.getSize();
      const emb = await out.embedPage(sPage);
      const page = out.addPage([targetW, targetH]);
      const availW = Math.max(20, targetW - marginPt * 2);
      const availH = Math.max(20, targetH - marginPt * 2);
      const scale = Math.min(availW / Math.max(1, sw), availH / Math.max(1, sh));
      const drawW = sw * scale;
      const drawH = sh * scale;
      page.drawPage(emb, {
        x: (targetW - drawW) / 2,
        y: (targetH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
    return await out.save();
  }

  async function applyBatesNumbering(sourceBytes, opts = {}) {
    const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const prefix = String(opts.prefix ?? 'DOC-');
    const suffix = String(opts.suffix ?? '');
    const startNumber = Math.max(1, Number(opts.startNumber || 1));
    const digits = Math.max(3, Math.min(10, Number(opts.digits || 6)));
    const fontSize = Math.max(7, Number(opts.fontSize || 10));
    const pos = opts.position || 'bottom-right';
    const pages = pdfDoc.getPages();

    pages.forEach((page, i) => {
      const { width, height } = page.getSize();
      const numStr = String(startNumber + i).padStart(digits, '0');
      const label = `${prefix}${numStr}${suffix}`;
      const textW = font.widthOfTextAtSize(label, fontSize);
      let x = width - textW - 24;
      let y = 18;
      if (pos === 'bottom-left') x = 24;
      else if (pos === 'bottom-center') x = (width - textW) / 2;
      else if (pos === 'top-left') { x = 24; y = height - 24; }
      else if (pos === 'top-right') { x = width - textW - 24; y = height - 24; }
      page.drawText(label, { x, y, size: fontSize, font, color: rgb(0.12, 0.16, 0.25) });
    });

    return {
      bytes: await pdfDoc.save(),
      nextStartNumber: startNumber + pages.length,
    };
  }

  /* ==================== 4. FORMS, LINKS, SHAPES, OUTLINES, FLATTEN, ANNOTS, REPAIR ==================== */
  function attachLinkAnnotation(pdfDoc, page, rect, url) {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) return;
    const actionDict = pdfDoc.context.obj({
      Type: PDFName.of('Action'),
      S: PDFName.of('URI'),
      URI: PDFString.of(cleanUrl),
    });
    const linkDict = pdfDoc.context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Link'),
      Rect: [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h],
      Border: [0, 0, 1],
      C: [0.15, 0.39, 0.92],
      A: actionDict,
    });
    const linkRef = pdfDoc.context.register(linkDict);
    let annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annots) {
      annots = pdfDoc.context.obj([]);
      page.node.set(PDFName.of('Annots'), annots);
    }
    annots.push(linkRef);
  }

  function writePdfBookmarksOutlines(pdfDoc, bookmarks) {
    const valid = (bookmarks || []).filter((b) => b && b.title && b.pageNumber >= 1 && b.pageNumber <= pdfDoc.getPageCount());
    if (valid.length === 0) return;
    const pages = pdfDoc.getPages();
    const outlinesDict = pdfDoc.context.obj({
      Type: PDFName.of('Outlines'),
      Count: PDFNumber.of(valid.length),
    });
    const outlinesRef = pdfDoc.context.register(outlinesDict);
    const refs = valid.map((b) => {
      const targetPage = pages[b.pageNumber - 1];
      const { height } = targetPage.getSize();
      const dest = pdfDoc.context.obj([targetPage.ref, PDFName.of('XYZ'), 0, height, null]);
      const itemDict = pdfDoc.context.obj({
        Title: PDFString.of(String(b.title)),
        Parent: outlinesRef,
        Dest: dest,
      });
      return pdfDoc.context.register(itemDict);
    });
    for (let i = 0; i < refs.length; i += 1) {
      const dict = pdfDoc.context.lookup(refs[i], PDFDict);
      if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1]);
      if (i + 1 < refs.length) dict.set(PDFName.of('Next'), refs[i + 1]);
    }
    outlinesDict.set(PDFName.of('First'), refs[0]);
    outlinesDict.set(PDFName.of('Last'), refs[refs.length - 1]);
    pdfDoc.catalog.set(PDFName.of('Outlines'), outlinesRef);
  }

  function parseHexRgb(hex = '#2563eb') {
    const c = String(hex || '#2563eb').replace('#', '');
    if (c.length !== 6) return [0.15, 0.39, 0.92];
    return [parseInt(c.slice(0, 2), 16) / 255, parseInt(c.slice(2, 4), 16) / 255, parseInt(c.slice(4, 6), 16) / 255];
  }

  async function applyExtendedPdfOperations(sourceBytes, ops = {}) {
    const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const pages = pdfDoc.getPages();

    // 1. Remove native PDF annotations if requested
    if (ops.removeAllAnnotations) {
      for (const page of pages) {
        page.node.delete(PDFName.of('Annots'));
      }
    }

    // 2. Vector Shapes (rect, circle, line, arrow)
    for (const sh of ops.shapes || []) {
      const page = pages[(sh.pageNumber || 1) - 1];
      if (!page) continue;
      const { width, height } = page.getSize();
      const x = (sh.xRatio || 0) * width;
      const w = Math.max(8, (sh.widthRatio || 0.16) * width);
      const h = Math.max(8, (sh.heightRatio || 0.08) * height);
      const y = height - (sh.yRatio || 0) * height - h;
      const [sr, sg, sb] = parseHexRgb(sh.strokeColor || '#2563eb');
      const bw = Math.max(1, sh.strokeWidth || 2);

      if (sh.kind === 'circle') {
        page.drawEllipse({
          x: x + w / 2,
          y: y + h / 2,
          xScale: w / 2,
          yScale: h / 2,
          borderColor: rgb(sr, sg, sb),
          borderWidth: bw,
          ...(sh.fillColor ? { color: rgb(...parseHexRgb(sh.fillColor)), opacity: sh.fillOpacity ?? 0.2 } : {}),
        });
      } else if (sh.kind === 'line' || sh.kind === 'arrow') {
        const yMid = y + h / 2;
        page.drawLine({
          start: { x, y: yMid },
          end: { x: x + w, y: yMid },
          thickness: bw,
          color: rgb(sr, sg, sb),
        });
        if (sh.kind === 'arrow') {
          const head = Math.min(14, Math.max(7, w * 0.15));
          page.drawLine({ start: { x: x + w - head, y: yMid + head * 0.55 }, end: { x: x + w, y: yMid }, thickness: bw, color: rgb(sr, sg, sb) });
          page.drawLine({ start: { x: x + w - head, y: yMid - head * 0.55 }, end: { x: x + w, y: yMid }, thickness: bw, color: rgb(sr, sg, sb) });
        }
      } else {
        page.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          borderColor: rgb(sr, sg, sb),
          borderWidth: bw,
          ...(sh.fillColor ? { color: rgb(...parseHexRgb(sh.fillColor)), opacity: sh.fillOpacity ?? 0.2 } : {}),
        });
      }
    }

    // 3. Clickable URI Link Annotations
    for (const lnk of ops.links || []) {
      const page = pages[(lnk.pageNumber || 1) - 1];
      if (!page) continue;
      const { width, height } = page.getSize();
      const x = (lnk.xRatio || 0) * width;
      const w = Math.max(24, (lnk.widthRatio || 0.22) * width);
      const h = Math.max(14, (lnk.heightRatio || 0.035) * height);
      const y = height - (lnk.yRatio || 0) * height - h;
      attachLinkAnnotation(pdfDoc, page, { x, y, w, h }, lnk.url);
    }

    // 4. Create Fillable AcroForm Fields
    if (Array.isArray(ops.formFields) && ops.formFields.length > 0) {
      const form = pdfDoc.getForm();
      for (let i = 0; i < ops.formFields.length; i += 1) {
        const ff = ops.formFields[i];
        const page = pages[(ff.pageNumber || 1) - 1];
        if (!page) continue;
        const { width, height } = page.getSize();
        const x = (ff.xRatio || 0.1) * width;
        const w = Math.max(20, (ff.widthRatio || 0.25) * width);
        const h = Math.max(16, (ff.heightRatio || 0.036) * height);
        const y = height - (ff.yRatio || 0.2) * height - h;
        const name = String(ff.name || `field_${i + 1}_${Date.now()}`);

        if (ff.type === 'checkbox') {
          const cb = form.createCheckBox(name);
          const sz = Math.min(w, h, 24);
          cb.addToPage(page, { x, y, width: sz, height: sz });
          if (ff.checked) cb.check();
        } else if (ff.type === 'dropdown') {
          const dd = form.createDropdown(name);
          const choices = Array.isArray(ff.options) && ff.options.length > 0 ? ff.options : ['Option A', 'Option B', 'Option C'];
          dd.addOptions(choices);
          dd.select(ff.value || choices[0]);
          dd.addToPage(page, { x, y, width: w, height: h });
        } else {
          const tf = form.createTextField(name);
          if (ff.value) tf.setText(String(ff.value));
          tf.addToPage(page, { x, y, width: w, height: h });
        }
      }
    }

    // 5. Fill Existing AcroForm Field Values
    if (ops.formValues && Object.keys(ops.formValues).length > 0) {
      try {
        const form = pdfDoc.getForm();
        for (const [fieldName, val] of Object.entries(ops.formValues)) {
          try {
            const field = form.getField(fieldName);
            if (typeof field.setText === 'function') field.setText(String(val ?? ''));
            else if (typeof field.check === 'function') {
              if (val) field.check();
              else field.uncheck();
            } else if (typeof field.select === 'function' && val) {
              field.select(String(val));
            }
          } catch {}
        }
      } catch {}
    }

    // 6. Real PDF Bookmarks (/Outlines)
    if (Array.isArray(ops.bookmarks) && ops.bookmarks.length > 0) {
      writePdfBookmarksOutlines(pdfDoc, ops.bookmarks);
    }

    // 7. Image Watermarks
    for (const iw of ops.imageWatermarks || []) {
      let bytes = iw.bytes instanceof Uint8Array ? iw.bytes : null;
      let isJpeg = !!iw.isJpeg;
      if (!bytes && typeof iw.dataUrl === 'string' && iw.dataUrl.includes('base64,')) {
        const mime = iw.dataUrl.slice(0, iw.dataUrl.indexOf(';')).toLowerCase();
        isJpeg = isJpeg || mime.includes('jpeg') || mime.includes('jpg');
        const b64 = iw.dataUrl.split('base64,')[1];
        const bin = typeof Buffer !== 'undefined' ? Buffer.from(b64, 'base64') : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        bytes = bin instanceof Uint8Array ? bin : new Uint8Array(bin);
      }
      if (!bytes) continue;
      const emb = isJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
      const targetPages = iw.pageNumber ? [pages[iw.pageNumber - 1]].filter(Boolean) : pages;
      for (const page of targetPages) {
        const { width, height } = page.getSize();
        const drawW = Math.min(width * 0.65, width * (iw.widthRatio || 0.38));
        const aspect = emb.height / Math.max(1, emb.width);
        const drawH = drawW * aspect;
        page.drawImage(emb, {
          x: (width - drawW) / 2,
          y: (height - drawH) / 2,
          width: drawW,
          height: drawH,
          opacity: iw.opacity ?? 0.22,
        });
      }
    }

    // 8. Flatten Forms (make fillable PDFs read-only)
    if (ops.flatten) {
      try {
        const form = pdfDoc.getForm();
        form.flatten();
      } catch {}
    }

    return await pdfDoc.save({ useObjectStreams: ops.compressStreams !== false });
  }

  async function extractExistingFormFields(sourceBytes) {
    const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    try {
      const form = pdfDoc.getForm();
      return form.getFields().map((f) => {
        const ctor = f.constructor ? f.constructor.name : 'PDFTextField';
        let type = 'text';
        let value = '';
        let options = [];
        if (ctor.includes('CheckBox')) {
          type = 'checkbox';
          value = f.isChecked ? f.isChecked() : false;
        } else if (ctor.includes('Dropdown') || ctor.includes('OptionList')) {
          type = 'dropdown';
          options = f.getOptions ? f.getOptions() : [];
          value = (f.getSelected && f.getSelected()[0]) || '';
        } else {
          value = f.getText ? (f.getText() || '') : '';
        }
        return { name: f.getName(), type, value, options };
      });
    } catch {
      return [];
    }
  }

  async function repairPdfBytes(corruptBytes) {
    let input = corruptBytes instanceof Uint8Array ? corruptBytes : new Uint8Array(corruptBytes);
    // Strip leading junk before %PDF-
    let headerIdx = -1;
    for (let i = 0; i < Math.min(input.length - 5, 2048); i += 1) {
      if (input[i] === 0x25 && input[i + 1] === 0x50 && input[i + 2] === 0x44 && input[i + 3] === 0x46 && input[i + 4] === 0x2d) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx > 0) input = input.subarray(headerIdx);

    const pdfDoc = await PDFDocument.load(input, {
      ignoreEncryption: true,
      updateMetadata: false,
      capNumbers: true,
    });
    const clean = await PDFDocument.create();
    const copied = await clean.copyPages(pdfDoc, pdfDoc.getPageIndices());
    copied.forEach((p) => clean.addPage(p));
    return {
      bytes: await clean.save(),
      pageCount: clean.getPageCount(),
    };
  }

  function suggestSmartFilename(pagesTexts, pattern = '{heading}_{date}') {
    const firstPage = String((pagesTexts && pagesTexts[0]) || '').trim();
    const lines = firstPage.split(/\r?\n/).map((s) => s.trim()).filter((s) => s.length >= 3);
    const heading = (lines[0] || 'Document').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 42) || 'Document';
    const dateMatch = firstPage.match(/\b(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]20\d{2})\b/);
    const dateToken = (dateMatch ? dateMatch[1] : new Date().toISOString().slice(0, 10)).replace(/[/\\.:]+/g, '-');
    const idMatch = firstPage.match(/\b(?:INV|DOC|REF|ID|#)[-_:\s]*([A-Z0-9-]{3,16})\b/i);
    const idToken = idMatch ? idMatch[1] : '';
    const filled = String(pattern || '{heading}_{date}')
      .replace(/\{heading\}/gi, heading)
      .replace(/\{date\}/gi, dateToken)
      .replace(/\{id\}/gi, idToken || '001')
      .replace(/__+/g, '_')
      .replace(/[^a-z0-9._-]+/gi, '_');
    return filled.toLowerCase().endsWith('.pdf') ? filled : `${filled}.pdf`;
  }

  /* ==================== 5. DESKEW ANGLE ESTIMATION ==================== */
  function estimateSkewAngleDeg(rgba, width, height) {
    // Downsample to max 420px wide for ~25ms responsive projection variance sweep
    const step = Math.max(1, Math.floor(Math.max(width, height) / 420));
    const sw = Math.max(10, Math.floor(width / step));
    const sh = Math.max(10, Math.floor(height / step));
    const points = [];
    for (let y = 0; y < sh; y += 1) {
      const sy = y * step;
      for (let x = 0; x < sw; x += 1) {
        const sx = x * step;
        const idx = (sy * width + sx) * 4;
        const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
        if (rgba[idx + 3] > 30 && lum < 195) {
          points.push([x - sw / 2, y - sh / 2]);
        }
      }
    }
    if (points.length < 30) return 0;

    const scoreAngle = (deg) => {
      const rad = (deg * Math.PI) / 180;
      const sin = Math.sin(rad);
      const cos = Math.cos(rad);
      const bins = new Int32Array(sh + 64);
      const offset = Math.floor(sh / 2) + 32;
      for (let i = 0; i < points.length; i += 1) {
        const ry = Math.round(points[i][0] * sin + points[i][1] * cos) + offset;
        if (ry >= 0 && ry < bins.length) bins[ry] += 1;
      }
      let variance = 0;
      for (let i = 0; i < bins.length; i += 1) variance += bins[i] * bins[i];
      return variance;
    };

    let bestDeg = 0;
    let bestScore = -1;
    for (let deg = -12; deg <= 12; deg += 0.6) {
      const s = scoreAngle(deg);
      if (s > bestScore) { bestScore = s; bestDeg = deg; }
    }
    for (let deg = bestDeg - 0.8; deg <= bestDeg + 0.8; deg += 0.15) {
      const s = scoreAngle(deg);
      if (s > bestScore) { bestScore = s; bestDeg = deg; }
    }
    // If skew is negligible (< 0.35°), keep upright
    return Math.abs(bestDeg) < 0.35 ? 0 : Number(bestDeg.toFixed(2));
  }

  /* ==================== 6. OFFICE / WEB CONVERTERS (DOCX->PDF, HTML->PDF, PDF->PPTX) ==================== */
  async function renderStyledParagraphsToPdf(blocks) {
    const pdfDoc = await PDFDocument.create();
    const fontR = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontB = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontI = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

    const pageW = 612, pageH = 792, marginX = 54, marginTop = 58, marginBottom = 54;
    const maxW = pageW - marginX * 2;
    let page = pdfDoc.addPage([pageW, pageH]);
    let curY = pageH - marginTop;

    const ensureRoom = (needed) => {
      if (curY - needed < marginBottom) {
        page = pdfDoc.addPage([pageW, pageH]);
        curY = pageH - marginTop;
      }
    };

    for (const blk of blocks || []) {
      const rawText = String(blk.text || '').replace(/[^\x09\x0A\x0D\x20-\xFF]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!rawText) {
        curY -= 8;
        continue;
      }
      const size = Math.max(9, Number(blk.size || 11.5));
      const font = blk.bold ? fontB : blk.italic ? fontI : fontR;
      const lineH = size * 1.38;
      const words = rawText.split(' ');
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(test, size) > maxW && line) {
          ensureRoom(lineH);
          page.drawText(line, { x: marginX + (blk.indent || 0), y: curY, size, font, color: rgb(0.11, 0.14, 0.2) });
          curY -= lineH;
          line = word;
        } else {
          line = test;
        }
      }
      if (line) {
        ensureRoom(lineH);
        page.drawText(line, { x: marginX + (blk.indent || 0), y: curY, size, font, color: rgb(0.11, 0.14, 0.2) });
        curY -= lineH + (blk.spaceAfter || 4);
      }
    }
    return await pdfDoc.save();
  }

  function decodeXmlEntities(str) {
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'");
  }

  async function convertDocxBytesToPdf(docxBytes) {
    const entries = await readZipEntries(docxBytes);
    const docXmlBytes = entries.get('word/document.xml');
    if (!docXmlBytes) {
      throw new Error('Could not find word/document.xml inside .docx file.');
    }
    const xml = new TextDecoder().decode(docXmlBytes);
    const blocks = [];
    const paraMatches = xml.match(/<w:p[\s\S]*?<\/w:p>/g) || [];
    for (const pXml of paraMatches) {
      const styleMatch = pXml.match(/<w:pStyle\s+w:val="([^"]+)"/i);
      const styleVal = styleMatch ? styleMatch[1] : '';
      const isH1 = /Heading1|Title/i.test(styleVal);
      const isH2 = /Heading2|Subtitle/i.test(styleVal);
      const isH3 = /Heading3/i.test(styleVal);
      const isBold = isH1 || isH2 || isH3 || /<w:b(?:\s|\/|>)/.test(pXml);
      const isItalic = /<w:i(?:\s|\/|>)/.test(pXml);
      const texts = [];
      const tRe = /<w:t[^>]*>([\s\S]*?)<\/w:t>/g;
      let tm;
      while ((tm = tRe.exec(pXml)) !== null) texts.push(decodeXmlEntities(tm[1]));
      const joined = texts.join('').trim();
      if (joined) {
        blocks.push({
          text: joined,
          size: isH1 ? 20 : isH2 ? 15 : isH3 ? 13 : 11,
          bold: isBold,
          italic: isItalic,
          spaceAfter: isH1 ? 10 : isH2 ? 8 : 5,
        });
      }
    }
    if (blocks.length === 0) blocks.push({ text: '(Empty Word document)', size: 11 });
    return await renderStyledParagraphsToPdf(blocks);
  }

  async function convertHtmlToPdf(htmlString) {
    const cleanHtml = String(htmlString || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '');
    const blocks = [];
    const tagRe = /<(h1|h2|h3|h4|p|li|tr|div|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = tagRe.exec(cleanHtml)) !== null) {
      const tag = m[1].toLowerCase();
      const innerRaw = m[2].replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ');
      const text = decodeXmlEntities(innerRaw).replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const isBold = /^h[1-4]$/.test(tag) || /<(b|strong)\b/i.test(m[2]);
      blocks.push({
        text: tag === 'li' ? `• ${text}` : text,
        size: tag === 'h1' ? 20 : tag === 'h2' ? 16 : tag === 'h3' ? 13.5 : 11,
        bold: isBold,
        italic: /<(i|em)\b/i.test(m[2]),
        indent: tag === 'li' || tag === 'blockquote' ? 14 : 0,
        spaceAfter: tag.startsWith('h') ? 9 : 5,
      });
    }
    if (blocks.length === 0) {
      const stripped = decodeXmlEntities(cleanHtml.replace(/<[^>]+>/g, '\n'));
      for (const line of stripped.split(/\r?\n/)) {
        if (line.trim()) blocks.push({ text: line.trim(), size: 11, spaceAfter: 5 });
      }
    }
    if (blocks.length === 0) blocks.push({ text: 'HTML Document Export', size: 12 });
    return await renderStyledParagraphsToPdf(blocks);
  }

  function escapeXml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Builds a valid OpenXML .pptx presentation archive with full slide images.
   */
  function buildPptxFromPageImages(title, slides) {
    const enc = new TextEncoder();
    const list = slides && slides.length > 0 ? slides : [];
    const slideW = 9144000; // 10 in EMU
    const slideH = 6858000; // 7.5 in EMU

    const ctOverrides = [
      `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>`,
      `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>`,
      `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>`,
    ];
    const presRels = [
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`,
    ];
    const sldIdLst = [];
    const zipFiles = [];

    list.forEach((s, idx) => {
      const n = idx + 1;
      const rId = `rId${n + 1}`;
      ctOverrides.push(`<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);
      presRels.push(`<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${n}.xml"/>`);
      sldIdLst.push(`<p:sldId id="${255 + n}" r:id="${rId}"/>`);

      const imgBytes = s.pngBytes instanceof Uint8Array ? s.pngBytes : new Uint8Array(s.pngBytes || []);
      zipFiles.push({ name: `ppt/media/image${n}.png`, data: imgBytes });

      const aspect = (s.heightPx || 792) / Math.max(1, s.widthPx || 612);
      let wEmu = slideW;
      let hEmu = Math.round(wEmu * aspect);
      if (hEmu > slideH) {
        hEmu = slideH;
        wEmu = Math.round(hEmu / Math.max(0.05, aspect));
      }
      const xOff = Math.round((slideW - wEmu) / 2);
      const yOff = Math.round((slideH - hEmu) / 2);

      zipFiles.push({
        name: `ppt/slides/_rels/slide${n}.xml.rels`,
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${n}.png"/>` +
          `</Relationships>`,
        ),
      });

      zipFiles.push({
        name: `ppt/slides/slide${n}.xml`,
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
          `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
          `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Slide ${n}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
          `<p:spPr><a:xfrm><a:off x="${xOff}" y="${yOff}"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>` +
          `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
        ),
      });
    });

    zipFiles.push(
      {
        name: '[Content_Types].xml',
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
          `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          `<Default Extension="xml" ContentType="application/xml"/>` +
          `<Default Extension="png" ContentType="image/png"/>` +
          ctOverrides.join('') +
          `</Types>`,
        ),
      },
      {
        name: '_rels/.rels',
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>` +
          `</Relationships>`,
        ),
      },
      {
        name: 'ppt/_rels/presentation.xml.rels',
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presRels.join('')}</Relationships>`,
        ),
      },
      {
        name: 'ppt/presentation.xml',
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
          `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
          `<p:sldIdLst>${sldIdLst.join('')}</p:sldIdLst>` +
          `<p:sldSz cx="${slideW}" cy="${slideH}" type="screen4x3"/><p:notesSz cx="${slideH}" cy="${slideW}"/>` +
          `</p:presentation>`,
        ),
      },
      {
        name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
          `</Relationships>`,
        ),
      },
      {
        name: 'ppt/slideMasters/slideMaster1.xml',
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
          `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>` +
          `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
          `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
        ),
      },
      {
        name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>` +
          `</Relationships>`,
        ),
      },
      {
        name: 'ppt/slideLayouts/slideLayout1.xml',
        data: enc.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">` +
          `<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>` +
          `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
        ),
      },
    );

    return createZipArchive(zipFiles);
  }

  return {
    createZipArchive,
    readZipEntries,
    protectPdfWithPassword,
    parsePageRangesSpec,
    splitPdfByRanges,
    splitPdfBySize,
    splitPdfByBookmarks,
    splitPdfInHalf,
    splitPdfByTextChange,
    alternateAndMixPdfs,
    reorderAndModifyPdf,
    cropPdfPages,
    PAGE_SIZE_PRESETS,
    resizePdfPages,
    applyBatesNumbering,
    applyExtendedPdfOperations,
    extractExistingFormFields,
    repairPdfBytes,
    suggestSmartFilename,
    estimateSkewAngleDeg,
    convertDocxBytesToPdf,
    convertHtmlToPdf,
    buildPptxFromPageImages,
  };
});
