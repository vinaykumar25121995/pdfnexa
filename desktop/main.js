const { app, BrowserWindow, ipcMain, dialog, Menu, Notification, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

const ADMIN_EMAIL = 'vinay22y95@gmail.com';
const ADMIN_JWT_SECRET = process.env.JWT_SECRET || 'pdfnexa_dev_secret_change_in_prod';
const DEFAULT_BACKEND_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:5000';

let mainWindow = null;
let rendererReady = false;
const pendingPdfQueue = [];

if (process.platform === 'win32') {
  app.setAppUserModelId('com.pdfnexa.desktop');
}

function collectPdfPathsFromArgs(args) {
  const found = [];
  if (!Array.isArray(args)) return found;
  for (const rawArg of args) {
    if (!rawArg || typeof rawArg !== 'string') continue;
    const cleaned = rawArg.replace(/^["']|["']$/g, '').trim();
    if (!cleaned || cleaned.startsWith('-')) continue;
    if (!cleaned.toLowerCase().endsWith('.pdf')) continue;
    try {
      const resolved = path.resolve(cleaned);
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        found.push(resolved);
      } else if (fs.existsSync(cleaned) && fs.statSync(cleaned).isFile()) {
        found.push(cleaned);
      }
    } catch {
      // Ignore invalid CLI path arguments
    }
  }
  return found;
}

function queuePdfPaths(paths) {
  for (const p of paths) {
    if (!pendingPdfQueue.includes(p)) {
      pendingPdfQueue.push(p);
    }
  }
  flushPendingPdfs();
}

function readPdfPayload(filePath) {
  try {
    const data = fs.readFileSync(filePath);
    return {
      filePath,
      fileName: path.basename(filePath),
      bytes: new Uint8Array(data),
    };
  } catch (err) {
    console.error('Failed to read PDF file:', filePath, err);
    return null;
  }
}

function flushPendingPdfs() {
  if (!rendererReady || !mainWindow || mainWindow.isDestroyed()) return;
  while (pendingPdfQueue.length > 0) {
    const nextPath = pendingPdfQueue.shift();
    const payload = readPdfPayload(nextPath);
    if (payload) {
      mainWindow.webContents.send('open-external-pdf', payload);
    }
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    const pdfs = collectPdfPathsFromArgs(commandLine);
    if (pdfs.length > 0) queuePdfPaths(pdfs);
  });
}

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (filePath && filePath.toLowerCase().endsWith('.pdf') && fs.existsSync(filePath)) {
    queuePdfPaths([filePath]);
  }
});

function buildMenu() {
  const sendCmd = (cmd) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('menu-command', cmd);
    }
  };

  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Open Local PDF...', accelerator: 'CmdOrCtrl+O', click: () => sendCmd('open-pdf') },
        { label: 'Save PDF', accelerator: 'CmdOrCtrl+S', click: () => sendCmd('save-pdf') },
        { label: 'Save As...', accelerator: 'CmdOrCtrl+Shift+S', click: () => sendCmd('save-pdf-as') },
        { type: 'separator' },
        { label: 'Print...', accelerator: 'CmdOrCtrl+P', click: () => sendCmd('print-pdf') },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => sendCmd('undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Y', click: () => sendCmd('redo') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { type: 'separator' },
        { label: 'Find in PDF', accelerator: 'CmdOrCtrl+F', click: () => sendCmd('find') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => sendCmd('zoom-in') },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => sendCmd('zoom-out') },
        { label: 'Fit Page', accelerator: 'CmdOrCtrl+0', click: () => sendCmd('fit-page') },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About PDFNexa',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'About PDFNexa',
              message: 'PDFNexa Desktop Suite v1.0.0\nNext-generation PDF platform.',
              buttons: ['OK'],
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function getAppIconPath(preferPng = false) {
  const iconFile = preferPng
    ? 'icon.png'
    : process.platform === 'win32'
    ? 'icon.ico'
    : 'icon.png';
  const primary = path.join(__dirname, 'build', iconFile);
  if (fs.existsSync(primary)) return primary;
  const fallback = path.join(__dirname, 'build', 'icon.png');
  return fs.existsSync(fallback) ? fallback : undefined;
}

