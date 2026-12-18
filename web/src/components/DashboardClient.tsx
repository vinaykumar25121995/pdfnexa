'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  KeyRound,
  LogOut,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { getApiBase, getStoredAuthToken, setStoredAuthToken } from '@/lib/web-pdf-helpers';
import { ADMIN_EMAIL, saveAdminOfflinePass, useOfflineAccessGuard } from '@/lib/admin-offline-auth';

interface UserInfo {
  id: string;
  email: string;
  name: string;
  role?: string;
  plan?: string;
  verified?: boolean;
  offlineAllowed?: boolean;
}

interface DocItem {
  id: string;
  title: string;
  folder: string;
  tags: string[];
  favorite: boolean;
  trashed: boolean;
  sharedToken?: string | null;
  sizeBytes: number;
  updatedAt: string;
}

interface AdminMetrics {
  usersCount: number;
  plans: { free: number; pro: number; business: number };
  documentsCount: number;
  totalToolRunsTracked: number;
  recentAuditLogs: Array<{ id: string; action: string; details: string; userId?: string; createdAt: string }>;
}

export default function DashboardClient() {
  const searchParams = useSearchParams();
  const initialMode = searchParams.get('mode') === 'signup' ? 'signup' : 'login';
  const { isAdminOfflineUnlocked } = useOfflineAccessGuard();

  const [token, setToken] = useState<string | null>(null);
  const [authTab, setAuthTab] = useState<'login' | 'signup' | 'otp' | 'reset'>(initialMode);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<string | null>(null);

  const [user, setUser] = useState<UserInfo | null>(null);
  const [dashTab, setDashTab] = useState<'library' | 'admin'>('library');
  const [filter, setFilter] = useState<'all' | 'favorites' | 'trash'>('all');
  const [searchQ, setSearchQ] = useState('');
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newFolder, setNewFolder] = useState('Invoices');
  const [newTags, setNewTags] = useState('q2, verified');
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);

  const loadLibrary = useCallback(
    async (tok: string) => {
      try {
        const res = await fetch(
          `${getApiBase()}/api/documents?filter=${filter}&q=${encodeURIComponent(searchQ)}`,
          { headers: { Authorization: `Bearer ${tok}` } },
        );
        if (res.ok) {
          const data = await res.json();
          setDocs(data.documents || []);
        }
      } catch {
        setAuthStatus('Backend API offline on http://localhost:5000 — start backend to sync cloud library.');
      }
    },
    [filter, searchQ],
  );

  const loadAdminMetrics = useCallback(async (tok: string) => {
    try {
      const res = await fetch(`${getApiBase()}/api/admin/metrics`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (res.ok) {
        setMetrics(await res.json());
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const saved = getStoredAuthToken();
    if (saved) {
      setToken(saved);
      void fetch(`${getApiBase()}/api/auth/me`, { headers: { Authorization: `Bearer ${saved}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.user) {
            setUser(data.user);
            saveAdminOfflinePass(data.offlineLicenseToken || null);
          }
        })
        .catch(() => {});
      void loadLibrary(saved);
      void loadAdminMetrics(saved);
    }
  }, [loadLibrary, loadAdminMetrics]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthStatus(null);
    try {
      const res = await fetch(`${getApiBase()}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, name, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthStatus(data.error || 'Registration failed');
        return;
      }
      setStoredAuthToken(data.token);
      setToken(data.token);
      setUser(data.user);
      setDevOtpHint(data.devOtpPreview || null);
      setAuthTab('otp');
      setAuthStatus(`Account created! Enter OTP (${data.devOtpPreview || 'check inbox'}) to verify email.`);
    } catch {
      setAuthStatus('Cannot reach backend at http://localhost:5000. Run "npm --workspace=backend run start".');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthStatus(null);
    try {
      const cleanIdent = email.trim();
      const res = await fetch(`${getApiBase()}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: cleanIdent, email: cleanIdent, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthStatus(data.error || 'Invalid credentials');
        return;
      }
      setStoredAuthToken(data.token);
      saveAdminOfflinePass(data.offlineLicenseToken || null);
      setToken(data.token);
      setUser(data.user);
      void loadLibrary(data.token);
      void loadAdminMetrics(data.token);
    } catch {
      setAuthStatus('Cannot reach backend at http://localhost:5000. Run "npm --workspace=backend run start".');
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(`${getApiBase()}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code: otpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthStatus(data.error || 'Verification failed');
        return;
      }
      setUser((prev) => (prev ? { ...prev, verified: true } : prev));
      setAuthStatus('Email verified! Opening library...');
      if (token) {
        void loadLibrary(token);
        void loadAdminMetrics(token);
      }
    } catch {
      setAuthStatus('Backend unreachable');
    }
  };

  const handleRequestReset = async () => {
    try {
      const res = await fetch(`${getApiBase()}/api/auth/request-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      setDevOtpHint(data.devOtpPreview || null);
      setAuthStatus(`Reset OTP generated${data.devOtpPreview ? `: ${data.devOtpPreview}` : ''}`);
    } catch {
      setAuthStatus('Backend unreachable');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(`${getApiBase()}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code: otpCode, newPassword: password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthStatus(data.error || 'Reset failed');
        return;
      }
      setAuthTab('login');
      setAuthStatus('Password updated! You can log in now.');
    } catch {
      setAuthStatus('Backend unreachable');
    }
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !newTitle.trim()) return;
    await fetch(`${getApiBase()}/api/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        title: newTitle.trim(),
        folder: newFolder,
        tags: newTags.split(',').map((t) => t.trim()).filter(Boolean),
        sizeBytes: 128400,
      }),
    });
    setNewTitle('');
    void loadLibrary(token);
    void loadAdminMetrics(token);
  };

  const patchDoc = async (id: string, body: Record<string, unknown>) => {
    if (!token) return;
    await fetch(`${getApiBase()}/api/documents/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    void loadLibrary(token);
  };

  const handleLogout = () => {
    setStoredAuthToken(null);
    setToken(null);
    setUser(null);
    setDocs([]);
  };

  if (!token) {
    return (
      <main className="max-w-md mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
          <div className="bg-slate-900 text-white p-6 space-y-2">
            <img src="/pdfsphere-logo.png" alt="PDFsphere" className="h-7 w-auto object-contain bg-white rounded-lg px-2 py-1" />
            <h1 className="text-xl font-black">PDFsphere Account</h1>
            <p className="text-xs text-slate-300 mt-1">
              Sign in for cloud library sync, share links, or Admin offline access. All web PDF tools are 100% free online.
            </p>
          </div>

          <div className="flex border-b border-slate-200 text-xs font-bold">
            {(
              [
                { id: 'login', label: 'Login' },
                { id: 'signup', label: 'Sign Up' },
                { id: 'reset', label: 'Reset Password' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setAuthTab(t.id);
                  setAuthStatus(null);
                }}
                className={`flex-1 py-3 cursor-pointer ${
                  authTab === t.id ? 'border-b-2 border-blue-600 text-blue-600 bg-blue-50/40' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-6 space-y-4">
            {authStatus && (
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-900">
                {authStatus}
              </div>
            )}

            {authTab === 'login' && (
              <form onSubmit={handleLogin} className="space-y-3">
                <input
                  type="text"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email, Mobile, youtube channel link, or linkedin id"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full px-3.5 py-2.5 pr-10 border border-slate-300 rounded-xl text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm cursor-pointer">
                  Sign In
                </button>
              </form>
            )}

            {authTab === 'signup' && (
              <form onSubmit={handleRegister} className="space-y-3">
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Work Email"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Choose Password (min 6 chars)"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
                <button type="submit" className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm cursor-pointer">
                  Create Free Account
                </button>
              </form>
            )}

            {authTab === 'otp' && (
              <form onSubmit={handleVerifyOtp} className="space-y-3">
                {devOtpHint && (
                  <div className="text-xs font-mono bg-emerald-50 border border-emerald-200 text-emerald-800 p-2.5 rounded-lg">
                    Local Dev OTP Code: <strong>{devOtpHint}</strong>
                  </div>
                )}
                <input
                  type="text"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="Enter 6-digit OTP"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
                <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer">
                  Verify Email OTP
                </button>
              </form>
            )}

            {authTab === 'reset' && (
              <form onSubmit={handleResetPassword} className="space-y-3">
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Account email"
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void handleRequestReset()}
                    className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                  >
                    Send OTP
                  </button>
                </div>
                {devOtpHint && (
                  <div className="text-xs font-mono bg-amber-50 border border-amber-200 text-amber-800 p-2 rounded">
                    Local Dev Reset OTP: <strong>{devOtpHint}</strong>
                  </div>
                )}
                <input
                  type="text"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="6-digit Reset OTP"
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="New Password"
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                />
                <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-bold text-sm cursor-pointer">
                  Reset Password
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-7xl mx-auto px-4 py-8 space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black">
            <UserCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-black text-lg text-slate-900">
              {user?.name || 'PDFsphere Member'} • Cloud Document Library
            </h1>
            <p className="text-xs text-slate-500">
              {user?.email || 'Authenticated Session'} • Access:{' '}
              <strong className="text-emerald-600 uppercase">Free Online Unlimited</strong>
              {isAdminOfflineUnlocked && (
                <span className="ml-2 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                  Admin Offline Unlocked ({ADMIN_EMAIL})
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setDashTab('library')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              dashTab === 'library' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <FolderOpen className="w-4 h-4" /> My Library
          </button>
          <button
            onClick={() => {
              setDashTab('admin');
              if (token) void loadAdminMetrics(token);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              dashTab === 'admin' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <Activity className="w-4 h-4" /> Admin Metrics
          </button>
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-violet-600 text-white"
          >
            <ShieldCheck className="w-4 h-4" /> Admin App
          </Link>
          <Link
            href="/workspace"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white"
          >
            <FileText className="w-4 h-4" /> Open PDF Studio
          </Link>
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
          >
            <LogOut className="w-4 h-4" /> Logout
          </button>
        </div>
      </div>

      {authTab === 'otp' && devOtpHint && (
        <form onSubmit={handleVerifyOtp} className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center gap-3 text-xs">
          <KeyRound className="w-4 h-4 text-emerald-700" />
          <span className="font-bold text-emerald-900">Verify email with OTP ({devOtpHint}):</span>
          <input
            type="text"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value)}
            placeholder="6-digit code"
            className="px-3 py-1.5 bg-white border border-emerald-300 rounded-lg"
          />
          <button type="submit" className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">
            Confirm OTP
          </button>
        </form>
      )}

      {dashTab === 'library' ? (
        <div className="space-y-5">
          {/* Create Document Entry */}
          <form onSubmit={handleCreateDoc} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap gap-3 items-center shadow-xs">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Register new PDF document name (e.g. Q3_Invoice_Signed.pdf)"
              className="flex-1 min-w-56 px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <select
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            >
              <option>General</option>
              <option>Invoices</option>
              <option>Contracts</option>
              <option>Resumes</option>
            </select>
            <input
              type="text"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="Tags (comma separated)"
              className="w-44 px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
            <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold cursor-pointer">
              <Plus className="w-4 h-4" /> Save Entry
            </button>
          </form>

          {/* Filters & Search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              {(['all', 'favorites', 'trash'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold capitalize cursor-pointer ${
                    filter === f ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="relative w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search title, folder or tag..."
                className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-xl text-sm"
              />
            </div>
          </div>

          {/* Documents Grid */}
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {docs.map((doc) => (
              <div key={doc.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold uppercase text-blue-600">{doc.folder}</div>
                    <h3 className="font-extrabold text-slate-900 text-sm">{doc.title}</h3>
                  </div>
                  <button
                    onClick={() => void patchDoc(doc.id, { favorite: !doc.favorite })}
                    className={`p-1.5 rounded-lg cursor-pointer ${doc.favorite ? 'text-amber-500 bg-amber-50' : 'text-slate-400 hover:bg-slate-100'}`}
                    title="Toggle Favorite"
                  >
                    <Star className="w-4 h-4 fill-current" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  {doc.tags.map((t) => (
                    <span key={t} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                      #{t}
                    </span>
                  ))}
                </div>

                {doc.sharedToken && (
                  <div className="text-[11px] font-mono bg-emerald-50 border border-emerald-200 text-emerald-800 px-2.5 py-1 rounded">
                    Share Token: {doc.sharedToken}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                  <Link href="/workspace" className="font-bold text-blue-600 hover:underline">
                    Edit in Studio →
                  </Link>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => void patchDoc(doc.id, { share: true })}
                      className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                      title="Generate Share Link"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => void patchDoc(doc.id, { trashed: !doc.trashed })}
                      className="p-1.5 rounded-lg hover:bg-red-50 text-red-600 cursor-pointer"
                      title={doc.trashed ? 'Restore' : 'Move to Trash'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {docs.length === 0 && (
              <div className="col-span-full py-12 text-center bg-white border border-dashed border-slate-300 rounded-2xl text-sm text-slate-500">
                No documents match this filter yet. Add one above or open the PDF Studio!
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <div className="text-xs font-bold text-slate-500">Registered Users</div>
              <div className="text-3xl font-black mt-1">{metrics?.usersCount ?? 0}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <div className="text-xs font-bold text-slate-500">Stored Cloud Docs</div>
              <div className="text-3xl font-black mt-1">{metrics?.documentsCount ?? 0}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <div className="text-xs font-bold text-slate-500">Guest Tool Runs Today</div>
              <div className="text-3xl font-black mt-1">{metrics?.totalToolRunsTracked ?? 0}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <div className="text-xs font-bold text-slate-500">Pro / Business Accounts</div>
              <div className="text-3xl font-black mt-1">
                {(metrics?.plans.pro || 0) + (metrics?.plans.business || 0)}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <h3 className="font-extrabold text-sm text-slate-900 mb-3 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-purple-600" /> Recent Audit & Security Events
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              {(metrics?.recentAuditLogs || []).map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-slate-800">{log.action}</span>{' '}
                    <span className="text-slate-500">{log.details}</span>
                  </div>
                  <span className="text-slate-400 font-mono">{log.createdAt}</span>
                </div>
              ))}
              {(!metrics || metrics.recentAuditLogs.length === 0) && (
                <div className="py-4 text-slate-500">No audit events recorded yet.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
