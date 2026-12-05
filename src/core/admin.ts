const API_BASE = 'https://sanskara-token-gate.ishaanroshanvt.workers.dev';

interface TokenItem {
  hash: string;
  status: 'master' | 'unused' | 'used' | 'unknown';
  token?: string;
  usedAt?: string;
  name?: string;
  instagram?: string;
  ip?: string;
  city?: string;
  country?: string;
  lat?: string;
  lon?: string;
  lastSeen?: string;
  points?: number;
  progress?: {
    playerId?: string;
    roundIndex?: number;
    wins?: number;
    completed?: boolean;
  };
}

export type DevLaunchMode = 'swami' | 'boss';

export function setupAdminPanel(
  onClose?: () => void,
  onDevLaunch?: (mode: DevLaunchMode) => void,
): { open: () => void } {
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
  const btnDevSwami = document.getElementById('btnDevSwami') as HTMLButtonElement | null;
  const btnDevBoss = document.getElementById('btnDevBoss') as HTMLButtonElement | null;
  const btnToggleGate = document.getElementById('btnToggleGate') as HTMLButtonElement | null;
  const tableBody = document.getElementById('adminTableBody');

  let adminToken = '';
  let gateEnabled = true;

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
    const data = await adminPost<{ enabled?: boolean; items: TokenItem[] }>('/admin/list');
    gateEnabled = data.enabled !== false;
    if (btnToggleGate) {
      btnToggleGate.textContent = gateEnabled ? 'ENABLED' : 'DISABLED';
      btnToggleGate.classList.toggle('primary', gateEnabled);
      btnToggleGate.classList.toggle('danger', !gateEnabled);
    }
    const items = data.items ?? [];

    let unused = 0;
    let used = 0;
    for (const item of items) {
      if (item.status === 'unused') unused++;
      else if (item.status === 'used') used++;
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

      const tdToken = document.createElement('td');
      tdToken.className = 'mono';
      tdToken.textContent = item.token ?? `${item.hash.slice(0, 12)}...${item.hash.slice(-6)}`;

      const tdName = document.createElement('td');
      tdName.className = 'admin-name-cell';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = item.name ? item.name : '—';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'admin-btn small-btn';
      editBtn.textContent = 'EDIT';
      editBtn.addEventListener('click', async () => {
        const next = window.prompt('Enter user name for this token:', item.name ?? '');
        if (next === null) return;
        editBtn.disabled = true;
        try {
          await adminPost('/admin/update-name', { hash: item.hash, name: next.trim() });
          await refreshList();
        } finally {
          editBtn.disabled = false;
        }
      });
      tdName.append(nameSpan, editBtn);

      const tdProg = document.createElement('td');
      const roundsDone = item.progress?.completed
        ? 4
        : Math.max(0, Math.min(4, item.progress?.roundIndex ?? 0));
      const pct = Math.round((roundsDone / 4) * 100);
      const barWrap = document.createElement('div');
      barWrap.className = 'admin-prog-wrap';
      const barFill = document.createElement('div');
      barFill.className = 'admin-prog-fill';
      barFill.style.width = `${pct}%`;
      barWrap.appendChild(barFill);
      const progLabel = document.createElement('span');
      progLabel.className = 'admin-prog-label';
      progLabel.textContent = item.progress
        ? `${roundsDone}/4${item.progress.playerId ? ` (${item.progress.playerId.toUpperCase()})` : ''}`
        : '0/4';
      tdProg.append(barWrap, progLabel);

      const tdAction = document.createElement('td');
      tdAction.className = 'admin-actions-cell';

      const detailTr = document.createElement('tr');
      detailTr.className = 'admin-detail-row hidden';
      const detailTd = document.createElement('td');
      detailTd.colSpan = 4;

      const detailGrid = document.createElement('div');
      detailGrid.className = 'admin-detail-grid';

      const usedItem = document.createElement('div');
      usedItem.innerHTML = `<span class="detail-k">USED AT:</span> <span class="detail-v">${item.usedAt ? new Date(item.usedAt).toLocaleString() : 'Not used yet'}</span>`;

      const ipItem = document.createElement('div');
      ipItem.innerHTML = `<span class="detail-k">IP:</span> <span class="detail-v mono">${item.ip ?? '—'}</span>`;

      const igItem = document.createElement('div');
      const igLabel = document.createElement('span');
      igLabel.className = 'detail-k';
      igLabel.textContent = 'INSTAGRAM: ';
      igItem.appendChild(igLabel);
      if (item.instagram) {
        const igLink = document.createElement('a');
        igLink.href = `https://instagram.com/${encodeURIComponent(item.instagram)}`;
        igLink.target = '_blank';
        igLink.rel = 'noopener noreferrer';
        igLink.className = 'admin-map-link';
        igLink.textContent = `@${item.instagram}`;
        igItem.appendChild(igLink);
      } else {
        const dash = document.createElement('span');
        dash.className = 'detail-v';
        dash.textContent = '—';
        igItem.appendChild(dash);
      }

      const locItem = document.createElement('div');
      const locLabel = document.createElement('span');
      locLabel.className = 'detail-k';
      locLabel.textContent = 'LOCATION: ';
      locItem.appendChild(locLabel);
      if (item.lat && item.lon) {
        const label = [item.city, item.country].filter(Boolean).join(', ') || `${item.lat}, ${item.lon}`;
        const link = document.createElement('a');
        link.href = `https://www.google.com/maps?q=${encodeURIComponent(`${item.lat},${item.lon}`)}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'admin-map-link';
        link.textContent = `📍 ${label}`;
        locItem.appendChild(link);
      } else {
        const dash = document.createElement('span');
        dash.className = 'detail-v';
        dash.textContent = '—';
        locItem.appendChild(dash);
      }

      const progItem = document.createElement('div');
      progItem.className = 'admin-detail-prog';
      const progK = document.createElement('span');
      progK.className = 'detail-k';
      progK.textContent = 'PROGRESS:';
      progItem.append(progK, barWrap, progLabel);

      const ptsItem = document.createElement('div');
      ptsItem.className = 'admin-detail-prog';
      const ptsK = document.createElement('span');
      ptsK.className = 'detail-k';
      ptsK.textContent = 'POINTS:';
      const ptsV = document.createElement('span');
      ptsV.className = 'detail-v';
      ptsV.textContent = String(item.points ?? 0);
      ptsItem.append(ptsK, ptsV);
      if (item.status !== 'master') {
        const adjustPoints = async (btn: HTMLButtonElement, sign: 1 | -1): Promise<void> => {
          const label = sign > 0 ? 'add' : 'deduct';
          const raw = window.prompt(`Enter points to ${label}:`, '2');
          if (raw === null) return;
          const amount = Math.trunc(Number(raw));
          if (!Number.isFinite(amount) || amount === 0) return;
          const delta = sign > 0 ? amount : -Math.abs(amount);
          btn.disabled = true;
          try {
            await adminPost('/admin/add-points', { hash: item.hash, delta });
            await refreshList();
          } finally {
            btn.disabled = false;
          }
        };

        const addPtsBtn = document.createElement('button');
        addPtsBtn.type = 'button';
        addPtsBtn.className = 'admin-btn small-btn';
        addPtsBtn.textContent = '+ POINTS';
        addPtsBtn.addEventListener('click', () => {
          void adjustPoints(addPtsBtn, 1);
        });

        const subPtsBtn = document.createElement('button');
        subPtsBtn.type = 'button';
        subPtsBtn.className = 'admin-btn small-btn danger';
        subPtsBtn.textContent = '- POINTS';
        subPtsBtn.addEventListener('click', () => {
          void adjustPoints(subPtsBtn, -1);
        });

        ptsItem.append(addPtsBtn, subPtsBtn);
      }

      detailGrid.append(usedItem, progItem, ptsItem, igItem, ipItem, locItem);
      detailTd.appendChild(detailGrid);
      detailTr.appendChild(detailTd);

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'admin-btn small-btn';
      toggleBtn.textContent = 'DETAILS ▾';
      toggleBtn.addEventListener('click', () => {
        const open = !detailTr.classList.contains('hidden');
        detailTr.classList.toggle('hidden', open);
        toggleBtn.textContent = open ? 'DETAILS ▾' : 'DETAILS ▴';
      });
      tdAction.appendChild(toggleBtn);

      if (item.token) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'admin-btn small-btn';
        copyBtn.textContent = 'COPY';
        copyBtn.addEventListener('click', async () => {
          await navigator.clipboard.writeText(item.token!).catch(() => {});
          copyBtn.textContent = 'COPIED';
          setTimeout(() => {
            copyBtn.textContent = 'COPY';
          }, 1200);
        });
        tdAction.appendChild(copyBtn);
      }

      if (item.status !== 'master') {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'admin-btn danger';
        delBtn.textContent = 'DELETE';
        delBtn.addEventListener('click', async () => {
          delBtn.disabled = true;
          try {
            await adminPost('/admin/revoke', { hash: item.hash });
            await refreshList();
          } catch {
            delBtn.disabled = false;
          }
        });
        tdAction.appendChild(delBtn);
      } else if (!item.token) {
        tdAction.textContent = '—';
      }

      const tdStatus = document.createElement('td');
      tdStatus.className = 'admin-status-cell';
      const badge = document.createElement('span');
      if (item.status === 'master') {
        badge.className = 'badge master';
        badge.textContent = 'MASTER';
      } else if (item.status === 'unused') {
        badge.className = 'badge unused';
        badge.textContent = 'UNUSED';
      } else {
        badge.className = 'badge used';
        badge.textContent = 'USED';
      }
      const isOnline = Boolean(item.lastSeen && Date.now() - Date.parse(item.lastSeen) < 60_000);
      const presence = document.createElement('span');
      presence.className = `badge ${isOnline ? 'online' : 'offline'}`;
      presence.textContent = isOnline ? '● ONLINE' : '○ OFFLINE';
      tdStatus.append(badge, presence);

      tr.append(tdToken, tdName, tdStatus, tdAction);
      tableBody.append(tr, detailTr);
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
    } catch (err) {
      newList.textContent = err instanceof Error ? `Error: ${err.message}` : 'Failed to generate tokens.';
      newTokensBox.classList.remove('hidden');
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

  function triggerDev(mode: DevLaunchMode): void {
    if (!adminToken) return;
    panel?.classList.add('hidden');
    onDevLaunch?.(mode);
    window.dispatchEvent(new CustomEvent<DevLaunchMode>('sfc:dev-launch', { detail: mode }));
  }

  btnDevSwami?.addEventListener('click', () => triggerDev('swami'));
  btnDevBoss?.addEventListener('click', () => triggerDev('boss'));
  btnToggleGate?.addEventListener('click', async () => {
    if (!adminToken || !btnToggleGate) return;
    btnToggleGate.disabled = true;
    try {
      const next = !gateEnabled;
      await adminPost('/admin/config', { enabled: next });
      await refreshList();
    } finally {
      btnToggleGate.disabled = false;
    }
  });

  if (window.location.hash === '#admin' || new URLSearchParams(window.location.search).has('admin')) {
    open();
  }

  return { open };
}
