'use client';

import { useCallback, useEffect, useState } from 'react';

export const ADMIN_EMAIL = 'vinay22y95@gmail.com';
export const ADMIN_OFFLINE_PASS_KEY = 'pdfnexa_admin_offline_pass_v1';
export const AUTH_CHANGED_EVENT = 'pdfnexa-auth-changed';

export const OFFLINE_LOCK_TITLE = 'Offline Mode Locked — Coming in 2 Months';
export const OFFLINE_LOCK_MESSAGE =
  'Use every PDFsphere tool 100% free while connected to the internet! Free offline usage is not available yet and will launch in our upcoming update after 2 months. Reconnect online to continue free, or sign in via Admin App for offline access.';

export interface DecodedOfflinePass {
  valid: boolean;
  email: string | null;
  expiresAt: number | null;
}

function decodeBase64Url(input: string): string {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '==='.slice((b64.length + 3) % 4);
  if (typeof window !== 'undefined' && typeof window.atob === 'function') {
    return decodeURIComponent(
      Array.from(window.atob(padded))
        .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    );
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function decodeOfflinePassToken(token: string | null): DecodedOfflinePass {
  if (!token || typeof token !== 'string') return { valid: false, email: null, expiresAt: null };
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, email: null, expiresAt: null };
  try {
    const payload = JSON.parse(decodeBase64Url(parts[1])) as {
      email?: string;
      role?: string;
      offlineAllowed?: boolean;
      exp?: number;
      app?: string;
    };
    const email = String(payload.email || '').trim().toLowerCase();
    const expMs = typeof payload.exp === 'number' ? payload.exp * 1000 : 0;
    const valid =
      email === ADMIN_EMAIL &&
      payload.role === 'admin' &&
      payload.offlineAllowed === true &&
      (payload.app === 'PDFNexa' || payload.app === 'PDFsphere') &&
      expMs > Date.now();
    return { valid, email: valid ? email : null, expiresAt: valid ? expMs : null };
  } catch {
    return { valid: false, email: null, expiresAt: null };
  }
}

export function getActiveAdminOfflinePass(): DecodedOfflinePass {
  if (typeof window === 'undefined') return { valid: false, email: null, expiresAt: null };
  const token = window.localStorage.getItem(ADMIN_OFFLINE_PASS_KEY);
  return decodeOfflinePassToken(token);
}

export function saveAdminOfflinePass(offlineLicenseToken: string | null): void {
  if (typeof window === 'undefined') return;
  if (offlineLicenseToken && decodeOfflinePassToken(offlineLicenseToken).valid) {
    window.localStorage.setItem(ADMIN_OFFLINE_PASS_KEY, offlineLicenseToken);
  } else {
    window.localStorage.removeItem(ADMIN_OFFLINE_PASS_KEY);
  }
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

export function readRawAdminOfflinePass(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(ADMIN_OFFLINE_PASS_KEY);
}

export function useOfflineAccessGuard() {
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [adminPass, setAdminPass] = useState<DecodedOfflinePass>({ valid: false, email: null, expiresAt: null });

  const refresh = useCallback(() => {
    const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
    setIsOnline(onlineNow);
    setAdminPass(getActiveAdminOfflinePass());
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    window.addEventListener(AUTH_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      window.removeEventListener(AUTH_CHANGED_EVENT, refresh);
    };
  }, [refresh]);

  const isAdminOfflineUnlocked = adminPass.valid;
  const canUseToolsNow = isOnline || isAdminOfflineUnlocked;

  return {
    isOnline,
    isAdminOfflineUnlocked,
    adminEmail: adminPass.email,
    expiresAt: adminPass.expiresAt,
    canUseToolsNow,
    offlineBlocked: !canUseToolsNow,
    refresh,
  };
}
