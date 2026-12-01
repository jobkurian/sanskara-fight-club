const TOKEN_VERIFY_URL = 'https://sanskara-token-gate.ishaanroshanvt.workers.dev/verify';
const UNLOCKED_STORAGE_KEY = 'sfc_browser_unlocked_v1';

function isBrowserUnlocked(): boolean {
  try {
    return localStorage.getItem(UNLOCKED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markBrowserUnlocked(): void {
  try {
    localStorage.setItem(UNLOCKED_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function requireAccessToken(): Promise<void> {
  const gate = document.getElementById('gate');
  const title = document.getElementById('title');
  const form = document.getElementById('gateForm') as HTMLFormElement | null;
  const input = document.getElementById('gateInput') as HTMLInputElement | null;
  const errorEl = document.getElementById('gateError');
  const submitBtn = form?.querySelector('button[type="submit"]') as HTMLButtonElement | null;

  if (!gate || !title || !form || !input || !errorEl) {
    return Promise.resolve();
  }

  if (isBrowserUnlocked()) {
    gate.classList.add('hidden');
    title.classList.remove('hidden');
    return Promise.resolve();
  }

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
        const res = await fetch(TOKEN_VERIFY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });

        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };

        if (res.ok && data.ok) {
          markBrowserUnlocked();
          gate.classList.add('hidden');
          title.classList.remove('hidden');
          resolve();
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
