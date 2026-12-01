import { setupAdminPanel, type DevLaunchMode } from './admin';

const TOKEN_VERIFY_URL = 'https://sanskara-token-gate.ishaanroshanvt.workers.dev/verify';
const UNLOCKED_STORAGE_KEY = 'sfc_browser_unlocked_v1';
const VERIFIED_NAME_KEY = 'sfc_verified_name_v1';

function isBrowserUnlocked(): boolean {
  try {
    return localStorage.getItem(UNLOCKED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markBrowserUnlocked(firstName: string): void {
  try {
    localStorage.setItem(UNLOCKED_STORAGE_KEY, '1');
    localStorage.setItem(VERIFIED_NAME_KEY, firstName);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function promptFirstName(): Promise<string> {
  const nameGate = document.getElementById('nameGate');
  const nameForm = document.getElementById('nameGateForm') as HTMLFormElement | null;
  const nameInput = document.getElementById('nameGateInput') as HTMLInputElement | null;
  const nameError = document.getElementById('nameGateError');

  if (!nameGate || !nameForm || !nameInput || !nameError) {
    return Promise.resolve('Fighter');
  }

  nameGate.classList.remove('hidden');
  nameInput.focus();

  return new Promise((resolve) => {
    nameForm.addEventListener(
      'submit',
      (e) => {
        e.preventDefault();
        const firstName = nameInput.value.trim();
        if (!firstName) {
          nameError.textContent = 'Please enter your first name.';
          nameInput.focus();
          return;
        }
        nameGate.classList.add('hidden');
        resolve(firstName);
      },
      { once: false },
    );
  });
}

export function requireAccessToken(): Promise<DevLaunchMode | null> {
  const gate = document.getElementById('gate');
  const title = document.getElementById('title');
  const form = document.getElementById('gateForm') as HTMLFormElement | null;
  const input = document.getElementById('gateInput') as HTMLInputElement | null;
  const errorEl = document.getElementById('gateError');
  const submitBtn = form?.querySelector('button[type="submit"]') as HTMLButtonElement | null;

  let resolved = false;
  let resolveGate: ((mode: DevLaunchMode | null) => void) | null = null;

  setupAdminPanel(undefined, (mode) => {
    markBrowserUnlocked('Admin');
    gate?.classList.add('hidden');
    if (!resolved && resolveGate) {
      resolved = true;
      resolveGate(mode);
    }
  });

  if (!gate || !title || !form || !input || !errorEl) {
    return Promise.resolve(null);
  }

  if (isBrowserUnlocked()) {
    gate.classList.add('hidden');
    title.classList.remove('hidden');
    return Promise.resolve(null);
  }

  input.focus();
  let busy = false;

  return new Promise((resolve) => {
    resolveGate = resolve;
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
        const res = await fetch(TOKEN_VERIFY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });

        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };

        if (res.ok && data.ok) {
          gate.classList.add('hidden');
          const firstName = await promptFirstName();
          void fetch('https://sanskara-token-gate.ishaanroshanvt.workers.dev/verify-name', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, firstName }),
          }).catch(() => {});
          markBrowserUnlocked(firstName);
          title.classList.remove('hidden');
          if (!resolved) {
            resolved = true;
            resolve(null);
          }
          return;
        }

        errorEl.textContent = data.error ?? 'Invalid access token.';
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
