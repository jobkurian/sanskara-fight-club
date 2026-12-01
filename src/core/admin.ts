const API_BASE = 'https://sanskara-token-gate.ishaanroshanvt.workers.dev';

interface TokenItem {
  hash: string;
  status: string;
}

export function setupAdminPanel(onClose?: () => void): { open: () => void } {
  const panel = document.getElementById('adminPanel');
  const btnOpen = document.getElementById('btnOpenAdmin');
  const btnClose = document.getElementById('btnAdminClose');
  const loginBox = document.getElementById('adminLoginBox');
  const dash = document.getElementById('adminDash');
  const authForm = document.getElementById('adminAuthForm') as HTMLFormElement | null;
  const masterInput = document.getElementById('adminMasterInput') as HTMLInputElement | null;
  const authError = document.getElementById('adminAuthError');

  const statTotal = document.getElementById('statTotal');
  const statUnused = document.getElementById('statUnused');
  const statUsed = document.getElementById('statUsed');
  const genCount = document.getElementById('adminGenCount') as HTMLInputElement | null;
  const btnGen = document.getElementById('btnAdminGen') as HTMLButtonElement | null;
  const btnRefresh = document.getElementById('btnAdminRefresh') as HTMLButtonElement | null;
  const newTokensBox = document.getElementById('adminNewTokens');
  const newList = document.getElementById('adminNewList');
  const btnCopyAll = document.getElementById('btnAdminCopyAll') as HTMLButtonElement | null;
  const tableBody = document.getElementById('adminTableBody');

  let adminToken = '';

  async function adminPost<T>(path: string, body: Record<string, unknown> = {}): Promise<T> {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Token': adminToken,
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error ?? `Request failed (${res.status})`);
    }
    return data;
  }

  async function refreshList(): Promise<void> {
    if (!tableBody) return;
    const data = await adminPost<{ items: TokenItem[] }>('/admin/list');
    const items = data.items ?? [];

    let unused = 0;
    let used = 0;
    for (const item of items) {
      if (item.status === 'unused') unused++;
      else if (item.status.startsWith('used')) used++;
    }

    if (statTotal) statTotal.textContent = String(items.length);
    if (statUnused) statUnused.textContent = String(unused);
    if (statUsed) statUsed.textContent = String(used);

    items.sort((a, b) => {
      const rank = (s: string) => (s === 'master' ? 0 : s === 'unused' ? 1 : 2);
      return rank(a.status) - rank(b.status);
    });

    tableBody.innerHTML = '';
    for (const item of items) {
      const tr = document.createElement('tr');

      const tdHash = document.createElement('td');
      tdHash.className = 'mono';
      tdHash.textContent = `${item.hash.slice(0, 12)}...${item.hash.slice(-6)}`;

      const tdStatus = document.createElement('td');
      const badge = document.createElement('span');
      if (item.status === 'master') {
        badge.className = 'badge master';
        badge.textContent = 'MASTER';
      } else if (item.status === 'unused') {
        badge.className = 'badge unused';
        badge.textContent = 'UNUSED';
      } else {
        badge.className = 'badge used';
        badge.textContent = item.status.replace('used:', 'USED · ');
      }
      tdStatus.appendChild(badge);

      const tdAction = document.createElement('td');
      if (item.status !== 'master') {
        const revBtn = document.createElement('button');
        revBtn.type = 'button';
        revBtn.className = 'admin-btn danger';
        revBtn.textContent = 'REVOKE';
        revBtn.addEventListener('click', async () => {
          revBtn.disabled = true;
          try {
            await adminPost('/admin/revoke', { hash: item.hash });
            await refreshList();
          } catch {
            revBtn.disabled = false;
          }
        });
        tdAction.appendChild(revBtn);
      } else {
        tdAction.textContent = '—';
      }

      tr.append(tdHash, tdStatus, tdAction);
      tableBody.appendChild(tr);
    }
  }

  function open(): void {
    panel?.classList.remove('hidden');
    if (!adminToken) {
      masterInput?.focus();
    }
  }

  function close(): void {
    panel?.classList.add('hidden');
    onClose?.();
  }

  btnOpen?.addEventListener('click', open);
  btnClose?.addEventListener('click', close);

  authForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!masterInput || !authError) return;
    adminToken = masterInput.value.trim();
    authError.textContent = '';
    try {
      await refreshList();
      loginBox?.classList.add('hidden');
      dash?.classList.remove('hidden');
    } catch (err) {
      adminToken = '';
      authError.textContent = err instanceof Error ? err.message : 'Authentication failed.';
      masterInput.select();
    }
  });

  btnRefresh?.addEventListener('click', () => {
    void refreshList();
  });

  btnGen?.addEventListener('click', async () => {
    if (!btnGen || !newTokensBox || !newList) return;
    const count = Math.max(1, Math.min(25, Number(genCount?.value ?? 5) || 5));
    btnGen.disabled = true;
    try {
      const data = await adminPost<{ tokens: string[] }>('/admin/generate', { count });
      newList.textContent = data.tokens.join('\n');
      newTokensBox.classList.remove('hidden');
      await refreshList();
    } finally {
      btnGen.disabled = false;
    }
  });

  btnCopyAll?.addEventListener('click', async () => {
    const text = newList?.textContent ?? '';
    if (!text) return;
    await navigator.clipboard.writeText(text).catch(() => {});
    if (btnCopyAll) {
      const prev = btnCopyAll.textContent;
      btnCopyAll.textContent = 'COPIED!';
      setTimeout(() => {
        if (btnCopyAll) btnCopyAll.textContent = prev;
      }, 1500);
    }
  });

  if (window.location.hash === '#admin' || new URLSearchParams(window.location.search).has('admin')) {
    open();
  }

  return { open };
}
