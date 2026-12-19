(() => {
  'use strict';

  const { LocalStore } = window.CuadraVentasEngine;

  const XMAS_STORAGE_KEY = 'cuadraventas_xmas_v1';

  const state = {
    snapshot: null,
    selectedSide: 'A',
    activeTab: 'compare',
    layout: 'columns', // 'columns' | 'single'
    singleFilter: 'ALL', // 'ALL' | 'A' | 'B'
    searchQuery: '',
    addFormVisible: true,
    christmasMode: true,
    deferredInstallPrompt: null,
    toastTimer: null
  };

  const $ = (id) => document.getElementById(id);

  // Register Service Worker & auto-refresh when a new version activates
  if ('serviceWorker' in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' })
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch(() => {});
    });
  }

  function showInstallButtons(visible) {
    $('btnInstallPwa').classList.toggle('hidden', !visible);
    $('btnSettingsInstall').classList.toggle('hidden', !visible);
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    showInstallButtons(true);
  });

  window.addEventListener('appinstalled', () => {
    state.deferredInstallPrompt = null;
    showInstallButtons(false);
    showToast('App instalada en tu celular');
  });

  async function triggerInstall() {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    showInstallButtons(false);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(amount, symbol) {
    const num = Number(amount || 0);
    const formatted = Math.abs(num).toLocaleString('es-CR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    const sign = num < 0 ? '-' : '';
    return `${sign}${symbol}${formatted}`;
  }

  function formatTime(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function showToast(message, actionLabel = null, onAction = null) {
    const toast = $('toast');
    const msgEl = $('toastMessage');
    const btnEl = $('toastAction');

    msgEl.textContent = message;
    if (actionLabel && typeof onAction === 'function') {
      btnEl.textContent = actionLabel;
      btnEl.classList.remove('hidden');
      btnEl.onclick = () => {
        hideToast();
        onAction();
      };
    } else {
      btnEl.classList.add('hidden');
      btnEl.onclick = null;
    }

    toast.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(hideToast, actionLabel ? 5500 : 3200);
  }

  function hideToast() {
    $('toast').classList.add('hidden');
    clearTimeout(state.toastTimer);
  }

  function downloadBlob(content, mimeType, fileName) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function timestampSlug() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  // Rendering
  function render() {
    const snap = state.snapshot;
    if (!snap) return;

    const { settings, summary, columnA, columnB, matches, eliminatedPairs } = snap;
    const sym = settings.currencySymbol || '$';

    $('kpiLabelA').textContent = settings.columnAName;
    $('kpiLabelB').textContent = settings.columnBName;
    $('sideBtnLabelA').textContent = settings.columnAName;
    $('sideBtnLabelB').textContent = settings.columnBName;
    $('colHeaderTitleA').textContent = settings.columnAName;
    $('colHeaderTitleB').textContent = settings.columnBName;
    $('filterPillA').textContent = `${settings.columnAName} (${summary.countA})`;
    $('filterPillB').textContent = `${settings.columnBName} (${summary.countB})`;
    $('amountCurrency').textContent = sym;

    const autoBtn = $('btnQuickAuto');
    autoBtn.classList.toggle('is-auto', !!settings.autoEliminateOnAdd);
    $('autoLabel').textContent = settings.autoEliminateOnAdd ? 'Auto ON' : 'Manual';

    $('kpiTotalA').textContent = formatMoney(summary.totalA, sym);
    $('kpiCountA').textContent = `${summary.countA} ${summary.countA === 1 ? 'pendiente' : 'pendientes'}`;
    $('kpiTotalB').textContent = formatMoney(summary.totalB, sym);
    $('kpiCountB').textContent = `${summary.countB} ${summary.countB === 1 ? 'pendiente' : 'pendientes'}`;

    const diffVal = Number(summary.difference || 0);
    $('kpiDiff').textContent = formatMoney(Math.abs(diffVal), sym);
    if (Math.abs(diffVal) < 0.005) {
      $('kpiDiffHint').textContent = 'Sin diferencia';
    } else if (diffVal > 0) {
      $('kpiDiffHint').textContent = `Más en ${settings.columnAName}`;
    } else {
      $('kpiDiffHint').textContent = `Más en ${settings.columnBName}`;
    }

    $('kpiMatches').textContent = String(summary.pendingMatchCount);
    $('kpiMatchesHint').textContent = summary.pendingMatchCount > 0 ? 'Tocar para eliminar' : 'Sin pares';
    $('kpiMatchesBtn').classList.toggle('has-matches', summary.pendingMatchCount > 0);

    const navMatchBadge = $('navMatchesBadge');
    navMatchBadge.textContent = String(summary.pendingMatchCount);
    navMatchBadge.classList.toggle('hidden', summary.pendingMatchCount === 0);

    const navElimBadge = $('navEliminatedBadge');
    navElimBadge.textContent = String(summary.eliminatedCount);
    navElimBadge.classList.toggle('hidden', summary.eliminatedCount === 0);

    const banner = $('matchBanner');
    if (summary.pendingMatchCount > 0) {
      banner.classList.remove('hidden');
      $('matchBannerTitle').textContent = summary.pendingMatchCount === 1
        ? '1 coincidencia detectada'
        : `${summary.pendingMatchCount} coincidencias detectadas`;
    } else {
      banner.classList.add('hidden');
    }

    updateNameSuggestions();
    renderCompareView(columnA, columnB, matches, settings);
    renderMatchesView(matches, settings);
    renderEliminatedView(eliminatedPairs, summary, settings);
    syncSettingsForm(settings);
  }

  function updateNameSuggestions() {
    const snap = state.snapshot;
    if (!snap) return;
    const opposite = state.selectedSide === 'A' ? snap.columnB : snap.columnA;
    const uniqueNames = [...new Set(opposite.map((r) => r.name))];
    $('nameSuggestions').innerHTML = uniqueNames
      .map((n) => `<option value="${escapeHtml(n)}"></option>`)
      .join('');
  }

  function filterRecord(record, query) {
    if (!query) return true;
    const q = query.toLowerCase();
    return (
      (record.name && record.name.toLowerCase().includes(q)) ||
      (record.note && record.note.toLowerCase().includes(q)) ||
      String(record.amount).includes(q)
    );
  }

  function renderCompareView(columnA, columnB, matches, settings) {
    const sym = settings.currencySymbol || '$';
    const q = state.searchQuery.trim();
    const filteredA = columnA.filter((r) => filterRecord(r, q));
    const filteredB = columnB.filter((r) => filterRecord(r, q));

    const matchByRecordId = new Map();
    matches.forEach((m, idx) => {
      const info = { match: m, index: idx + 1 };
      matchByRecordId.set(m.left.id, info);
      matchByRecordId.set(m.right.id, info);
    });

    const totalPending = columnA.length + columnB.length;
    const emptyEl = $('compareEmptyState');
    const colsBoard = $('columnsBoard');
    const singleBoard = $('singleListBoard');
    const filterBar = $('singleFilterBar');

    if (totalPending === 0) {
      emptyEl.classList.remove('hidden');
      colsBoard.classList.add('hidden');
      singleBoard.classList.add('hidden');
      filterBar.classList.add('hidden');
      return;
    }

    emptyEl.classList.add('hidden');

    if (state.layout === 'columns') {
      colsBoard.classList.remove('hidden');
      singleBoard.classList.add('hidden');
      filterBar.classList.add('hidden');

      $('colHeaderCountA').textContent = String(filteredA.length);
      $('colHeaderCountB').textContent = String(filteredB.length);

      $('listColumnA').innerHTML = filteredA.length
        ? filteredA.map((r) => renderColumnTile(r, matchByRecordId.get(r.id), sym)).join('')
        : '<div class="col-empty-mini">Sin registros</div>';

      $('listColumnB').innerHTML = filteredB.length
        ? filteredB.map((r) => renderColumnTile(r, matchByRecordId.get(r.id), sym)).join('')
        : '<div class="col-empty-mini">Sin registros</div>';
    } else {
      colsBoard.classList.add('hidden');
      singleBoard.classList.remove('hidden');
      filterBar.classList.remove('hidden');

      let combined = [];
      if (state.singleFilter === 'ALL' || state.singleFilter === 'A') {
        combined = combined.concat(filteredA);
      }
      if (state.singleFilter === 'ALL' || state.singleFilter === 'B') {
        combined = combined.concat(filteredB);
      }
      combined.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      singleBoard.innerHTML = combined.length
        ? combined.map((r) => renderDetailCard(r, matchByRecordId.get(r.id), settings)).join('')
        : '<div class="empty-card"><p>No hay resultados para ese filtro.</p></div>';
    }
  }

  function renderColumnTile(record, matchInfo, sym) {
    const matchedClass = matchInfo ? 'is-matched' : '';
    let matchChipHtml = '';

    if (matchInfo) {
      const pct = Math.round(matchInfo.match.nameSimilarity * 100);
      const exactClass = matchInfo.match.isExactMatch ? 'exact' : '';
      matchChipHtml = `
        <button
          type="button"
          class="match-chip ${exactClass}"
          data-action="quick-eliminate"
          data-left="${escapeHtml(matchInfo.match.left.id)}"
          data-right="${escapeHtml(matchInfo.match.right.id)}"
          title="Tocar para eliminar esta coincidencia"
        >
          <span>#${matchInfo.index} · ${pct}%</span>
          <span>✕</span>
        </button>`;
    }

    const noteHtml = record.note
      ? `<div class="record-tile-note">${escapeHtml(record.note)}</div>`
      : '';

    return `
      <article class="record-tile ${matchedClass}" data-action="edit-record" data-id="${escapeHtml(record.id)}">
        <div class="record-tile-name">${escapeHtml(record.name)}</div>
        <div class="record-tile-amount">${formatMoney(record.amount, sym)}</div>
        ${noteHtml}
        ${matchChipHtml}
      </article>
    `;
  }

  function renderDetailCard(record, matchInfo, settings) {
    const sym = settings.currencySymbol || '$';
    const colLabel = record.side === 'A' ? settings.columnAName : settings.columnBName;
    const matchBtn = matchInfo
      ? `<button
           type="button"
           class="btn btn-sm btn-primary"
           data-action="quick-eliminate"
           data-left="${escapeHtml(matchInfo.match.left.id)}"
           data-right="${escapeHtml(matchInfo.match.right.id)}"
         >Eliminar par (${Math.round(matchInfo.match.nameSimilarity * 100)}%)</button>`
      : '';

    return `
      <article class="detail-card side-${record.side}" data-action="edit-record" data-id="${escapeHtml(record.id)}">
        <div class="detail-info">
          <div class="detail-top">
            <span class="side-tag side-tag-${record.side}">${escapeHtml(colLabel)}</span>
            <span class="detail-meta">${formatTime(record.createdAt)}</span>
          </div>
          <div class="detail-name">${escapeHtml(record.name)}</div>
          <div class="detail-meta">${record.note ? escapeHtml(record.note) : 'Toca para editar o borrar'}</div>
        </div>
        <div class="detail-right">
          <span class="detail-amount">${formatMoney(record.amount, sym)}</span>
          ${matchBtn}
        </div>
      </article>
    `;
  }

  function renderMatchesView(matches, settings) {
    const sym = settings.currencySymbol || '$';
    const listEl = $('matchesList');
    const emptyEl = $('matchesEmptyState');
    const bulkBar = $('matchesBulkBar');

    if (matches.length === 0) {
      listEl.innerHTML = '';
      bulkBar.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      return;
    }

    emptyEl.classList.add('hidden');
    bulkBar.classList.remove('hidden');
    $('bulkAllCount').textContent = String(matches.length);

    const exactCount = matches.filter((m) => m.isExactMatch).length;
    const exactBtn = $('btnEliminateExactMatches');
    if (exactCount > 0 && exactCount < matches.length) {
      exactBtn.classList.remove('hidden');
      $('bulkExactCount').textContent = String(exactCount);
    } else {
      exactBtn.classList.add('hidden');
    }

    listEl.innerHTML = matches.map((m) => {
      const pct = Math.round(m.nameSimilarity * 100);
      const badgeClass = m.isExactMatch ? 'exact' : '';
      const badgeText = m.isExactMatch ? '100% Exacta' : `${pct}% Similitud`;

      return `
        <article class="pair-card">
          <div class="pair-top">
            <span class="sim-badge ${badgeClass}">${badgeText}</span>
            <span class="pair-reason">${escapeHtml(m.reason)}</span>
          </div>
          <div class="pair-grid">
            <div class="pair-side pair-side-a">
              <div class="pair-col-name">${escapeHtml(settings.columnAName)}</div>
              <div class="pair-person">${escapeHtml(m.left.name)}</div>
              <div class="pair-money">${formatMoney(m.left.amount, sym)}</div>
              ${m.left.note ? `<div class="pair-note">${escapeHtml(m.left.note)}</div>` : ''}
            </div>
            <div class="pair-link" aria-hidden="true">⇄</div>
            <div class="pair-side pair-side-b">
              <div class="pair-col-name">${escapeHtml(settings.columnBName)}</div>
              <div class="pair-person">${escapeHtml(m.right.name)}</div>
              <div class="pair-money">${formatMoney(m.right.amount, sym)}</div>
              ${m.right.note ? `<div class="pair-note">${escapeHtml(m.right.note)}</div>` : ''}
            </div>
          </div>
          <button
            type="button"
            class="btn btn-primary btn-full"
            data-action="eliminate-pair"
            data-left="${escapeHtml(m.left.id)}"
            data-right="${escapeHtml(m.right.id)}"
          >
            Eliminar similitud
          </button>
        </article>
      `;
    }).join('');
  }

  function renderEliminatedView(eliminatedPairs, summary, settings) {
    const sym = settings.currencySymbol || '$';
    const listEl = $('eliminatedList');
    const emptyEl = $('eliminatedEmptyState');
    const clearBtn = $('btnClearEliminated');

    $('eliminatedSummaryText').textContent =
      `${summary.eliminatedCount} ${summary.eliminatedCount === 1 ? 'par cuadrado' : 'pares cuadrados'} · Total: ${formatMoney(summary.eliminatedTotalA, sym)}`;

    if (eliminatedPairs.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      clearBtn.classList.add('hidden');
      return;
    }

    emptyEl.classList.add('hidden');
    clearBtn.classList.remove('hidden');

    listEl.innerHTML = eliminatedPairs.map((p) => {
      const pct = Math.round(p.nameSimilarity * 100);
      const modeTag = p.eliminatedAutomatically ? 'Auto' : 'Manual';

      return `
        <article class="pair-card">
          <div class="pair-top">
            <span class="sim-badge exact">${pct}% · ${modeTag}</span>
            <span class="pair-time">${formatTime(p.eliminatedAt)}</span>
          </div>
          <div class="pair-grid">
            <div class="pair-side pair-side-a">
              <div class="pair-col-name">${escapeHtml(settings.columnAName)}</div>
              <div class="pair-person">${escapeHtml(p.left.name)}</div>
              <div class="pair-money">${formatMoney(p.left.amount, sym)}</div>
            </div>
            <div class="pair-link" aria-hidden="true">✓</div>
            <div class="pair-side pair-side-b">
              <div class="pair-col-name">${escapeHtml(settings.columnBName)}</div>
              <div class="pair-person">${escapeHtml(p.right.name)}</div>
              <div class="pair-money">${formatMoney(p.right.amount, sym)}</div>
            </div>
          </div>
          <div class="pair-footer">
            <span class="pair-time">Cuadrado y retirado de pendientes</span>
            <button
              type="button"
              class="btn btn-sm btn-secondary"
              data-action="restore-pair"
              data-pair-id="${escapeHtml(p.id)}"
            >
              Deshacer / Restaurar
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  function syncSettingsForm(settings) {
    $('setAutoEliminate').checked = !!settings.autoEliminateOnAdd;
    $('setIgnoreCase').checked = !!settings.ignoreCaseAndAccents;
    const pct = Math.round((settings.nameSimilarityThreshold || 0.75) * 100);
    $('setThreshold').value = String(pct);
    $('thresholdValue').textContent = `${pct}%`;
    $('setTolerance').value = Number(settings.amountTolerance || 0).toFixed(2);
    $('setColA').value = settings.columnAName || 'Ventas';
    $('setColB').value = settings.columnBName || 'Pagos / Depósitos';
    $('setCurrency').value = settings.currencySymbol || '$';
  }

  // Navigation
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.view').forEach((v) => {
      v.classList.toggle('active', v.id === `view-${tabName}`);
    });
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabName);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function selectSide(side) {
    state.selectedSide = side;
    document.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.side === side);
    });
    updateNameSuggestions();
  }

  function loadChristmasPreference() {
    try {
      const saved = localStorage.getItem(XMAS_STORAGE_KEY);
      if (saved === '0') return false;
      return true;
    } catch {
      return true;
    }
  }

  function initSnowflakes() {
    const layer = $('snowLayer');
    if (!layer || layer.childElementCount > 0) return;
    const flakes = [
      '❄', '❅', '✦', '❆', '❄', '❅', '✦', '❄',
      '❆', '❅', '❄', '✦', '❅', '❄', '❆', '✦',
      '❄', '❅', '❄', '✦', '❆', '❅'
    ];
    layer.innerHTML = flakes.map((symbol, i) => {
      const left = ((i * 4.55) + 2) % 96;
      const size = 12 + (i % 5) * 3.5;
      const duration = 7.5 + (i % 5) * 2.1;
      const delay = -(i * 0.85);
      const drift = (i % 2 === 0 ? 1 : -1) * (18 + (i % 4) * 9);
      return `<span class="snowflake" style="left:${left.toFixed(1)}%;font-size:${size}px;animation-duration:${duration.toFixed(1)}s;animation-delay:${delay.toFixed(2)}s;--drift:${drift}px;">${symbol}</span>`;
    }).join('');
  }

  function launchChristmasSparkles() {
    if (!state.christmasMode) return;
    const layer = $('sparkleLayer');
    if (!layer) return;
    const icons = ['✨', '🎄', '⭐', '❄️', '🎁', '🔔', '✨', '⭐', '❄️', '🎄'];
    icons.forEach((icon, i) => {
      const el = document.createElement('span');
      el.className = 'sparkle-particle';
      el.textContent = icon;
      const angle = (Math.PI * 2 * i) / icons.length + (Math.random() * 0.35);
      const dist = 75 + Math.random() * 70;
      el.style.setProperty('--tx', `${Math.cos(angle) * dist}px`);
      el.style.setProperty('--ty', `${Math.sin(angle) * dist - 25}px`);
      el.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 90)}deg`);
      layer.appendChild(el);
      setTimeout(() => el.remove(), 1100);
    });
  }

  function applyChristmasMode(enabled, persist = true) {
    state.christmasMode = Boolean(enabled);
    document.body.classList.toggle('theme-christmas', state.christmasMode);

    const metaTheme = $('metaThemeColor');
    if (metaTheme) {
      metaTheme.setAttribute('content', state.christmasMode ? '#991b1b' : '#0f766e');
    }

    const subtitle = $('statusSubtitle');
    if (subtitle) {
      subtitle.textContent = state.christmasMode
        ? '🎄 Edición Navideña · Funciona sin internet'
        : 'Guardado local · Funciona sin internet';
    }

    const toggleCheckbox = $('setChristmasMode');
    if (toggleCheckbox) {
      toggleCheckbox.checked = state.christmasMode;
    }

    const xmasBtn = $('btnToggleXmas');
    if (xmasBtn) {
      xmasBtn.style.opacity = state.christmasMode ? '1' : '0.65';
      xmasBtn.title = state.christmasMode ? 'Desactivar modo navideño' : 'Activar modo navideño';
    }

    if (persist) {
      try {
        localStorage.setItem(XMAS_STORAGE_KEY, state.christmasMode ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
    }
  }

  // Actions (100% local & instant)
  function loadState() {
    initSnowflakes();
    applyChristmasMode(loadChristmasPreference(), false);
    state.snapshot = LocalStore.getSnapshot();
    render();
  }

  function handleAddRecord(e) {
    e.preventDefault();
    const nameInput = $('inputName');
    const amountInput = $('inputAmount');
    const noteInput = $('inputNote');

    const name = nameInput.value.trim();
    const amount = parseFloat(amountInput.value.replace(',', '.'));
    const note = noteInput.value.trim();

    if (!name || Number.isNaN(amount) || amount <= 0) {
      showToast('Ingresa un nombre y un monto válido');
      return;
    }

    try {
      const res = LocalStore.addRecord({
        side: state.selectedSide,
        name,
        amount,
        note: note || null
      });

      state.snapshot = res.snapshot;
      render();

      nameInput.value = '';
      amountInput.value = '';
      noteInput.value = '';
      nameInput.focus();

      if (res.autoEliminated && res.autoEliminated.length > 0) {
        const first = res.autoEliminated[0];
        const prefix = state.christmasMode ? '🎄 ' : '';
        launchChristmasSparkles();
        showToast(
          `${prefix}Coincidencia eliminada automáticamente (${Math.round(first.nameSimilarity * 100)}%)`,
          'Deshacer',
          () => restorePair(first.id)
        );
      } else {
        const colName = state.selectedSide === 'A'
          ? state.snapshot.settings.columnAName
          : state.snapshot.settings.columnBName;
        showToast(`Agregado a ${colName}`);
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  function eliminatePair(leftId, rightId) {
    try {
      const res = LocalStore.eliminatePair(leftId, rightId);
      state.snapshot = res.snapshot;
      render();
      launchChristmasSparkles();
      const msg = state.christmasMode ? '🎄 Coincidencia eliminada' : 'Coincidencia eliminada';
      showToast(msg, 'Deshacer', () => restorePair(res.eliminated.id));
    } catch (err) {
      showToast(err.message);
    }
  }

  function eliminateAllMatches(onlyExact = false) {
    try {
      const res = LocalStore.eliminateAllMatches(onlyExact);
      state.snapshot = res.snapshot;
      render();
      const count = res.eliminated.length;
      if (count > 0) {
        launchChristmasSparkles();
        const prefix = state.christmasMode ? '🎁 ' : '';
        showToast(count === 1 ? `${prefix}1 coincidencia eliminada` : `${prefix}${count} coincidencias eliminadas`);
      } else {
        showToast('No había coincidencias por eliminar');
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  function restorePair(pairId) {
    try {
      const res = LocalStore.restorePair(pairId);
      state.snapshot = res.snapshot;
      render();
      showToast('Par restaurado a las columnas');
    } catch (err) {
      showToast(err.message);
    }
  }

  function openEditModal(recordId) {
    const snap = state.snapshot;
    if (!snap) return;
    const record = snap.columnA.find((r) => r.id === recordId) || snap.columnB.find((r) => r.id === recordId);
    if (!record) return;

    const colName = record.side === 'A' ? snap.settings.columnAName : snap.settings.columnBName;
    $('editModalTitle').textContent = `Editar registro (${colName})`;
    $('editRecordId').value = record.id;
    $('editName').value = record.name;
    $('editAmount').value = Number(record.amount).toFixed(2);
    $('editNote').value = record.note || '';
    $('editModal').classList.remove('hidden');
  }

  function closeEditModal() {
    $('editModal').classList.add('hidden');
  }

  function handleSaveEdit(e) {
    e.preventDefault();
    const id = $('editRecordId').value;
    const name = $('editName').value.trim();
    const amount = parseFloat($('editAmount').value.replace(',', '.'));
    const note = $('editNote').value.trim();

    if (!name || Number.isNaN(amount) || amount <= 0) {
      showToast('Verifica el nombre y monto');
      return;
    }

    try {
      state.snapshot = LocalStore.updateRecord(id, { name, amount, note: note || null });
      closeEditModal();
      render();
      showToast('Registro actualizado');
    } catch (err) {
      showToast(err.message);
    }
  }

  function handleDeleteRecord() {
    const id = $('editRecordId').value;
    if (!id) return;
    try {
      state.snapshot = LocalStore.deleteRecord(id);
      closeEditModal();
      render();
      showToast('Registro eliminado');
    } catch (err) {
      showToast(err.message);
    }
  }

  function saveSettings(newSettings, message = 'Ajustes guardados') {
    try {
      state.snapshot = LocalStore.updateSettings(newSettings);
      render();
      showToast(message);
    } catch (err) {
      showToast(err.message);
    }
  }

  function loadDemoData() {
    state.snapshot = LocalStore.loadDemoData();
    render();
    switchTab('compare');
    showToast('Datos de ejemplo cargados');
  }

  function clearData(scope, confirmMessage) {
    if (!window.confirm(confirmMessage)) return;
    state.snapshot = LocalStore.clear(scope);
    render();
    showToast('Datos limpiados');
  }

  function initEvents() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    $('kpiMatchesBtn').addEventListener('click', () => switchTab('matches'));
    $('btnBannerReview').addEventListener('click', () => switchTab('matches'));
    $('btnBannerEliminateAll').addEventListener('click', () => eliminateAllMatches(false));

    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => selectSide(btn.dataset.side));
    });

    $('btnToggleAdd').addEventListener('click', () => {
      state.addFormVisible = !state.addFormVisible;
      $('addRecordForm').classList.toggle('hidden', !state.addFormVisible);
      $('btnToggleAdd').textContent = state.addFormVisible ? 'Ocultar' : 'Mostrar';
    });

    $('addRecordForm').addEventListener('submit', handleAddRecord);
    $('editRecordForm').addEventListener('submit', handleSaveEdit);
    $('btnDeleteRecord').addEventListener('click', handleDeleteRecord);
    $('btnCloseModal').addEventListener('click', closeEditModal);
    $('editModal').addEventListener('click', (e) => {
      if (e.target === $('editModal')) closeEditModal();
    });

    $('searchInput').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      if (state.snapshot) {
        renderCompareView(
          state.snapshot.columnA,
          state.snapshot.columnB,
          state.snapshot.matches,
          state.snapshot.settings
        );
      }
    });

    document.querySelectorAll('.layout-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.layout = btn.dataset.layout;
        document.querySelectorAll('.layout-btn').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        render();
      });
    });

    document.querySelectorAll('.pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.singleFilter = btn.dataset.filter;
        document.querySelectorAll('.pill-btn').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        render();
      });
    });

    $('btnToggleXmas').addEventListener('click', () => {
      const next = !state.christmasMode;
      applyChristmasMode(next, true);
      showToast(next ? '🎄 Modo Navideño activado' : 'Tema clásico restaurado');
    });

    $('setChristmasMode').addEventListener('change', (e) => {
      applyChristmasMode(e.target.checked, true);
      showToast(e.target.checked ? '🎄 Modo Navideño activado' : 'Tema clásico restaurado');
    });

    $('btnQuickAuto').addEventListener('click', () => {
      if (!state.snapshot) return;
      const next = {
        ...state.snapshot.settings,
        autoEliminateOnAdd: !state.snapshot.settings.autoEliminateOnAdd
      };
      saveSettings(
        next,
        next.autoEliminateOnAdd
          ? 'Eliminación automática activada'
          : 'Modo manual activado (revisar antes de eliminar)'
      );
    });

    $('btnInstallPwa').addEventListener('click', triggerInstall);
    $('btnSettingsInstall').addEventListener('click', triggerInstall);

    $('btnEliminateAllMatches').addEventListener('click', () => eliminateAllMatches(false));
    $('btnEliminateExactMatches').addEventListener('click', () => eliminateAllMatches(true));

    $('btnEmptyDemo').addEventListener('click', loadDemoData);
    $('btnLoadDemo').addEventListener('click', loadDemoData);
    $('btnClearEliminated').addEventListener('click', () =>
      clearData('eliminated', '¿Borrar el historial de coincidencias eliminadas?')
    );
    $('btnClearPending').addEventListener('click', () =>
      clearData('pending', '¿Borrar todos los registros pendientes de ambas columnas?')
    );
    $('btnClearAll').addEventListener('click', () =>
      clearData('all', '¿Reiniciar todo (pendientes y eliminados)?')
    );

    $('btnExportCsv').addEventListener('click', () => {
      const csv = LocalStore.buildCsv();
      downloadBlob(csv, 'text/csv;charset=utf-8', `registros-ventas-${timestampSlug()}.csv`);
      showToast('Reporte CSV descargado');
    });

    $('btnExportJson').addEventListener('click', () => {
      const json = LocalStore.exportBackupJson();
      downloadBlob(json, 'application/json;charset=utf-8', `respaldo-cuadraventas-${timestampSlug()}.json`);
      showToast('Respaldo JSON guardado');
    });

    $('btnImportJson').addEventListener('click', () => {
      $('importJsonFile').click();
    });

    $('importJsonFile').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          state.snapshot = LocalStore.importBackupJson(String(reader.result || ''));
          render();
          showToast('Respaldo restaurado correctamente');
        } catch (err) {
          showToast(err.message || 'No se pudo leer el archivo');
        }
        e.target.value = '';
      };
      reader.readAsText(file);
    });

    $('setThreshold').addEventListener('input', (e) => {
      $('thresholdValue').textContent = `${e.target.value}%`;
    });

    document.querySelectorAll('.chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('setCurrency').value = btn.dataset.curr;
      });
    });

    $('settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const updated = {
        columnAName: $('setColA').value.trim() || 'Ventas',
        columnBName: $('setColB').value.trim() || 'Pagos / Depósitos',
        currencySymbol: $('setCurrency').value.trim() || '$',
        nameSimilarityThreshold: Number($('setThreshold').value) / 100,
        amountTolerance: Math.max(0, parseFloat($('setTolerance').value.replace(',', '.')) || 0),
        ignoreCaseAndAccents: $('setIgnoreCase').checked,
        autoEliminateOnAdd: $('setAutoEliminate').checked
      };
      saveSettings(updated);
    });

    document.addEventListener('click', (e) => {
      const quickElim = e.target.closest('[data-action="quick-eliminate"]');
      if (quickElim) {
        e.stopPropagation();
        eliminatePair(quickElim.dataset.left, quickElim.dataset.right);
        return;
      }

      const elimBtn = e.target.closest('[data-action="eliminate-pair"]');
      if (elimBtn) {
        eliminatePair(elimBtn.dataset.left, elimBtn.dataset.right);
        return;
      }

      const restoreBtn = e.target.closest('[data-action="restore-pair"]');
      if (restoreBtn) {
        restorePair(restoreBtn.dataset.pairId);
        return;
      }

      const editTarget = e.target.closest('[data-action="edit-record"]');
      if (editTarget) {
        openEditModal(editTarget.dataset.id);
      }
    });
  }

  initEvents();
  loadState();
})();
