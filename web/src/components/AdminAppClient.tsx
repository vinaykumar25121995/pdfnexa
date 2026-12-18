'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Save,
  ShieldCheck,
  Smartphone,
  Unlock,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react';
import {
  OFFLINE_LOCK_MESSAGE,
  readRawAdminOfflinePass,
  saveAdminOfflinePass,
  useOfflineAccessGuard,
} from '@/lib/admin-offline-auth';
import { getApiBase, getStoredAuthToken, setStoredAuthToken } from '@/lib/web-pdf-helpers';
import { APP_DOWNLOAD_CATALOG, downloadAppPackage } from '@/lib/app-downloads';

interface AdminMetrics {
  offlineReleaseWindow?: string;
  usersCount: number;
  documentsCount: number;
  totalToolRunsTracked: number;
  recentAuditLogs: Array<{ id: string; action: string; details: string; createdAt: string }>;
}

export default function AdminAppClient() {
  const { isOnline, isAdminOfflineUnlocked, adminEmail, expiresAt, refresh } = useOfflineAccessGuard();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isErrorMsg, setIsErrorMsg] = useState(false);
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);

  const [aliasMobile, setAliasMobile] = useState('');
  const [aliasYoutube, setAliasYoutube] = useState('');
  const [aliasLinkedin, setAliasLinkedin] = useState('');
  const [aliasSavedMsg, setAliasSavedMsg] = useState<string | null>(null);
  const [dlProgressMsg, setDlProgressMsg] = useState<string | null>(null);
  const [dlIsError, setDlIsError] = useState(false);

  const handleAdminAppDownload = async (id: 'windows' | 'mac' | 'android' | 'iphone') => {
    const item = APP_DOWNLOAD_CATALOG.find((a) => a.id === id);
    if (!item) return;
    setDlIsError(false);
    setDlProgressMsg(item.note);
    try {
      const bytes = await downloadAppPackage(item, (pct, rec) => {
        setDlProgressMsg(`Downloading ${item.filename}: ${pct ?? 0}% (${(rec / (1024 * 1024)).toFixed(1)} MB)`);
      });
      setDlProgressMsg(`Saved ${item.filename} (${(bytes / (1024 * 1024)).toFixed(1)} MB)`);
    } catch (err) {
      setDlIsError(true);
      setDlProgressMsg(err instanceof Error ? err.message : 'Download failed');
    }
  };

  const loadMetrics = useCallback(async (tok: string) => {
    try {
      const res = await fetch(`${getApiBase()}/api/admin/metrics`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (res.ok) setMetrics(await res.json());
    } catch {
      // Offline mode: metrics unavailable while offline; Admin Offline Pass still works
    }
  }, []);

  useEffect(() => {
    const tok = getStoredAuthToken();
    if (tok && isOnline) {
      void fetch(`${getApiBase()}/api/auth/me`, { headers: { Authorization: `Bearer ${tok}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.offlineLicenseToken) {
            saveAdminOfflinePass(data.offlineLicenseToken);
            if (data.user) {
              setAliasMobile(data.user.mobile || '');
              setAliasYoutube(data.user.youtubeChannelLink || '');
              setAliasLinkedin(data.user.linkedinId || '');
            }
            void loadMetrics(tok);
          }
        })
        .catch(() => {});
    }
  }, [isOnline, loadMetrics]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setIsErrorMsg(false);
    const cleanIdent = identifier.trim();
    if (!cleanIdent) {
      setIsErrorMsg(true);
      setStatusMsg('Please enter your Authorized Admin Email / Mobile / youtube channel link / linkedin id.');
      return;
    }
    const apiBase = getApiBase();
    try {
      const res = await fetch(`${apiBase}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: cleanIdent, email: cleanIdent, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setIsErrorMsg(true);
        setStatusMsg(data.error || 'Invalid credentials.');
        return;
      }
      if (!data.offlineLicenseToken) {
        setIsErrorMsg(true);
        setStatusMsg('This account is not authorized for Offline Admin access.');
        return;
      }
      setStoredAuthToken(data.token);
      saveAdminOfflinePass(data.offlineLicenseToken);
      setIdentifier('');
      setPassword('');
      if (data.user) {
        setAliasMobile(data.user.mobile || '');
        setAliasYoutube(data.user.youtubeChannelLink || '');
        setAliasLinkedin(data.user.linkedinId || '');
      }
      setIsErrorMsg(false);
      setStatusMsg('Admin signed in! Offline Mode is now UNLOCKED on this browser & ready for Offline Export.');
      refresh();
      void loadMetrics(data.token);
    } catch {
      setIsErrorMsg(true);
      setStatusMsg(`Cannot reach backend at ${apiBase}. Log in once while connected to unlock offline pass.`);
    }
  };

  const handleSaveAliases = async (e: React.FormEvent) => {
    e.preventDefault();
    setAliasSavedMsg(null);
    const tok = getStoredAuthToken();
    if (!tok) {
      setAliasSavedMsg('Connect online cleanly to update saved login aliases.');
      return;
    }
    try {
      const res = await fetch(`${getApiBase()}/api/admin/identifiers`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
        body: JSON.stringify({
          mobile: aliasMobile.trim(),
          youtubeChannelLink: aliasYoutube.trim(),
          linkedinId: aliasLinkedin.trim(),
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        setAliasSavedMsg(d.error || 'Could not save identifiers.');
        return;
      }
      setAliasSavedMsg('Saved Mobile / youtube channel link / linkedin id for Admin login.');
    } catch {
      setAliasSavedMsg('Backend unreachable while offline.');
    }
  };

  const handleRequestAdminReset = async () => {
    setStatusMsg(null);
    setIsErrorMsg(false);
    try {
      const res = await fetch(`${getApiBase()}/api/auth/request-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), email: identifier.trim().toLowerCase() }),
      });
      const data = await res.json();
      setDevOtpHint(data.devOtpPreview || null);
      setStatusMsg(`OTP code generated${data.devOtpPreview ? `: ${data.devOtpPreview}` : '. Check your email.'}`);
    } catch {
      setIsErrorMsg(true);
      setStatusMsg('Connect online to request a password reset OTP.');
    }
  };

  const handleResetAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setIsErrorMsg(false);
    try {
      const res = await fetch(`${getApiBase()}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          email: identifier.trim().toLowerCase(),
          code: otpCode,
          newPassword: password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setIsErrorMsg(true);
        setStatusMsg(data.error || 'Password reset failed.');
        return;
      }
      setMode('login');
      setPassword('');
      setOtpCode('');
      setStatusMsg('Admin password updated! Sign in below to activate offline access.');
    } catch {
      setIsErrorMsg(true);
      setStatusMsg('Backend unreachable while offline.');
    }
  };

  const downloadOfflineLicenseFile = () => {
    const token = readRawAdminOfflinePass();
    if (!token) return;
    const blob = new Blob(
      [JSON.stringify({ app: 'PDFsphere', email: adminEmail || '', offlineLicenseToken: token, exportedAt: new Date().toISOString() }, null, 2)],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pdfsphere-admin-offline-license.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleAdminLogout = () => {
    setStoredAuthToken(null);
    saveAdminOfflinePass(null);
    setMetrics(null);
    setIdentifier('');
    setPassword('');
    setStatusMsg('Signed out & cleared offline license from this browser.');
    refresh();
  };

  return (
    <main className="max-w-6xl mx-auto px-4 py-10 space-y-8">
      {/* Header Banner */}
      <section className="bg-slate-950 text-white rounded-3xl p-7 border border-slate-800 shadow-2xl flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex items-center gap-3">
            <div className="bg-white rounded-xl px-2.5 py-1.5 shadow-sm inline-flex items-center">
              <img src="/pdfsphere-logo.png" alt="PDFsphere" className="h-7 w-auto object-contain" />
            </div>
            <span className="px-3 py-1 rounded-full bg-violet-600/30 border border-violet-400/40 text-violet-200 text-xs font-extrabold uppercase tracking-wider">
              Admin App Console
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            PDFsphere Admin App • Offline Control Center
          </h1>
          <p className="text-xs md:text-sm text-slate-300 leading-relaxed">
            <strong>Next-generation PDF platform</strong> — Every user gets unlimited access to all PDF tools <strong>for free online</strong>. Free offline mode is scheduled for release in <strong>2 months</strong>. Authorized Admin can sign in below to unlock <strong>full offline usage</strong> on web &amp; desktop apps right now.
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 min-w-[260px] space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-400">Connectivity</span>
            <span className={`inline-flex items-center gap-1 ${isOnline ? 'text-emerald-400' : 'text-amber-400'}`}>
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-400">Offline Entitlement</span>
            <span className={`inline-flex items-center gap-1 ${isAdminOfflineUnlocked ? 'text-emerald-400' : 'text-rose-400'}`}>
              {isAdminOfflineUnlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {isAdminOfflineUnlocked ? 'Admin Unlocked' : 'Locked'}
            </span>
          </div>
          {isAdminOfflineUnlocked && expiresAt && (
            <div className="text-[11px] text-slate-400">
              Active for <strong>{adminEmail}</strong> until {new Date(expiresAt).toLocaleDateString()}
            </div>
          )}
        </div>
      </section>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Admin Sign-In / Offline License */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="font-black text-base text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-red-600" />
                Admin Offline Activation
              </h2>
              <p className="text-xs text-slate-500">Enter your Authorized Admin credentials</p>
            </div>
            {isAdminOfflineUnlocked && (
              <button
                type="button"
                onClick={handleAdminLogout}
                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Lock / Sign Out
              </button>
            )}
          </div>

          {statusMsg && (
            <div className={`p-3 rounded-xl border text-xs font-semibold ${isErrorMsg ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-blue-50 border-blue-200 text-blue-900'}`}>
              {statusMsg}
            </div>
          )}

          {isAdminOfflineUnlocked ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                <div className="flex items-center gap-2 font-extrabold text-sm text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Admin Offline Access Active
                </div>
                <p className="text-xs text-emerald-800">
                  Signed in as <strong>{adminEmail}</strong>. Even with Wi-Fi disconnected, you can open the Workspace, edit text/images, run OCR, verify signatures, and use the AI Assistant offline.
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <Link
                  href="/workspace"
                  className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold flex items-center justify-center gap-2"
                >
                  <Wrench className="w-4 h-4" /> Launch Offline-Ready PDF Workspace
                </Link>
                <button
                  type="button"
                  onClick={downloadOfflineLicenseFile}
                  className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-sky-400" /> Export Desktop/Mobile Offline License (.json)
                </button>
              </div>

              <form onSubmit={handleSaveAliases} className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                <div className="font-extrabold text-slate-800">Alternative Admin Sign-In Identifiers</div>
                <input
                  type="text"
                  value={aliasMobile}
                  onChange={(e) => setAliasMobile(e.target.value)}
                  placeholder="Mobile number (optional)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={aliasYoutube}
                  onChange={(e) => setAliasYoutube(e.target.value)}
                  placeholder="youtube channel link (optional)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={aliasLinkedin}
                  onChange={(e) => setAliasLinkedin(e.target.value)}
                  placeholder="linkedin id / URL (optional)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Save Admin Identifiers
                </button>
                {aliasSavedMsg && <div className="text-[11px] font-semibold text-emerald-700">{aliasSavedMsg}</div>}
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex gap-2 text-xs font-bold bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className={`flex-1 py-2 rounded-lg cursor-pointer ${mode === 'login' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600'}`}
                >
                  Admin Login
                </button>
                <button
                  type="button"
                  onClick={() => setMode('reset')}
                  className={`flex-1 py-2 rounded-lg cursor-pointer ${mode === 'reset' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600'}`}
                >
                  Set / Reset Password
                </button>
              </div>

              {mode === 'login' ? (
                <form onSubmit={handleAdminLogin} autoComplete="off" className="space-y-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">
                      Authorized Admin Email / Mobile / youtube channel link / linkedin id
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Enter Email, Mobile, youtube channel link, or linkedin id"
                      autoComplete="off"
                      className="mt-1 w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Admin Password</label>
                    <div className="relative mt-1">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter Admin password"
                        autoComplete="new-password"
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
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm cursor-pointer"
                  >
                    Sign In &amp; Unlock Offline App
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetAdminPassword} autoComplete="off" className="space-y-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">
                      Authorized Admin Email / Mobile / youtube channel link / linkedin id
                    </label>
                    <div className="flex gap-2 mt-1">
                      <input
                        type="text"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="Enter Email, Mobile, youtube channel link, or linkedin id"
                        autoComplete="off"
                        className="flex-1 px-3 py-2 border border-slate-300 rounded-xl text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => void handleRequestAdminReset()}
                        className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                      >
                        Send OTP
                      </button>
                    </div>
                  </div>
                  {devOtpHint && (
                    <div className="text-xs font-mono bg-amber-50 border border-amber-200 text-amber-800 p-2 rounded">
                      OTP Code: <strong>{devOtpHint}</strong>
                    </div>
                  )}
                  <input
                    type="text"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="6-digit OTP"
                    className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="New Admin Password (min 6 chars)"
                    autoComplete="new-password"
                    className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-bold text-sm cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    <KeyRound className="w-4 h-4" /> Save New Admin Password
                  </button>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Right: Platform Policy & App Builds */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 shadow-xs">
            <h2 className="font-black text-base text-slate-900 flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-blue-600" />
              Access Rules &amp; Cross-Platform App Suite
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">{OFFLINE_LOCK_MESSAGE}</p>
            <div className="grid sm:grid-cols-2 gap-3 pt-1 text-xs">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="font-extrabold text-emerald-900">Website (Free Online)</div>
                <div className="text-emerald-800 mt-0.5">All PDF tools free &amp; unlimited when connected to internet.</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <div className="font-extrabold text-amber-900">Public Offline Mode</div>
                <div className="text-amber-800 mt-0.5">Locked for free users until next release (in 2 months).</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div>
                  <div className="font-extrabold text-slate-900">Desktop &amp; Mac App</div>
                  <div className="text-slate-700 mt-0.5">Includes built-in Admin App offline unlock for authorized Admin.</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-download-id="windows"
                    onClick={() => void handleAdminAppDownload('windows')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> Windows (.exe)
                  </button>
                  <button
                    type="button"
                    data-download-id="mac"
                    onClick={() => void handleAdminAppDownload('mac')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> Mac Kit (.zip)
                  </button>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div>
                  <div className="font-extrabold text-slate-900">Android &amp; iPhone App</div>
                  <div className="text-slate-700 mt-0.5">Unified PDFsphere platform app icon and mobile bundles ready for download.</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-download-id="android"
                    onClick={() => void handleAdminAppDownload('android')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> Android (.apk)
                  </button>
                  <button
                    type="button"
                    data-download-id="iphone"
                    onClick={() => void handleAdminAppDownload('iphone')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> iPhone Kit (.zip)
                  </button>
                </div>
              </div>
            </div>
            {dlProgressMsg && (
              <div
                className={`text-xs font-semibold rounded-lg px-3 py-2 border ${
                  dlIsError
                    ? 'text-red-700 bg-red-50 border-red-200'
                    : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                }`}
              >
                {dlProgressMsg}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
            <h2 className="font-black text-base text-slate-900 flex items-center gap-2">
              <Activity className="w-5 h-5 text-purple-600" />
              Platform Telemetry &amp; Audit Logs
            </h2>
            {metrics ? (
              <>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500">Users</div>
                    <div className="text-2xl font-black">{metrics.usersCount}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500">Library Docs</div>
                    <div className="text-2xl font-black">{metrics.documentsCount}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500">Tool Runs</div>
                    <div className="text-2xl font-black">{metrics.totalToolRunsTracked}</div>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 text-xs max-h-48 overflow-y-auto">
                  {metrics.recentAuditLogs.slice(0, 8).map((l) => (
                    <div key={l.id} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 truncate">{l.action}: {l.details}</span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">{l.createdAt.slice(0, 19)}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-500">
                Sign in as Authorized Admin while online to view live user telemetry and security audit logs.
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
