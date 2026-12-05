import type { DevLaunchMode } from './admin';

const API_BASE = 'https://sanskara-token-gate.ishaanroshanvt.workers.dev';
const UNLOCKED_STORAGE_KEY = 'sfc_browser_unlocked_v1';
const VERIFIED_NAME_KEY = 'sfc_verified_name_v1';
const VERIFIED_INSTA_KEY = 'sfc_verified_instagram_v1';

export function getLocalIdentity(): { name: string; instagram: string } {
  try {
    return {
      name: localStorage.getItem(VERIFIED_NAME_KEY) || 'Player',
      instagram: localStorage.getItem(VERIFIED_INSTA_KEY) || '',
    };
  } catch {
    return { name: 'Player', instagram: '' };
  }
}

function getStoredVerifiedName(): string | null {
  try {
    return localStorage.getItem(VERIFIED_NAME_KEY);
  } catch {
    return null;
  }
}
const TOKEN_HASH_KEY = 'sfc_unlock_token_hash_v1';
const DEV_LAUNCH_KEY = 'sfc_dev_launch';

export interface AccountProgress {
  playerId?: string;
  roundIndex?: number;
  wins?: number;
  completed?: boolean;
  updatedAt?: string;
}

export async function loadAccountProgress(): Promise<AccountProgress | null> {
  const hash = getStoredTokenHash();
  if (!hash) return null;
  try {
    const res = await fetch(`${API_BASE}/progress/get`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hash }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; progress?: AccountProgress | null };
    return data.ok ? data.progress ?? null : null;
  } catch {
    return null;
  }
}

export async function saveAccountProgress(progress: AccountProgress): Promise<void> {
  const hash = getStoredTokenHash();
  if (!hash) return;
  try {
    await fetch(`${API_BASE}/progress/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hash, progress }),
    });
  } catch {
    // Ignore offline errors
  }
}

export async function addAccountPoints(delta: number): Promise<void> {
  const hash = getStoredTokenHash();
  if (!hash || delta <= 0) return;
  try {
    await fetch(`${API_BASE}/points/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hash, delta }),
    });
  } catch {
    // Ignore offline errors
  }
}

export interface LeaderboardEntry {
  name: string;
  instagram?: string;
  points: number;
}

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  try {
    const res = await fetch(`${API_BASE}/leaderboard`);
    if (!res.ok) return [];
    const data = (await res.json()) as { ok?: boolean; entries?: LeaderboardEntry[] };
    return data.ok && Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return [];
  }
}

function consumeDevLaunch(): DevLaunchMode | null {
  try {
    const val = sessionStorage.getItem(DEV_LAUNCH_KEY);
    if (val === 'swami' || val === 'boss') {
      sessionStorage.removeItem(DEV_LAUNCH_KEY);
      return val;
    }
  } catch {
    // ignore
  }
  return null;
}

function getStoredTokenHash(): string | null {
  try {
    if (localStorage.getItem(UNLOCKED_STORAGE_KEY) !== '1') return null;
    return localStorage.getItem(TOKEN_HASH_KEY);
  } catch {
    return null;
  }
}

