import fs from 'fs';
import path from 'path';

export const ADMIN_EMAIL = 'vinay22y95@gmail.com';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: 'user' | 'admin';
  plan: 'free' | 'pro' | 'business';
  verified: boolean;
  mobile?: string;
  youtubeChannelLink?: string;
  linkedinId?: string;
  createdAt: string;
}

export interface OtpRecord {
  email: string;
  code: string;
  purpose: 'verify' | 'reset';
  expiresAt: number;
}

export interface DocumentRecord {
  id: string;
  userId: string;
  title: string;
  folder: string;
  tags: string[];
  sizeBytes: number;
  favorite: boolean;
  trashed: boolean;
  sharedToken?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  userId?: string;
  deviceId?: string;
  action: string;
  details: string;
  createdAt: string;
}

export interface StoreSchema {
  users: UserRecord[];
  otps: OtpRecord[];
  quotas: Record<string, number>;
  documents: DocumentRecord[];
  auditLogs: AuditLogRecord[];
}

function getDataPaths() {
  const envDir = process.env.PDFNEXA_DATA_DIR || process.env.PDFFORWORK_DATA_DIR;
  const dir = envDir
    ? path.resolve(envDir)
    : path.resolve(__dirname, '..', 'data');
  return { dir, storePath: path.join(dir, 'store.json') };
}

const DEFAULT_STORE: StoreSchema = {
  users: [],
  otps: [],
  quotas: {},
  documents: [],
  auditLogs: [],
};

export function readStore(): StoreSchema {
  const { dir, storePath } = getDataPaths();
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(storePath)) {
    fs.writeFileSync(storePath, JSON.stringify(DEFAULT_STORE, null, 2));
    return structuredClone(DEFAULT_STORE);
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return {
      users: parsed.users || [],
      otps: parsed.otps || [],
      quotas: parsed.quotas || {},
      documents: parsed.documents || [],
      auditLogs: parsed.auditLogs || [],
    };
  } catch {
    return structuredClone(DEFAULT_STORE);
  }
}

export function writeStore(store: StoreSchema): void {
  const { dir, storePath } = getDataPaths();
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${storePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2));
  fs.renameSync(tmpPath, storePath);
}

export function appendAuditLog(action: string, details: string, userId?: string, deviceId?: string): void {
  const store = readStore();
  store.auditLogs.unshift({
    id: `log_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    userId,
    deviceId,
    action,
    details,
    createdAt: new Date().toISOString(),
  });
  store.auditLogs = store.auditLogs.slice(0, 500);
  writeStore(store);
}

export function getTodayQuotaKey(deviceId: string): string {
  const today = new Date().toISOString().slice(0, 10);
  return `${deviceId || 'anonymous'}_${today}`;
}
