const MASTER_HASH = 'a05de90216c2550db31a7cf755c96a496a24af3e94c64b382635999f949983fc';

const ONE_TIME_HASHES: ReadonlySet<string> = new Set([
  '73e5942d0333006724ff7b2bb907f77b51ab8d339b39989b250a611275659edf',
  '65a2334900e38248f8c090168b15d7151c563103ebe0a8c6a56d405a7b0b1b39',
  '7fed60681060cb94895843ce847a6aa233f09b33265d59e65478115cfb177e3d',
  'b43d7b2c4f943e1ebf3e4d2a175be8ce3b67d8cb717c5452d6dda51802935682',
  '2c6dca966cd784d3f509405c8989a1d6705d23fde8b11288de8bad270aa01331',
]);

const USED_STORAGE_KEY = 'sfc_used_tokens_v1';

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function getUsedTokens(): Set<string> {
  try {
    const raw = localStorage.getItem(USED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function markTokenUsed(hash: string): void {
  try {
    const used = getUsedTokens();
    used.add(hash);
    localStorage.setItem(USED_STORAGE_KEY, JSON.stringify([...used]));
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

  if (!gate || !title || !form || !input || !errorEl) {
    return Promise.resolve();
  }

  input.focus();

  return new Promise((resolve) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const token = input.value.trim();
      if (!token) {
        errorEl.textContent = 'Please enter an access token.';
        return;
      }

      const hash = await sha256Hex(token);

      if (hash === MASTER_HASH) {
        gate.classList.add('hidden');
        title.classList.remove('hidden');
        resolve();
        return;
      }

      if (ONE_TIME_HASHES.has(hash)) {
        const used = getUsedTokens();
        if (used.has(hash)) {
          errorEl.textContent = 'This one-time token has already been used.';
          input.select();
          return;
        }
        markTokenUsed(hash);
        gate.classList.add('hidden');
        title.classList.remove('hidden');
        resolve();
        return;
      }

      errorEl.textContent = 'Invalid access token.';
      input.select();
    });
  });
}