function markBrowserUnlocked(firstName: string, tokenHash: string, instagram = ''): void {
  try {
    localStorage.setItem(UNLOCKED_STORAGE_KEY, '1');
    localStorage.setItem(VERIFIED_NAME_KEY, firstName);
    if (instagram) localStorage.setItem(VERIFIED_INSTA_KEY, instagram);
    localStorage.setItem(TOKEN_HASH_KEY, tokenHash);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

let heartbeatStarted = false;
function startHeartbeat(hash: string): void {
  if (heartbeatStarted || !hash) return;
  heartbeatStarted = true;
  const ping = () => {
    if (document.visibilityState === 'hidden') return;
    void fetch(`${API_BASE}/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hash, name: getStoredVerifiedName() ?? undefined }),
    }).catch(() => {});
  };
  ping();
  window.setInterval(ping, 45_000);
  document.addEventListener('visibilitychange', ping);
}

function clearBrowserUnlock(): void {
  try {
    localStorage.removeItem(UNLOCKED_STORAGE_KEY);
    localStorage.removeItem(VERIFIED_NAME_KEY);
    localStorage.removeItem(TOKEN_HASH_KEY);
  } catch {
    // ignore
  }
}

async function isTokenStillActive(hash: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hash, name: getStoredVerifiedName() ?? undefined }),
    });
    if (res.status === 403 || res.status === 401) {
      return false;
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
    return res.ok ? Boolean(data.ok) : true;
  } catch {
    // If offline/network error, don't spuriously wipe local unlock
    return true;
  }
}

function promptIdentity(): Promise<{ firstName: string; instagram: string }> {
  const nameGate = document.getElementById('nameGate');
  const nameForm = document.getElementById('nameGateForm') as HTMLFormElement | null;
  const nameInput = document.getElementById('nameGateInput') as HTMLInputElement | null;
  const instaInput = document.getElementById('instaGateInput') as HTMLInputElement | null;
  const nameError = document.getElementById('nameGateError');

  if (!nameGate || !nameForm || !nameInput || !instaInput || !nameError) {
    return Promise.resolve({ firstName: 'Fighter', instagram: '' });
  }

  nameGate.classList.remove('hidden');
  nameInput.focus();

  return new Promise((resolve) => {
    nameForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const firstName = nameInput.value.trim();
      const instagram = instaInput.value.trim().replace(/^@+/, '');
      if (!firstName) {
        nameError.textContent = 'Please enter your first name.';
        nameInput.focus();
        return;
      }
      if (!/^[a-zA-Z0-9._]{1,30}$/.test(instagram)) {
        nameError.textContent = 'Please enter a valid Instagram username (letters, numbers, . or _).';
        instaInput.focus();
        return;
      }
      nameGate.classList.add('hidden');
      resolve({ firstName, instagram });
    });
  });
}

function promptDisclaimer(): Promise<void> {
  const screen = document.getElementById('disclaimer');
  const btn = document.getElementById('btnDisclaimerOk') as HTMLButtonElement | null;
  if (!screen || !btn) return Promise.resolve();

  screen.classList.remove('hidden');
  btn.focus();

  return new Promise((resolve) => {
    const done = (): void => {
      window.removeEventListener('keydown', onKey);
      screen.classList.add('hidden');
      resolve();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        done();
      }
    };
    btn.addEventListener('click', done, { once: true });
    window.addEventListener('keydown', onKey);
  });
}

function promptMobileNotice(): Promise<void> {
  const isMobile =
    window.matchMedia('(pointer: coarse)').matches ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  if (!isMobile) return Promise.resolve();

  const screen = document.getElementById('mobileNotice');
  const btn = document.getElementById('btnMobileNoticeOk') as HTMLButtonElement | null;
  if (!screen || !btn) return Promise.resolve();

  screen.classList.remove('hidden');
  btn.focus();

  return new Promise((resolve) => {
    const done = (): void => {
      window.removeEventListener('keydown', onKey);
      screen.classList.add('hidden');
      resolve();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        done();
      }
    };
    btn.addEventListener('click', done, { once: true });
    window.addEventListener('keydown', onKey);
  });
}

export async function requireAccessToken(): Promise<DevLaunchMode | null> {
  const gate = document.getElementById('gate');
  const title = document.getElementById('title');
  const form = document.getElementById('gateForm') as HTMLFormElement | null;
  const input = document.getElementById('gateInput') as HTMLInputElement | null;
  const errorEl = document.getElementById('gateError');
  const submitBtn = form?.querySelector('button[type="submit"]') as HTMLButtonElement | null;

  if (!gate || !title || !form || !input || !errorEl) {
    return null;
  }

  const storedHash = getStoredTokenHash();
  if (storedHash) {
    // Already verified in localStorage: verify in background and show disclaimer before title
    gate.classList.add('hidden');
    startHeartbeat(storedHash);
    void (async () => {
      try {
        const statusRes = await fetch(`${API_BASE}/status`);
        const statusData = (await statusRes.json().catch(() => ({}))) as { enabled?: boolean };
        if (statusRes.ok && statusData.enabled === false) return;
      } catch {
        // ignore offline
      }
      const active = await isTokenStillActive(storedHash);
      if (!active) {
        clearBrowserUnlock();
        document.getElementById('disclaimer')?.classList.add('hidden');
        title.classList.add('hidden');
        gate.classList.remove('hidden');
        errorEl.textContent = 'Your access token has been revoked. Please enter a new token.';
        input.focus();
      }
    })();
    await promptDisclaimer();
    await promptMobileNotice();
    if (getStoredTokenHash()) {
      title.classList.remove('hidden');
    }
    return consumeDevLaunch();
  }

  try {
    const statusRes = await fetch(`${API_BASE}/status`);
    const statusData = (await statusRes.json().catch(() => ({}))) as { enabled?: boolean };
    if (statusRes.ok && statusData.enabled === false) {
      gate.classList.add('hidden');
      await promptDisclaimer();
      await promptMobileNotice();
      title.classList.remove('hidden');
      return consumeDevLaunch();
    }
  } catch {
    // If offline, fall through to normal local check
  }

  clearBrowserUnlock();
  gate.classList.remove('hidden');
  input.focus();
  let busy = false;

  return new Promise((resolve) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;

      const token = input.value.trim();
      if (!token) {
        errorEl.textContent = 'Please enter an access token.';
        return;
      }

      busy = true;
      errorEl.textContent = '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'VERIFYING...';
      }

      try {
        const res = await fetch(`${API_BASE}/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          hash?: string;
          error?: string;
        };

        if (res.ok && data.ok && data.hash) {
          gate.classList.add('hidden');
          const { firstName, instagram } = await promptIdentity();
          await fetch(`${API_BASE}/verify-name`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, hash: data.hash, firstName, instagram }),
          }).catch(() => {});
          markBrowserUnlocked(firstName, data.hash, instagram);
          startHeartbeat(data.hash);
          await promptDisclaimer();
          await promptMobileNotice();
          title.classList.remove('hidden');
          resolve(consumeDevLaunch());
          return;
        }

        errorEl.textContent =
          data.error ??
          (res.status >= 500 ? 'Verification server error. Please try again.' : 'Invalid access token.');
        input.select();
      } catch {
        errorEl.textContent = 'Unable to reach verification server. Please try again.';
      } finally {
        busy = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'UNLOCK GAME';
        }
      }
    });
  });
}
