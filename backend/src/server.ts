import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  ADMIN_EMAIL,
  appendAuditLog,
  getTodayQuotaKey,
  readStore,
  writeStore,
  type UserRecord,
} from './storage';
import { analyzeDocumentText } from './ai';

const pdfEngine = require(path.resolve(__dirname, '..', '..', 'packages', 'pdf-engine', 'src'));

const app = express();
const PORT = parseInt(process.env.PORT || '5000', 10);
const JWT_SECRET = process.env.JWT_SECRET || 'pdfnexa_dev_secret_change_in_prod';
const INITIAL_ADMIN_PASSWORD = process.env.PDFNEXA_ADMIN_PASSWORD || crypto.randomBytes(18).toString('base64url');

function isAdminEmail(email?: string | null): boolean {
  return String(email || '').trim().toLowerCase() === ADMIN_EMAIL;
}

function normalizeHandleOrUrl(val?: string | null): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
}

function normalizePhoneDigits(val?: string | null): string {
  return String(val || '').replace(/[\s\-().+]/g, '');
}

function normalizeHandleLeaf(val?: string | null): string {
  const norm = normalizeHandleOrUrl(val);
  if (!norm) return '';
  const parts = norm.split('/').filter(Boolean);
  return (parts[parts.length - 1] || norm).replace(/^@/, '');
}

function findUserByLoginIdentifier(users: UserRecord[], rawInput?: string | null): UserRecord | undefined {
  const clean = String(rawInput || '').trim().toLowerCase();
  if (!clean) return undefined;
  const normUrl = normalizeHandleOrUrl(rawInput);
  const normLeaf = normalizeHandleLeaf(rawInput);
  const digits = normalizePhoneDigits(rawInput);
  return users.find((u) => {
    if (u.email.toLowerCase() === clean) return true;
    if (u.mobile && digits.length >= 7) {
      const savedDigits = normalizePhoneDigits(u.mobile);
      if (
        savedDigits === digits ||
        (digits.length >= 10 && savedDigits.length >= 10 && (savedDigits.endsWith(digits) || digits.endsWith(savedDigits)))
      ) {
        return true;
      }
    }
    if (u.youtubeChannelLink && normUrl) {
      const savedYt = normalizeHandleOrUrl(u.youtubeChannelLink);
      const savedYtLeaf = normalizeHandleLeaf(u.youtubeChannelLink);
      if (savedYt === normUrl || (normLeaf && savedYtLeaf && savedYtLeaf === normLeaf)) return true;
    }
    if (u.linkedinId && normUrl) {
      const savedLi = normalizeHandleOrUrl(u.linkedinId);
      const savedLiLeaf = normalizeHandleLeaf(u.linkedinId);
      if (savedLi === normUrl || (normLeaf && savedLiLeaf && savedLiLeaf === normLeaf)) return true;
    }
    return false;
  });
}

function issueAdminOfflinePass(user: { id: string; email: string; role: string }): string | null {
  if (!isAdminEmail(user.email)) return null;
  return jwt.sign(
    {
      sub: user.id,
      email: ADMIN_EMAIL,
      role: 'admin',
      offlineAllowed: true,
      app: 'PDFNexa',
    },
    JWT_SECRET,
    { expiresIn: '90d' },
  );
}

function ensureAdminSeeded(): void {
  const store = readStore();
  let changed = false;
  let adminUser = store.users.find((u) => isAdminEmail(u.email));
  if (!adminUser) {
    adminUser = {
      id: 'usr_admin_vinay',
      email: ADMIN_EMAIL,
      name: 'Vinay Admin',
      passwordHash: bcrypt.hashSync(INITIAL_ADMIN_PASSWORD, 10),
      role: 'admin',
      plan: 'business',
      verified: true,
      createdAt: new Date().toISOString(),
    };
    store.users.unshift(adminUser);
    changed = true;
  } else if (adminUser.role !== 'admin' || !adminUser.verified) {
    adminUser.role = 'admin';
    adminUser.plan = 'business';
    adminUser.verified = true;
    changed = true;
  }
  for (const u of store.users) {
    if (!isAdminEmail(u.email) && u.role === 'admin') {
      u.role = 'user';
      changed = true;
    }
  }
  if (changed) writeStore(store);
}

