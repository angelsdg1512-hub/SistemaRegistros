(() => {
  'use strict';

  const STORAGE_KEY = 'cuadraventas_state_v1';
  const MIN_TOKEN_MATCH_SCORE = 0.70;

  function roundMoney(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  function roundScore(value) {
    return Math.round(value * 10000) / 10000;
  }

  function generateId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    }
    return (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).slice(0, 12);
  }

  function defaultSettings() {
    return {
      columnAName: 'Ventas',
      columnBName: 'Pagos / Depósitos',
      currencySymbol: '$',
      nameSimilarityThreshold: 0.75,
      amountTolerance: 0.00,
      ignoreCaseAndAccents: true,
      autoEliminateOnAdd: false
    };
  }

  function normalizeSettings(raw) {
    const base = { ...defaultSettings(), ...(raw || {}) };
    base.columnAName = String(base.columnAName || '').trim() || 'Ventas';
    base.columnBName = String(base.columnBName || '').trim() || 'Pagos / Depósitos';
    base.currencySymbol = String(base.currencySymbol || '').trim() || '$';
    base.nameSimilarityThreshold = Math.min(1, Math.max(0.5, Number(base.nameSimilarityThreshold) || 0.75));
    base.amountTolerance = Math.max(0, roundMoney(Number(base.amountTolerance) || 0));
    base.ignoreCaseAndAccents = Boolean(base.ignoreCaseAndAccents);
    base.autoEliminateOnAdd = Boolean(base.autoEliminateOnAdd);
    return base;
  }

  function normalizeName(input, ignoreCaseAndAccents = true) {
    if (!input || !String(input).trim()) return '';
    const trimmed = String(input).trim();
    if (!ignoreCaseAndAccents) {
      return trimmed.replace(/\s+/g, ' ');
    }
    return trimmed
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[,.\-_/'’]+/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function damerauLevenshteinDistance(a, b) {
    const n = a.length;
    const m = b.length;
    if (n === 0) return m;
    if (m === 0) return n;

    const d = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 0; i <= n; i++) d[i][0] = i;
    for (let j = 0; j <= m; j++) d[0][j] = j;

    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let best = Math.min(
          d[i - 1][j] + 1,
          d[i][j - 1] + 1,
          d[i - 1][j - 1] + cost
        );
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          best = Math.min(best, d[i - 2][j - 2] + 1);
        }
        d[i][j] = best;
      }
    }

    return d[n][m];
  }

  function damerauLevenshteinSimilarity(a, b) {
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) return 1.0;
    return Math.max(0, 1 - damerauLevenshteinDistance(a, b) / maxLen);
  }

  function calculateTokenAlignmentScore(tokensA, tokensB) {
    const shorter = tokensA.length <= tokensB.length ? tokensA : tokensB;
    const longer = tokensA.length <= tokensB.length ? tokensB : tokensA;

    const pairs = [];
    for (let i = 0; i < shorter.length; i++) {
      for (let j = 0; j < longer.length; j++) {
        const sim = damerauLevenshteinSimilarity(shorter[i], longer[j]);
        if (sim >= MIN_TOKEN_MATCH_SCORE) {
          pairs.push({ i, j, sim });
        }
      }
    }

    pairs.sort((x, y) => y.sim - x.sim);

    const usedShort = new Array(shorter.length).fill(false);
    const usedLong = new Array(longer.length).fill(false);
    let totalScore = 0;

    for (const p of pairs) {
      if (usedShort[p.i] || usedLong[p.j]) continue;
      usedShort[p.i] = true;
      usedLong[p.j] = true;
      totalScore += p.sim;
    }

    const shorterCoverage = totalScore / shorter.length;
    const longerCoverage = totalScore / longer.length;
    const combined = 0.60 * shorterCoverage + 0.40 * longerCoverage;
    return combined >= 0.9999 ? 0.98 : combined;
  }

  function calculateNameSimilarity(nameA, nameB, ignoreCaseAndAccents = true) {
    const normA = normalizeName(nameA, ignoreCaseAndAccents);
    const normB = normalizeName(nameB, ignoreCaseAndAccents);

    if (!normA || !normB) return 0;
    if (normA === normB) return 1.0;

    if (!ignoreCaseAndAccents) {
      return roundScore(damerauLevenshteinSimilarity(normA, normB));
    }

    const compactA = normA.replace(/\s+/g, '');
    const compactB = normB.replace(/\s+/g, '');
    if (compactA === compactB) return 0.98;

    const tokensA = normA.split(' ').filter(Boolean);
    const tokensB = normB.split(' ').filter(Boolean);

    if (tokensA.length === 1 && tokensB.length === 1) {
      return roundScore(damerauLevenshteinSimilarity(tokensA[0], tokensB[0]));
    }

    const tokenScore = calculateTokenAlignmentScore(tokensA, tokensB);
    if (tokensA.length === 1 || tokensB.length === 1) {
      const compactSim = damerauLevenshteinSimilarity(compactA, compactB);
      return roundScore(Math.max(tokenScore, compactSim));
    }

    return roundScore(tokenScore);
  }

  function buildReason(nameSim, amountDiff, currencySymbol) {
    const pct = Math.round(nameSim * 100);
    if (nameSim >= 0.9999 && amountDiff === 0) {
      return 'Coincidencia exacta de nombre y monto';
    }
    if (amountDiff === 0) {
      return `Nombre similar (${pct}%) y monto exacto`;
    }
    return `Nombre similar (${pct}%), dif. monto ${currencySymbol}${amountDiff.toFixed(2)}`;
  }

  function findMatches(records, rawSettings) {
    const settings = normalizeSettings(rawSettings);
    const leftRecords = records
      .filter((r) => r.side === 'A')
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const rightRecords = records
      .filter((r) => r.side === 'B')
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    if (leftRecords.length === 0 || rightRecords.length === 0) {
      return [];
    }

    const allCandidates = [];
    for (const left of leftRecords) {
      for (const right of rightRecords) {
        const amountDiff = roundMoney(Math.abs(left.amount - right.amount));
        if (amountDiff > settings.amountTolerance) continue;

        const nameSim = calculateNameSimilarity(left.name, right.name, settings.ignoreCaseAndAccents);
        if (nameSim < settings.nameSimilarityThreshold) continue;

        const isExactMatch = nameSim >= 0.9999 && amountDiff === 0;
        const amountScore = settings.amountTolerance === 0
          ? 1.0
          : Math.max(0, 1 - (amountDiff / settings.amountTolerance) * 0.15);
        const overallScore = isExactMatch
          ? 1.0
          : roundScore(nameSim * 0.85 + amountScore * 0.15);

        allCandidates.push({
          left,
          right,
          nameSimilarity: nameSim,
          amountDifference: amountDiff,
          overallScore,
          isExactMatch,
          reason: buildReason(nameSim, amountDiff, settings.currencySymbol)
        });
      }
    }

    allCandidates.sort((x, y) => {
      if (x.isExactMatch !== y.isExactMatch) return y.isExactMatch ? 1 : -1;
      if (x.amountDifference !== y.amountDifference) return x.amountDifference - y.amountDifference;
      if (x.nameSimilarity !== y.nameSimilarity) return y.nameSimilarity - x.nameSimilarity;
      const leftDateCmp = new Date(x.left.createdAt) - new Date(y.left.createdAt);
      if (leftDateCmp !== 0) return leftDateCmp;
      return new Date(x.right.createdAt) - new Date(y.right.createdAt);
    });

    const usedLeft = new Set();
    const usedRight = new Set();
    const selected = [];

    for (const c of allCandidates) {
      if (usedLeft.has(c.left.id) || usedRight.has(c.right.id)) continue;
      usedLeft.add(c.left.id);
      usedRight.add(c.right.id);
      selected.push(c);
    }

    return selected;
  }

  function loadRawState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return {
          settings: defaultSettings(),
          records: [],
          eliminatedPairs: []
        };
      }
      const parsed = JSON.parse(raw);
      return {
        settings: normalizeSettings(parsed.settings),
        records: Array.isArray(parsed.records) ? parsed.records : [],
        eliminatedPairs: Array.isArray(parsed.eliminatedPairs) ? parsed.eliminatedPairs : []
      };
    } catch {
      return {
        settings: defaultSettings(),
        records: [],
        eliminatedPairs: []
      };
    }
  }

  function saveRawState(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function buildSnapshot(data) {
    const settings = normalizeSettings(data.settings);
    const columnA = data.records
      .filter((r) => r.side === 'A')
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const columnB = data.records
      .filter((r) => r.side === 'B')
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const matches = findMatches(data.records, settings);

    const totalA = roundMoney(columnA.reduce((acc, r) => acc + Number(r.amount || 0), 0));
    const totalB = roundMoney(columnB.reduce((acc, r) => acc + Number(r.amount || 0), 0));
    const eliminatedTotalA = roundMoney(data.eliminatedPairs.reduce((acc, p) => acc + Number(p.left?.amount || 0), 0));
    const eliminatedTotalB = roundMoney(data.eliminatedPairs.reduce((acc, p) => acc + Number(p.right?.amount || 0), 0));

    return {
      settings,
      columnA,
      columnB,
      matches,
      eliminatedPairs: data.eliminatedPairs,
      summary: {
        countA: columnA.length,
        countB: columnB.length,
        totalA,
        totalB,
        difference: roundMoney(totalA - totalB),
        pendingMatchCount: matches.length,
        exactMatchCount: matches.filter((m) => m.isExactMatch).length,
        eliminatedCount: data.eliminatedPairs.length,
        eliminatedTotalA,
        eliminatedTotalB
      }
    };
  }

  function eliminatePairInData(data, leftId, rightId, automatic = false) {
    const leftIdx = data.records.findIndex((r) => r.id === leftId && r.side === 'A');
    const rightIdx = data.records.findIndex((r) => r.id === rightId && r.side === 'B');
    if (leftIdx === -1 || rightIdx === -1) return null;

    const left = data.records[leftIdx];
    const right = data.records[rightIdx];

    data.records = data.records.filter((r) => r.id !== left.id && r.id !== right.id);

    const pair = {
      id: generateId(),
      left,
      right,
      nameSimilarity: calculateNameSimilarity(left.name, right.name, data.settings.ignoreCaseAndAccents),
      amountDifference: roundMoney(Math.abs(left.amount - right.amount)),
      eliminatedAutomatically: automatic,
      eliminatedAt: new Date().toISOString()
    };

    data.eliminatedPairs.unshift(pair);
    return pair;
  }

  function eliminateMatchesInData(data, automatic = false, onlyExact = false) {
    const matches = findMatches(data.records, data.settings);
    const eliminated = [];
    for (const m of matches) {
      if (onlyExact && !m.isExactMatch) continue;
      const pair = eliminatePairInData(data, m.left.id, m.right.id, automatic);
      if (pair) eliminated.push(pair);
    }
    return eliminated;
  }

  function escapeCsv(value) {
    const str = String(value ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function formatDateCsv(iso) {
    try {
      const d = new Date(iso);
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
      return '';
    }
  }

  const LocalStore = {
    getSnapshot() {
      const data = loadRawState();
      return buildSnapshot(data);
    },

    addRecord({ side, name, amount, note }) {
      const cleanName = String(name || '').trim();
      const cleanAmount = roundMoney(amount);
      if (!cleanName) throw new Error('El nombre es obligatorio.');
      if (Number.isNaN(cleanAmount) || cleanAmount <= 0) throw new Error('El monto debe ser mayor que 0.');

      const data = loadRawState();
      const record = {
        id: generateId(),
        side: side === 'B' ? 'B' : 'A',
        name: cleanName,
        amount: cleanAmount,
        note: note && String(note).trim() ? String(note).trim() : null,
        createdAt: new Date().toISOString()
      };

      data.records.push(record);

      let autoEliminated = [];
      if (data.settings.autoEliminateOnAdd) {
        autoEliminated = eliminateMatchesInData(data, true, false);
      }

      saveRawState(data);
      return { record, autoEliminated, snapshot: buildSnapshot(data) };
    },

    updateRecord(id, { name, amount, note }) {
      const cleanName = String(name || '').trim();
      const cleanAmount = roundMoney(amount);
      if (!cleanName) throw new Error('El nombre es obligatorio.');
      if (Number.isNaN(cleanAmount) || cleanAmount <= 0) throw new Error('El monto debe ser mayor que 0.');

      const data = loadRawState();
      const existing = data.records.find((r) => r.id === id);
      if (!existing) throw new Error('Registro no encontrado.');

      existing.name = cleanName;
      existing.amount = cleanAmount;
      existing.note = note && String(note).trim() ? String(note).trim() : null;

      saveRawState(data);
      return buildSnapshot(data);
    },

    deleteRecord(id) {
      const data = loadRawState();
      const before = data.records.length;
      data.records = data.records.filter((r) => r.id !== id);
      if (data.records.length === before) throw new Error('Registro no encontrado.');
      saveRawState(data);
      return buildSnapshot(data);
    },

    eliminatePair(leftId, rightId) {
      const data = loadRawState();
      const pair = eliminatePairInData(data, leftId, rightId, false);
      if (!pair) throw new Error('No se encontró el par de registros.');
      saveRawState(data);
      return { eliminated: pair, snapshot: buildSnapshot(data) };
    },

    eliminateAllMatches(onlyExact = false) {
      const data = loadRawState();
      const eliminated = eliminateMatchesInData(data, false, onlyExact);
      if (eliminated.length > 0) saveRawState(data);
      return { eliminated, snapshot: buildSnapshot(data) };
    },

    restorePair(pairId) {
      const data = loadRawState();
      const idx = data.eliminatedPairs.findIndex((p) => p.id === pairId);
      if (idx === -1) throw new Error('No se encontró el registro eliminado.');

      const [pair] = data.eliminatedPairs.splice(idx, 1);
      data.records.push(pair.left, pair.right);
      saveRawState(data);
      return { restored: pair, snapshot: buildSnapshot(data) };
    },

    updateSettings(newSettings) {
      const data = loadRawState();
      data.settings = normalizeSettings(newSettings);
      if (data.settings.autoEliminateOnAdd) {
        eliminateMatchesInData(data, true, false);
      }
      saveRawState(data);
      return buildSnapshot(data);
    },

    loadDemoData() {
      const data = loadRawState();
      const now = Date.now();
      const ago = (mins) => new Date(now - mins * 60000).toISOString();

      const demo = [
        { id: generateId(), side: 'A', name: 'María José López', amount: 125.00, note: 'Pedido #101', createdAt: ago(45) },
        { id: generateId(), side: 'A', name: 'Juan Carlos Pérez', amount: 48.50, note: 'Efectivo / Transfer', createdAt: ago(40) },
        { id: generateId(), side: 'A', name: 'Ana Sofía Núñez', amount: 80.00, note: 'Pedido #103', createdAt: ago(35) },
        { id: generateId(), side: 'A', name: 'Carlos Mendoza', amount: 210.00, note: 'Factura #14', createdAt: ago(30) },
        { id: generateId(), side: 'A', name: 'Laura Gómez', amount: 35.00, note: 'Pendiente de pago', createdAt: ago(20) },

        { id: generateId(), side: 'B', name: 'Maria Lopez', amount: 125.00, note: 'Transferencia bancaria', createdAt: ago(38) },
        { id: generateId(), side: 'B', name: 'Juan Perez', amount: 48.50, note: 'SINPE / Depósito', createdAt: ago(32) },
        { id: generateId(), side: 'B', name: 'Ana Sofia Nunez', amount: 80.00, note: 'Depósito exacto', createdAt: ago(25) },
        { id: generateId(), side: 'B', name: 'Pedro Ramírez', amount: 60.00, note: 'Pago sin venta registrada', createdAt: ago(10) }
      ];

      data.records.push(...demo);
      saveRawState(data);
      return buildSnapshot(data);
    },

    clear(scope = 'all') {
      const data = loadRawState();
      if (scope === 'pending') {
        data.records = [];
      } else if (scope === 'eliminated') {
        data.eliminatedPairs = [];
      } else {
        data.records = [];
        data.eliminatedPairs = [];
      }
      saveRawState(data);
      return buildSnapshot(data);
    },

    buildCsv() {
      const snap = this.getSnapshot();
      const lines = ['Estado,Columna,Nombre,Monto,Nota,Fecha,Similitud'];

      for (const r of snap.columnA) {
        lines.push([
          'Pendiente',
          snap.settings.columnAName,
          r.name,
          Number(r.amount).toFixed(2),
          r.note || '',
          formatDateCsv(r.createdAt),
          ''
        ].map(escapeCsv).join(','));
      }

      for (const r of snap.columnB) {
        lines.push([
          'Pendiente',
          snap.settings.columnBName,
          r.name,
          Number(r.amount).toFixed(2),
          r.note || '',
          formatDateCsv(r.createdAt),
          ''
        ].map(escapeCsv).join(','));
      }

      for (const p of snap.eliminatedPairs) {
        const sim = `${Math.round(p.nameSimilarity * 100)}%`;
        lines.push([
          'Eliminado (Cuadrado)',
          snap.settings.columnAName,
          p.left.name,
          Number(p.left.amount).toFixed(2),
          p.left.note || '',
          formatDateCsv(p.eliminatedAt),
          sim
        ].map(escapeCsv).join(','));
        lines.push([
          'Eliminado (Cuadrado)',
          snap.settings.columnBName,
          p.right.name,
          Number(p.right.amount).toFixed(2),
          p.right.note || '',
          formatDateCsv(p.eliminatedAt),
          sim
        ].map(escapeCsv).join(','));
      }

      return '\uFEFF' + lines.join('\r\n');
    },

    exportBackupJson() {
      const data = loadRawState();
      return JSON.stringify(data, null, 2);
    },

    importBackupJson(jsonText) {
      const parsed = JSON.parse(jsonText);
      if (!parsed || !Array.isArray(parsed.records)) {
        throw new Error('Archivo de respaldo inválido.');
      }
      const normalized = {
        settings: normalizeSettings(parsed.settings),
        records: parsed.records,
        eliminatedPairs: Array.isArray(parsed.eliminatedPairs) ? parsed.eliminatedPairs : []
      };
      saveRawState(normalized);
      return buildSnapshot(normalized);
    }
  };

  window.CuadraVentasEngine = {
    normalizeName,
    calculateNameSimilarity,
    findMatches,
    LocalStore
  };
})();
