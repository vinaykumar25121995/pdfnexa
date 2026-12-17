const fs = require('fs');
const path = require('path');

const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '..');
const vendorDir = path.join(desktopDir, 'renderer', 'vendor');
const assetsDir = path.join(desktopDir, 'renderer', 'assets');

function findPkgDir(pkgName) {
  const candidates = [
    path.join(desktopDir, 'node_modules', pkgName),
    path.join(rootDir, 'node_modules', pkgName),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`Package not found: ${pkgName}`);
}

function copyFileSafe(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

// 1. pdfjs-dist
const pdfjsDir = findPkgDir('pdfjs-dist');
copyFileSafe(path.join(pdfjsDir, 'build', 'pdf.min.js'), path.join(vendorDir, 'pdfjs', 'pdf.min.js'));
copyFileSafe(path.join(pdfjsDir, 'build', 'pdf.worker.min.js'), path.join(vendorDir, 'pdfjs', 'pdf.worker.min.js'));
if (fs.existsSync(path.join(pdfjsDir, 'cmaps'))) {
  copyDirRecursive(path.join(pdfjsDir, 'cmaps'), path.join(vendorDir, 'pdfjs', 'cmaps'));
}

// 2. pdf-lib + fontkit UMD
const pdfLibDir = findPkgDir('pdf-lib');
copyFileSafe(path.join(pdfLibDir, 'dist', 'pdf-lib.min.js'), path.join(vendorDir, 'pdf-lib', 'pdf-lib.min.js'));
try {
  const fontkitDir = findPkgDir('@pdf-lib/fontkit');
  copyFileSafe(path.join(fontkitDir, 'dist', 'fontkit.umd.min.js'), path.join(vendorDir, 'pdf-lib', 'fontkit.umd.min.js'));
} catch {
  // Optional fallback if @pdf-lib/fontkit unavailable
}

// 3. tesseract.js + core + offline eng traineddata
const tessDir = findPkgDir('tesseract.js');
copyFileSafe(path.join(tessDir, 'dist', 'tesseract.min.js'), path.join(vendorDir, 'tesseract', 'tesseract.min.js'));
copyFileSafe(path.join(tessDir, 'dist', 'worker.min.js'), path.join(vendorDir, 'tesseract', 'worker.min.js'));

const tessCoreDir = findPkgDir('tesseract.js-core');
for (const file of fs.readdirSync(tessCoreDir)) {
  if (file.startsWith('tesseract-core') && (file.endsWith('.js') || file.endsWith('.wasm'))) {
    copyFileSafe(path.join(tessCoreDir, file), path.join(vendorDir, 'tesseract', file));
  }
}

const engDir = findPkgDir('@tesseract.js-data/eng');
function findTrainedData(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findTrainedData(full);
      if (hit) return hit;
    } else if (entry.name.endsWith('eng.traineddata.gz')) {
      return full;
    }
  }
  return null;
}
const engGz = findTrainedData(engDir);
if (engGz) {
  copyFileSafe(engGz, path.join(vendorDir, 'tesseract', 'lang', 'eng.traineddata.gz'));
}

// 4. FontAwesome offline
const faDir = findPkgDir('@fortawesome/fontawesome-free');
copyFileSafe(path.join(faDir, 'css', 'all.min.css'), path.join(vendorDir, 'fontawesome', 'css', 'all.min.css'));
copyDirRecursive(path.join(faDir, 'webfonts'), path.join(vendorDir, 'fontawesome', 'webfonts'));

// 5. Shared pdf-engine modules
copyDirRecursive(path.join(rootDir, 'packages', 'pdf-engine', 'src'), path.join(vendorDir, 'engine'));

// 6. Brand assets
copyFileSafe(path.join(desktopDir, 'build', 'icon.png'), path.join(assetsDir, 'icon.png'));
copyFileSafe(path.join(desktopDir, 'build', 'icon.svg'), path.join(assetsDir, 'icon.svg'));

// 7. Web offline Tesseract WASM & English traineddata + PDF.js cMaps
if (fs.existsSync(path.join(pdfjsDir, 'cmaps'))) {
  copyDirRecursive(path.join(pdfjsDir, 'cmaps'), path.join(rootDir, 'web', 'public', 'cmaps'));
}
const webTessDir = path.join(rootDir, 'web', 'public', 'tesseract');
copyFileSafe(path.join(tessDir, 'dist', 'worker.min.js'), path.join(webTessDir, 'worker.min.js'));
for (const file of fs.readdirSync(tessCoreDir)) {
  if (file.startsWith('tesseract-core') && (file.endsWith('.js') || file.endsWith('.wasm'))) {
    copyFileSafe(path.join(tessCoreDir, file), path.join(webTessDir, file));
  }
}
if (engGz) {
  copyFileSafe(engGz, path.join(webTessDir, 'lang', 'eng.traineddata.gz'));
}

// 8. Local ONNX Runtime Web WASM (100% offline inference runtime for Web + Desktop)
try {
  const ortDir = path.join(findPkgDir('onnxruntime-web'), 'dist');
  const ortFiles = [
    'ort.min.js',
    'ort.wasm.min.js',
    'ort-wasm-simd-threaded.wasm',
    'ort-wasm-simd-threaded.mjs',
  ];
  const webOnnxDir = path.join(rootDir, 'web', 'public', 'onnx');
  const deskOnnxDir = path.join(vendorDir, 'onnx');
  for (const f of ortFiles) {
    const src = path.join(ortDir, f);
    if (fs.existsSync(src)) {
      copyFileSafe(src, path.join(webOnnxDir, f));
      copyFileSafe(src, path.join(deskOnnxDir, f));
    }
  }
} catch {
  // Optional if onnxruntime-web absent
}

console.log('Successfully copied all offline vendor libraries and assets into desktop/renderer/vendor and web/public/tesseract.');