function createWindow() {
  rendererReady = false;
  const iconPath = getAppIconPath(false);
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    title: 'PDFNexa — Next-generation PDF platform',
    icon: iconPath,
    backgroundColor: '#f3f4f6',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
    rendererReady = false;
  });
}

// IPC handlers
ipcMain.handle('renderer-ready', () => {
  rendererReady = true;
  const initialPdfs = collectPdfPathsFromArgs(process.argv);
  if (initialPdfs.length > 0) {
    for (const p of initialPdfs) {
      if (!pendingPdfQueue.includes(p)) pendingPdfQueue.push(p);
    }
  }
  const payloads = [];
  while (pendingPdfQueue.length > 0) {
    const p = pendingPdfQueue.shift();
    const payload = readPdfPayload(p);
    if (payload) payloads.push(payload);
  }
  return payloads;
});

ipcMain.handle('dialog-open-pdfs', async (_event, options = {}) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: options.title || 'Open PDF Document(s)',
    properties: options.multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
  });
  if (res.canceled || !res.filePaths) return [];
  return res.filePaths.map(readPdfPayload).filter(Boolean);
});

ipcMain.handle('dialog-open-image', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Image',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'] }],
  });
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) return null;
  const filePath = res.filePaths[0];
  const ext = path.extname(filePath).toLowerCase().replace('.', '');
  const mimeMap = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
  };
  const buf = fs.readFileSync(filePath);
  const mime = mimeMap[ext] || 'image/png';
  return {
    filePath,
    fileName: path.basename(filePath),
    dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
  };
});