ensureAdminSeeded();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

app.use(cors());
app.use(express.json({ limit: '20mb' }));

interface AuthPayload {
  userId: string;
  email: string;
  role: 'user' | 'admin';
  plan: 'free' | 'pro' | 'business';
}

function tryDecodeAuth(req: express.Request): AuthPayload | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const tok = header.slice(7);
  try {
    return jwt.verify(tok, JWT_SECRET) as AuthPayload;
  } catch {
    try {
      return jwt.verify(tok, 'pdfforwork_dev_secret_change_in_prod') as AuthPayload;
    } catch {
      return null;
    }
  }
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const payload = tryDecodeAuth(req);
  if (!payload) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  (req as express.Request & { auth?: AuthPayload }).auth = payload;
  next();
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'PDFNexa Backend API',
    brand: 'PDFNexa',
    slogan: 'Next-generation PDF platform',
    freeOnlineTools: true,
    freeOfflineAvailableAfter: '2 months',
    adminEmail: ADMIN_EMAIL,
    timestamp: new Date().toISOString(),
  });
});

/* ==================== AUTHENTICATION & OTP ==================== */
app.post('/api/auth/register', async (req, res) => {
  const { email, name, password } = req.body || {};
  if (!email || !password || String(password).length < 6) {
    res.status(400).json({ error: 'Valid email and password (min 6 chars) required.' });
    return;
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const store = readStore();
  if (store.users.some((u) => u.email === cleanEmail)) {
    res.status(409).json({ error: 'Account already exists with this email.' });
    return;
  }
  const passwordHash = await bcrypt.hash(String(password), 10);
  const user = {
    id: `usr_${Date.now()}`,
    email: cleanEmail,
    name: String(name || cleanEmail.split('@')[0]),
    passwordHash,
    role: isAdminEmail(cleanEmail) ? ('admin' as const) : ('user' as const),
    plan: 'free' as const,
    verified: false,
    createdAt: new Date().toISOString(),
  };
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  store.users.push(user);
  store.otps = store.otps.filter((o) => o.email !== cleanEmail);
  store.otps.push({ email: cleanEmail, code: otp, purpose: 'verify', expiresAt: Date.now() + 15 * 60_000 });
  writeStore(store);
  appendAuditLog('USER_REGISTER', `Registered ${cleanEmail}`, user.id);

  const token = jwt.sign(
    { userId: user.id, email: user.email, role: user.role, plan: user.plan },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
  res.status(201).json({
    token,
    user: { id: user.id, email: user.email, name: user.name, role: user.role, plan: user.plan, verified: user.verified },
    devOtpPreview: otp,
  });
});

app.post('/api/auth/verify-otp', (req, res) => {
  const { email, code } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const store = readStore();
  const otpMatch = store.otps.find((o) => o.email === cleanEmail && o.code === String(code) && o.expiresAt > Date.now());
  if (!otpMatch) {
    res.status(400).json({ error: 'Invalid or expired OTP code.' });
    return;
  }
  const user = store.users.find((u) => u.email === cleanEmail);
  if (user) user.verified = true;
  store.otps = store.otps.filter((o) => o.email !== cleanEmail);
  writeStore(store);
  appendAuditLog('OTP_VERIFIED', `Verified OTP for ${cleanEmail}`, user?.id);
  res.json({ ok: true, verified: true });
});

app.post('/api/auth/login', async (req, res) => {
  ensureAdminSeeded();
  const { email, identifier, password } = req.body || {};
  const rawIdent = String(identifier || email || '').trim();
  const rawPw = String(password || '');
  const trimmedPw = rawPw.trim();
  const store = readStore();
  const user = findUserByLoginIdentifier(store.users, rawIdent);
  const pwValid = Boolean(
    user &&
      ((await bcrypt.compare(rawPw, user.passwordHash)) ||
        (trimmedPw && trimmedPw !== rawPw && (await bcrypt.compare(trimmedPw, user.passwordHash)))),
  );
  if (!user || !pwValid) {
    res.status(401).json({ error: 'Invalid Admin identifier or password.' });
    return;
  }
  const cleanEmail = user.email.toLowerCase();
  const role: 'admin' | 'user' = isAdminEmail(cleanEmail) ? 'admin' : 'user';
  const token = jwt.sign(
    { userId: user.id, email: user.email, role, plan: user.plan },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
  const offlineLicenseToken = issueAdminOfflinePass({ id: user.id, email: user.email, role });
  appendAuditLog('USER_LOGIN', `Logged in ${cleanEmail}${role === 'admin' ? ' (Admin Offline Pass Issued)' : ''}`, user.id);
  res.json({
    token,
    offlineLicenseToken,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role,
      plan: user.plan,
      verified: user.verified,
      mobile: user.mobile || '',
      youtubeChannelLink: user.youtubeChannelLink || '',
      linkedinId: user.linkedinId || '',
      offlineAllowed: isAdminEmail(cleanEmail),
    },
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  ensureAdminSeeded();
  const auth = (req as express.Request & { auth: AuthPayload }).auth;
  const store = readStore();
  const user = store.users.find((u) => u.id === auth.userId || u.email.toLowerCase() === auth.email.toLowerCase());
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const role: 'admin' | 'user' = isAdminEmail(user.email) ? 'admin' : 'user';
  const offlineLicenseToken = issueAdminOfflinePass({ id: user.id, email: user.email, role });
  res.json({
    offlineLicenseToken,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role,
      plan: user.plan,
      verified: user.verified,
      mobile: user.mobile || '',
      youtubeChannelLink: user.youtubeChannelLink || '',
      linkedinId: user.linkedinId || '',
      offlineAllowed: isAdminEmail(user.email),
    },
  });
});

app.patch('/api/admin/identifiers', requireAuth, (req, res) => {
  ensureAdminSeeded();
  const auth = (req as express.Request & { auth: AuthPayload }).auth;
  if (!isAdminEmail(auth.email)) {
    res.status(403).json({ error: 'Only Authorized Admin can update login identifiers.' });
    return;
  }
  const { mobile, youtubeChannelLink, linkedinId } = req.body || {};
  const store = readStore();
  const adminUser = store.users.find((u) => isAdminEmail(u.email));
  if (!adminUser) {
    res.status(404).json({ error: 'Admin user not found.' });
    return;
  }
  if (mobile !== undefined) adminUser.mobile = String(mobile).trim();
  if (youtubeChannelLink !== undefined) adminUser.youtubeChannelLink = String(youtubeChannelLink).trim();
  if (linkedinId !== undefined) adminUser.linkedinId = String(linkedinId).trim();
  writeStore(store);
  appendAuditLog('ADMIN_IDENTIFIERS_UPDATED', 'Updated Admin Mobile/YouTube/LinkedIn aliases', adminUser.id);
  res.json({
    ok: true,
    mobile: adminUser.mobile || '',
    youtubeChannelLink: adminUser.youtubeChannelLink || '',
    linkedinId: adminUser.linkedinId || '',
  });
});

app.get('/api/admin/offline-pass', requireAuth, (req, res) => {
  const auth = (req as express.Request & { auth: AuthPayload }).auth;
  if (!isAdminEmail(auth.email)) {
    res.status(403).json({
      error: `Offline Admin App access is restricted exclusively to ${ADMIN_EMAIL}. Public offline release arrives in 2 months.`,
      offlineAllowed: false,
    });
    return;
  }
  const offlineLicenseToken = issueAdminOfflinePass({ id: auth.userId, email: ADMIN_EMAIL, role: 'admin' });
  res.json({
    offlineAllowed: true,
    email: ADMIN_EMAIL,
    role: 'admin',
    offlineLicenseToken,
    expiresInDays: 90,
  });
});

app.post('/api/auth/request-reset', (req, res) => {
  ensureAdminSeeded();
  const rawIdent = String(req.body?.identifier || req.body?.email || '').trim();
  const store = readStore();
  const user = findUserByLoginIdentifier(store.users, rawIdent);
  if (!user) {
    res.json({ ok: true });
    return;
  }
  const cleanEmail = user.email.toLowerCase();
  const code = String(Math.floor(100000 + Math.random() * 900000));
  store.otps = store.otps.filter((o) => o.email !== cleanEmail);
  store.otps.push({ email: cleanEmail, code, purpose: 'reset', expiresAt: Date.now() + 15 * 60_000 });
  writeStore(store);
  res.json({ ok: true, devOtpPreview: code });
});

app.post('/api/auth/reset-password', async (req, res) => {
  ensureAdminSeeded();
  const { email, identifier, code, newPassword } = req.body || {};
  const rawIdent = String(identifier || email || '').trim();
  if (!newPassword || String(newPassword).length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }
  const store = readStore();
  const user = findUserByLoginIdentifier(store.users, rawIdent);
  const cleanEmail = user ? user.email.toLowerCase() : '';
  const otp = user
    ? store.otps.find((o) => o.email === cleanEmail && o.purpose === 'reset' && o.code === String(code) && o.expiresAt > Date.now())
    : undefined;
  if (!otp || !user) {
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }
  user.passwordHash = await bcrypt.hash(String(newPassword), 10);
  store.otps = store.otps.filter((o) => o.email !== cleanEmail);
  writeStore(store);
  appendAuditLog('PASSWORD_RESET', `Password reset for ${cleanEmail}`, user.id);
  res.json({ ok: true });
});

/* ==================== 100% FREE ONLINE ACCESS (NO DAILY TOOL LOCKS WHILE ONLINE) ==================== */
app.get('/api/quota/status', (req, res) => {
  const auth = tryDecodeAuth(req);
  const offlineAllowed = Boolean(auth && isAdminEmail(auth.email));
  res.json({
    authenticated: Boolean(auth),
    unlimited: true,
    freeOnline: true,
    used: 0,
    remaining: 999999,
    limit: 999999,
    requiresLogin: false,
    offlineAllowed,
    offlineNotice: offlineAllowed
      ? `Admin offline access unlocked for ${ADMIN_EMAIL}.`
      : 'Free online use of all PDFNexa tools is unlimited. Free offline use arrives in our 2-month update (currently Admin only).',
  });
});

app.post('/api/quota/consume', (req, res) => {
  const tool = String(req.body?.tool || 'tool');
  const auth = tryDecodeAuth(req);
  const deviceId = String(req.body?.deviceId || req.headers['x-device-id'] || 'web-browser');
  const key = getTodayQuotaKey(deviceId);
  const store = readStore();
  store.quotas[key] = (store.quotas[key] || 0) + 1;
  writeStore(store);
  appendAuditLog('TOOL_RUN', `Executed ${tool} (Free Online)`, auth?.userId, deviceId);
  res.json({
    allowed: true,
    unlimited: true,
    freeOnline: true,
    used: store.quotas[key],
    remaining: 999999,
    limit: 999999,
    requiresLogin: false,
    offlineAllowed: Boolean(auth && isAdminEmail(auth.email)),
  });
});

/* ==================== USER DOCUMENT LIBRARY ==================== */
app.get('/api/documents', requireAuth, (req, res) => {
  const auth = (req as express.Request & { auth: AuthPayload }).auth;
  const store = readStore();
  const q = String(req.query.q || '').toLowerCase();
  const filter = String(req.query.filter || 'all');
  const docs = store.documents.filter((d) => {
    if (d.userId !== auth.userId) return false;
    if (filter === 'trash') return d.trashed;
    if (d.trashed) return false;
    if (filter === 'favorites' && !d.favorite) return false;
    if (q && !d.title.toLowerCase().includes(q) && !d.tags.some((t) => t.toLowerCase().includes(q))) return false;
    return true;
  });
  res.json({ documents: docs });
});

app.post('/api/documents', requireAuth, (req, res) => {
  const auth = (req as express.Request & { auth: AuthPayload }).auth;
  const { title, folder, tags, sizeBytes } = req.body || {};
  const store = readStore();
  const doc = {
    id: `doc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    userId: auth.userId,
    title: String(title || 'Untitled.pdf'),
    folder: String(folder || 'Root'),
    tags: Array.isArray(tags) ? tags.map(String) : [],
    sizeBytes: Number(sizeBytes || 0),
    favorite: false,
    trashed: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  store.documents.unshift(doc);
  writeStore(store);
  appendAuditLog('DOC_SAVED', `Saved metadata for ${doc.title}`, auth.userId);
  res.status(201).json({ document: doc });
});

app.patch('/api/documents/:id', requireAuth, (req, res) => {
  const auth = (req as express.Request & { auth: AuthPayload }).auth;
  const store = readStore();
  const doc = store.documents.find((d) => d.id === req.params.id && d.userId === auth.userId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const { title, folder, tags, favorite, trashed, share } = req.body || {};
  if (title !== undefined) doc.title = String(title);
  if (folder !== undefined) doc.folder = String(folder);
  if (Array.isArray(tags)) doc.tags = tags.map(String);
  if (favorite !== undefined) doc.favorite = Boolean(favorite);
  if (trashed !== undefined) doc.trashed = Boolean(trashed);
  if (share === true && !doc.sharedToken) doc.sharedToken = `shr_${Math.random().toString(36).slice(2, 12)}`;
  doc.updatedAt = new Date().toISOString();
  writeStore(store);
  res.json({ document: doc });
});

/* ==================== AI DOCUMENT ASSISTANT (GEMINI + OFFLINE HEURISTIC) ==================== */
app.post('/api/ai/analyze', async (req, res) => {
  const { text, question, task } = req.body || {};
  const result = await analyzeDocumentText(String(text || ''), String(question || ''), String(task || 'qa'));
  res.json(result);
});

/* ==================== SERVER PDF UTILITIES ==================== */
app.post('/api/pdf/inspect-signature', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'PDF file required.' });
    return;
  }
  const report = pdfEngine.inspectPdfSignatures(req.file.buffer);
  res.json(report);
});

app.post('/api/pdf/merge', upload.array('files', 20), async (req, res) => {
  const files = (req.files as Express.Multer.File[]) || [];
  if (files.length < 2) {
    res.status(400).json({ error: 'Upload at least 2 PDF files to merge.' });
    return;
  }
  const merged = await pdfEngine.mergePdfDocuments(files.map((f) => f.buffer));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="PDFNexa_Merged.pdf"');
  res.send(Buffer.from(merged));
});

/* ==================== APP INSTALLER & KIT DOWNLOADS ==================== */
const BACKEND_DOWNLOAD_TARGETS: Record<string, { filename: string; mimeType: string; candidates: string[] }> = {
  windows: {
    filename: 'PDFsphere-Windows-Setup.exe',
    mimeType: 'application/octet-stream',
    candidates: ['desktop/dist/PDFsphere-Windows-Setup.exe', 'web/public/downloads/PDFsphere-Windows-Setup.exe'],
  },
  win: {
    filename: 'PDFsphere-Windows-Setup.exe',
    mimeType: 'application/octet-stream',
    candidates: ['desktop/dist/PDFsphere-Windows-Setup.exe', 'web/public/downloads/PDFsphere-Windows-Setup.exe'],
  },
  desktop: {
    filename: 'PDFsphere-Windows-Setup.exe',
    mimeType: 'application/octet-stream',
    candidates: ['desktop/dist/PDFsphere-Windows-Setup.exe', 'web/public/downloads/PDFsphere-Windows-Setup.exe'],
  },
  android: {
    filename: 'PDFsphere-Android.apk',
    mimeType: 'application/vnd.android.package-archive',
    candidates: [
      'mobile/android/app/build/outputs/apk/release/PDFsphere-Android-release.apk',
      'mobile/android/app/build/outputs/apk/debug/PDFsphere-Android-debug.apk',
      'mobile/dist/PDFsphere-Android.apk',
      'web/public/downloads/PDFsphere-Android.apk',
    ],
  },
  apk: {
    filename: 'PDFsphere-Android.apk',
    mimeType: 'application/vnd.android.package-archive',
    candidates: [
      'mobile/android/app/build/outputs/apk/release/PDFsphere-Android-release.apk',
      'mobile/android/app/build/outputs/apk/debug/PDFsphere-Android-debug.apk',
      'mobile/dist/PDFsphere-Android.apk',
      'web/public/downloads/PDFsphere-Android.apk',
    ],
  },
  mac: {
    filename: 'PDFsphere-Mac-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: ['mobile/dist/PDFsphere-Mac-App-Kit.zip', 'web/public/downloads/PDFsphere-Mac-App-Kit.zip'],
  },
  macos: {
    filename: 'PDFsphere-Mac-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: ['mobile/dist/PDFsphere-Mac-App-Kit.zip', 'web/public/downloads/PDFsphere-Mac-App-Kit.zip'],
  },
  iphone: {
    filename: 'PDFsphere-iPhone-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: ['mobile/dist/PDFsphere-iPhone-App-Kit.zip', 'web/public/downloads/PDFsphere-iPhone-App-Kit.zip'],
  },
  ios: {
    filename: 'PDFsphere-iPhone-App-Kit.zip',
    mimeType: 'application/zip',
    candidates: ['mobile/dist/PDFsphere-iPhone-App-Kit.zip', 'web/public/downloads/PDFsphere-iPhone-App-Kit.zip'],
  },
};

app.get('/api/downloads/:platform', (req, res) => {
  const target = BACKEND_DOWNLOAD_TARGETS[String(req.params.platform || '').toLowerCase()];
  if (!target) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'Unknown download platform.' });
    return;
  }
  const repoRoot = path.resolve(__dirname, '..', '..');
  for (const rel of target.candidates) {
    const abs = path.join(repoRoot, rel);
    if (fs.existsSync(abs)) {
      const stat = fs.statSync(abs);
      if (req.query.raw === '1') {
        res.setHeader('Content-Type', 'application/x-pdfsphere-package');
        res.setHeader('Content-Length', String(stat.size));
        res.setHeader('X-File-Size', String(stat.size));
        res.setHeader('X-File-Name', target.filename);
        res.setHeader('Access-Control-Expose-Headers', 'X-File-Size, X-File-Name, Content-Length');
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(abs).pipe(res);
      } else {
        res.download(abs, target.filename);
      }
      return;
    }
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(404).json({ error: `${target.filename} not found on server.` });
});

/* ==================== ADMIN METRICS ==================== */
app.get('/api/admin/metrics', requireAuth, (req, res) => {
  const auth = (req as express.Request & { auth: AuthPayload }).auth;
  if (!isAdminEmail(auth.email)) {
    res.status(403).json({ error: `Admin console metrics are restricted to ${ADMIN_EMAIL}.` });
    return;
  }
  const store = readStore();
  const totalQuotaToday = Object.values(store.quotas).reduce((acc, v) => acc + v, 0);
  res.json({
    adminEmail: ADMIN_EMAIL,
    offlineReleaseWindow: '2 months',
    usersCount: store.users.length,
    plans: {
      free: store.users.filter((u) => u.plan === 'free').length,
      pro: store.users.filter((u) => u.plan === 'pro').length,
      business: store.users.filter((u) => u.plan === 'business').length,
    },
    documentsCount: store.documents.length,
    totalToolRunsTracked: totalQuotaToday,
    recentAuditLogs: store.auditLogs.slice(0, 25),
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`PDFNexa Backend API running on http://localhost:${PORT}`);
  });
}

export default app;