ipcMain.handle('dialog-save-file', async (_event, { defaultName, filters, bytes }) => {
  try {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Document',
      defaultPath: defaultName || 'Document_edited.pdf',
      filters: filters || [{ name: 'PDF Document', extensions: ['pdf'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    const buf = Buffer.from(bytes);
    fs.writeFileSync(res.filePath, buf);
    return { canceled: false, filePath: res.filePath, fileName: path.basename(res.filePath) };
  } catch (err) {
    return { canceled: false, error: err.message };
  }
});

ipcMain.handle('write-direct-file', async (_event, { filePath, bytes }) => {
  try {
    fs.writeFileSync(filePath, Buffer.from(bytes));
    return { success: true, filePath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.on('show-notification', (_event, { title, body }) => {
  if (Notification.isSupported()) {
    const icon = getAppIconPath(true);
    new Notification({ title: title || 'PDFNexa', body: body || '', icon }).show();
  }
});

const DESKTOP_FONT_ALLOWLIST = {
  Arial_R: ['arial.ttf'], Arial_B: ['arialbd.ttf'], Arial_I: ['ariali.ttf'], Arial_BI: ['arialbi.ttf'],
  Calibri_R: ['calibri.ttf'], Calibri_B: ['calibrib.ttf'], Calibri_I: ['calibrii.ttf'], Calibri_BI: ['calibriz.ttf'],
  TimesNewRoman_R: ['times.ttf'], TimesNewRoman_B: ['timesbd.ttf'], TimesNewRoman_I: ['timesi.ttf'], TimesNewRoman_BI: ['timesbi.ttf'],
  Georgia_R: ['georgia.ttf'], Georgia_B: ['georgiab.ttf'], Georgia_I: ['georgiai.ttf'], Georgia_BI: ['georgiaz.ttf'],
  Cambria_R: ['georgia.ttf', 'times.ttf'], Cambria_B: ['cambriab.ttf', 'georgiab.ttf'], Cambria_I: ['cambriai.ttf', 'georgiai.ttf'], Cambria_BI: ['cambriaz.ttf', 'georgiaz.ttf'],
  SegoeUI_R: ['segoeui.ttf'], SegoeUI_B: ['segoeuib.ttf'], SegoeUI_I: ['segoeuii.ttf'], SegoeUI_BI: ['segoeuiz.ttf'],
  Verdana_R: ['verdana.ttf'], Verdana_B: ['verdanab.ttf'], Verdana_I: ['verdanai.ttf'], Verdana_BI: ['verdanaz.ttf'],
  Tahoma_R: ['tahoma.ttf'], Tahoma_B: ['tahomabd.ttf'], Tahoma_I: ['ariali.ttf'], Tahoma_BI: ['arialbi.ttf'],
  TrebuchetMS_R: ['trebuc.ttf'], TrebuchetMS_B: ['trebucbd.ttf'], TrebuchetMS_I: ['trebucit.ttf'], TrebuchetMS_BI: ['trebucbi.ttf'],
  CourierNew_R: ['cour.ttf'], CourierNew_B: ['courbd.ttf'], CourierNew_I: ['couri.ttf'], CourierNew_BI: ['courbi.ttf'],
  Consolas_R: ['consola.ttf'], Consolas_B: ['consolab.ttf'], Consolas_I: ['consolai.ttf'], Consolas_BI: ['consolaz.ttf'],
};

ipcMain.handle('read-system-font', (_event, key) => {
  const candidates = DESKTOP_FONT_ALLOWLIST[String(key || '')];
  if (!candidates) return null;
  const dirs = ['C:\\Windows\\Fonts', '/usr/share/fonts/truetype/liberation', '/System/Library/Fonts/Supplemental'];
  for (const fileName of candidates) {
    for (const dir of dirs) {
      const fullPath = path.join(dir, fileName);
      try {
        if (fs.existsSync(fullPath)) {
          return new Uint8Array(fs.readFileSync(fullPath));
        }
      } catch {
        // try next
      }
    }
  }
  return null;
});

/* ==================== 100% OFFLINE LOCAL AI MODELS MANAGER ==================== */
function getAiModelsDir() {
  const dir = path.join(app.getPath('userData'), 'ai-models');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

ipcMain.handle('ai-detect-local-models', () => {
  const modelsDir = getAiModelsDir();
  const ortPath = path.join(__dirname, 'renderer', 'vendor', 'onnx', 'ort.min.js');
  const installedModels = [];
  try {
    for (const entry of fs.readdirSync(modelsDir, { withFileTypes: true })) {
      const full = path.join(modelsDir, entry.name);
      if (entry.isFile() && /\.(onnx|gguf)$/i.test(entry.name)) {
        const st = fs.statSync(full);
        installedModels.push({ name: entry.name, sizeMb: Number((st.size / (1024 * 1024)).toFixed(1)), path: full, kind: path.extname(entry.name) });
      } else if (entry.isDirectory()) {
        for (const sub of fs.readdirSync(full)) {
          if (/\.(onnx|gguf)$/i.test(sub)) {
            const subPath = path.join(full, sub);
            const st = fs.statSync(subPath);
            installedModels.push({ name: `${entry.name}/${sub}`, sizeMb: Number((st.size / (1024 * 1024)).toFixed(1)), path: subPath, kind: path.extname(sub) });
          }
        }
      }
    }
  } catch {}

  const ollamaModels = [];
  try {
    const ollamaDir = path.join(os.homedir(), '.ollama', 'models', 'manifests');
    if (fs.existsSync(ollamaDir)) {
      const walk = (d) => {
        for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, ent.name);
          if (ent.isDirectory()) walk(p);
          else ollamaModels.push(ent.name);
        }
      };
      walk(ollamaDir);
    }
  } catch {}

  return {
    modelsDir,
    ortBundled: fs.existsSync(ortPath),
    installedModels,
    ollamaModels,
  };
});

ipcMain.handle('ai-download-model-pack', async () => {
  const modelsDir = path.join(getAiModelsDir(), 'minilm-l6-v2');
  fs.mkdirSync(modelsDir, { recursive: true });
  const modelUrl = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/onnx/model_quantized.onnx';
  const tokUrl = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/tokenizer.json';
  const [mRes, tRes] = await Promise.all([fetch(modelUrl), fetch(tokUrl)]);
  if (!mRes.ok) throw new Error(`Download failed (HTTP ${mRes.status})`);
  const mBuf = Buffer.from(await mRes.arrayBuffer());
  fs.writeFileSync(path.join(modelsDir, 'model_quantized.onnx'), mBuf);
  if (tRes.ok) {
    fs.writeFileSync(path.join(modelsDir, 'tokenizer.json'), Buffer.from(await tRes.arrayBuffer()));
  }
  return { ok: true, sizeMb: Number((mBuf.length / (1024 * 1024)).toFixed(1)) };
});

ipcMain.handle('ai-import-onnx-dialog', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Local ONNX / GGUF AI Model',
    properties: ['openFile'],
    filters: [{ name: 'Local AI Models', extensions: ['onnx', 'gguf'] }],
  });
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) return null;
  const src = res.filePaths[0];
  const dest = path.join(getAiModelsDir(), path.basename(src));
  fs.copyFileSync(src, dest);
  const st = fs.statSync(dest);
  return { ok: true, name: path.basename(dest), sizeMb: Number((st.size / (1024 * 1024)).toFixed(1)) };
});

ipcMain.handle('ai-remove-models', () => {
  const dir = getAiModelsDir();
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.mkdirSync(dir, { recursive: true });
  return { ok: true };
});

/* ==================== ADMIN APP OFFLINE AUTHENTICATION & LICENSING ==================== */
function getAdminLicensePath() {
  return path.join(app.getPath('userData'), 'admin-offline-license.json');
}

function getAdminVerifierPath() {
  return path.join(app.getPath('userData'), 'admin-local-verifier.json');
}

function signAdminOfflineToken(userId = 'usr_admin_vinay') {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({
    sub: userId,
    email: ADMIN_EMAIL,
    role: 'admin',
    offlineAllowed: true,
    app: 'PDFNexa',
    iat: nowSec,
    exp: nowSec + 90 * 24 * 3600,
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', ADMIN_JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function verifyAdminOfflineToken(token) {
  if (!token || typeof token !== 'string') return { unlocked: false, email: null, expiresAt: null };
  const parts = token.split('.');
  if (parts.length !== 3) return { unlocked: false, email: null, expiresAt: null };
  try {
    const [h, p, s] = parts;
    const expected = crypto.createHmac('sha256', ADMIN_JWT_SECRET).update(`${h}.${p}`).digest('base64url');
    if (s !== expected) return { unlocked: false, email: null, expiresAt: null };
    const decoded = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    const expMs = Number(decoded.exp || 0) * 1000;
    const valid =
      String(decoded.email || '').trim().toLowerCase() === ADMIN_EMAIL &&
      decoded.role === 'admin' &&
      decoded.offlineAllowed === true &&
      decoded.app === 'PDFNexa' &&
      expMs > Date.now();
    return { unlocked: valid, email: valid ? ADMIN_EMAIL : null, expiresAt: valid ? expMs : null };
  } catch {
    return { unlocked: false, email: null, expiresAt: null };
  }
}

function readCachedAdminStatus() {
  const licPath = getAdminLicensePath();
  if (!fs.existsSync(licPath)) return { unlocked: false, email: null, expiresAt: null };
  try {
    const raw = JSON.parse(fs.readFileSync(licPath, 'utf8'));
    return verifyAdminOfflineToken(raw.offlineLicenseToken);
  } catch {
    return { unlocked: false, email: null, expiresAt: null };
  }
}

ipcMain.handle('is-system-online', () => {
  try {
    return net.isOnline();
  } catch {
    return true;
  }
});

ipcMain.handle('admin-get-offline-status', () => readCachedAdminStatus());

function desktopNormUrl(v) {
  return String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
}

function desktopNormDigits(v) {
  return String(v || '').replace(/[\s\-().+]/g, '');
}

function matchesAdminRecord(rec, rawInput) {
  if (!rec) return false;
  const clean = String(rawInput || '').trim().toLowerCase();
  if (!clean) return false;
  const email = String(rec.email || '').trim().toLowerCase();
  if (email === clean) return true;
  const digits = desktopNormDigits(rawInput);
  if (rec.mobile && digits.length >= 7 && desktopNormDigits(rec.mobile) === digits) return true;
  const nu = desktopNormUrl(rawInput);
  if (rec.youtubeChannelLink && nu && desktopNormUrl(rec.youtubeChannelLink) === nu) return true;
  if (rec.linkedinId && nu && desktopNormUrl(rec.linkedinId) === nu) return true;
  return false;
}

ipcMain.handle('admin-offline-login', async (_event, { email, identifier, password, backendUrl } = {}) => {
  const rawIdent = String(identifier || email || '').trim();
  if (!rawIdent) {
    return { ok: false, error: 'Enter Authorized Admin Email / Mobile / youtube channel link / linkedin id.' };
  }
  const passStr = String(password || '');
  const trimmedPass = passStr.trim();
  if (!passStr) return { ok: false, error: 'Password is required.' };

  // 1. Try online Backend authentication first if reachable
  try {
    const apiBase = String(backendUrl || DEFAULT_BACKEND_URL).replace(/\/$/, '');
    const res = await fetch(`${apiBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: rawIdent, email: rawIdent, password: passStr }),
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.offlineLicenseToken) {
        fs.writeFileSync(getAdminLicensePath(), JSON.stringify({
          app: 'PDFNexa',
          email: ADMIN_EMAIL,
          offlineLicenseToken: data.offlineLicenseToken,
        }, null, 2));
        try {
          const bcrypt = require('bcryptjs');
          fs.writeFileSync(getAdminVerifierPath(), JSON.stringify({
            email: ADMIN_EMAIL,
            mobile: data.user?.mobile || '',
            youtubeChannelLink: data.user?.youtubeChannelLink || '',
            linkedinId: data.user?.linkedinId || '',
            passwordHash: bcrypt.hashSync(trimmedPass || passStr, 8),
          }, null, 2));
        } catch {}
        return { ok: true, ...verifyAdminOfflineToken(data.offlineLicenseToken), source: 'backend-online' };
      }
      return {
        ok: false,
        error: 'Offline mode is restricted to Authorized Admin until the 2-month public offline release.',
      };
    } else if (res.status === 401) {
      return { ok: false, error: 'Invalid Admin credentials.' };
    }
  } catch {
    // Offline fallback below
  }

  // 2. Offline verification against synced local verifier or co-located store hash
  try {
    const bcrypt = require('bcryptjs');
    const candidateHashes = [];
    if (fs.existsSync(getAdminVerifierPath())) {
      const v = JSON.parse(fs.readFileSync(getAdminVerifierPath(), 'utf8'));
      if (v && v.passwordHash && matchesAdminRecord(v, rawIdent)) candidateHashes.push(v.passwordHash);
    }
    const localStore = path.resolve(__dirname, '..', 'backend', 'data', 'store.json');
    if (fs.existsSync(localStore)) {
      const st = JSON.parse(fs.readFileSync(localStore, 'utf8'));
      const adm = (st.users || []).find((u) => String(u.email || '').toLowerCase() === ADMIN_EMAIL);
      if (adm && adm.passwordHash && matchesAdminRecord(adm, rawIdent)) candidateHashes.push(adm.passwordHash);
    }
    for (const h of candidateHashes) {
      if ((await bcrypt.compare(passStr, h)) || (trimmedPass && trimmedPass !== passStr && (await bcrypt.compare(trimmedPass, h)))) {
        const token = signAdminOfflineToken('usr_admin_vinay');
        fs.writeFileSync(getAdminLicensePath(), JSON.stringify({
          app: 'PDFNexa',
          email: ADMIN_EMAIL,
          offlineLicenseToken: token,
        }, null, 2));
        return { ok: true, ...verifyAdminOfflineToken(token), source: 'local-offline-verifier' };
      }
    }
  } catch {}

  return {
    ok: false,
    error: 'Offline login requires prior online activation or valid Admin password.',
  };
});

ipcMain.handle('admin-import-license-dialog', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select pdfnexa-admin-offline-license.json',
    properties: ['openFile'],
    filters: [{ name: 'PDFNexa License JSON', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
    const check = verifyAdminOfflineToken(raw.offlineLicenseToken);
    if (!check.unlocked) return { ok: false, error: 'Invalid or expired PDFNexa Admin license.' };
    fs.writeFileSync(getAdminLicensePath(), JSON.stringify({
      app: 'PDFNexa',
      email: ADMIN_EMAIL,
      offlineLicenseToken: raw.offlineLicenseToken,
    }, null, 2));
    return { ok: true, ...check };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('admin-offline-logout', () => {
  try {
    if (fs.existsSync(getAdminLicensePath())) fs.unlinkSync(getAdminLicensePath());
  } catch {}
  return { unlocked: false, email: null, expiresAt: null };
});

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) {
    const dockIcon = getAppIconPath(true);
    if (dockIcon) app.dock.setIcon(dockIcon);
  }
  buildMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
