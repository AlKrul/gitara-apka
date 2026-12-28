/**
 * Podzielona Biblioteka / Pulpit dla Wizualizera 3D (wzorowana na Studio TAB).
 * Czysty moduł ES bez zależności DOM (współdzielony przez neckVisualizer3d.js i testy).
 */
import { uiIcon } from '../uiIcons.js';

export const VIZ_LIBRARY_FOLDERS = Object.freeze([
  { id: 'demos', label: 'Gotowe melodie', desc: 'Wbudowane lekcje 3D oraz utwory Demo', icon: 'sparkle', badge: 'Demo' },
  { id: 'studio', label: 'Studio TAB', desc: 'Zapisane utwory wielościeżkowe i przykłady Demo', icon: 'score', badge: 'Studio TAB' },
  { id: 'composer', label: 'Kompozytor', desc: 'Własne i wbudowane progresje akordów', icon: 'music', badge: 'Kompozytor' },
  { id: 'sweeps', label: 'Sweep Picking', desc: 'Zapisane układy Sweep i wbudowane arpeggia', icon: 'bolt', badge: 'Sweep' },
  { id: 'exercises', label: 'Biblioteka ćwiczeń', desc: 'Własne ćwiczenia TAB oraz ćwiczenia skalowe', icon: 'edit', badge: 'Ćwiczenie' }
]);

export const VIZ_DESK_GRID = Object.freeze({ padX: 18, padY: 18, colW: 228, rowH: 156, cols: 4 });

export function snapVizDesktopPoint(x, y, cols = VIZ_DESK_GRID.cols) {
  const safeCols = Math.max(1, Number(cols) || VIZ_DESK_GRID.cols);
  const col = Math.max(0, Math.min(safeCols - 1, Math.round(((Number(x) || 0) - VIZ_DESK_GRID.padX) / VIZ_DESK_GRID.colW)));
  const row = Math.max(0, Math.round(((Number(y) || 0) - VIZ_DESK_GRID.padY) / VIZ_DESK_GRID.rowH));
  return {
    col,
    row,
    x: VIZ_DESK_GRID.padX + col * VIZ_DESK_GRID.colW,
    y: VIZ_DESK_GRID.padY + row * VIZ_DESK_GRID.rowH
  };
}

export function resolveVizDesktopDrop(
  positions,
  draggedKey,
  rawX,
  rawY,
  allKeys,
  { cols = VIZ_DESK_GRID.cols, reservedCells = [] } = {}
) {
  const safeCols = Math.max(1, Number(cols) || VIZ_DESK_GRID.cols);
  const srcPos = (positions && typeof positions === 'object') ? positions : {};
  const keys = Array.isArray(allKeys) ? allKeys.filter(Boolean) : [];
  const reserved = new Set(Array.isArray(reservedCells) ? reservedCells : []);
  const cellKey = (c, r) => `${c}:${r}`;
  const findFirstFree = (startIdx = 0) => {
    for (let idx = startIdx; idx < 1000; idx++) {
      const c = idx % safeCols;
      const r = Math.floor(idx / safeCols);
      const ck = cellKey(c, r);
      if (!reserved.has(ck) && !used.has(ck)) return { col: c, row: r };
    }
    return { col: 0, row: 0 };
  };

  const used = new Set();
  const cellByKey = new Map();
  keys.forEach((k, idx) => {
    const saved = srcPos[k];
    let cell = null;
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      const sn = snapVizDesktopPoint(saved.x, saved.y, safeCols);
      const ck = cellKey(sn.col, sn.row);
      if (!reserved.has(ck) && !used.has(ck)) cell = { col: sn.col, row: sn.row };
    }
    if (!cell) cell = findFirstFree(idx);
    used.add(cellKey(cell.col, cell.row));
    cellByKey.set(k, cell);
  });

  if (draggedKey && cellByKey.has(draggedKey)) {
    const oldCell = cellByKey.get(draggedKey);
    let target = snapVizDesktopPoint(rawX, rawY, safeCols);
    if (reserved.has(cellKey(target.col, target.row))) {
      // Znajdź najbliższą niezarezerwowaną komórkę
      let best = null;
      let bestDist = Infinity;
      for (let r = 0; r <= target.row + 2; r++) {
        for (let c = 0; c < safeCols; c++) {
          if (reserved.has(cellKey(c, r))) continue;
          const d = Math.hypot(c - target.col, r - target.row);
          if (d < bestDist) { bestDist = d; best = { col: c, row: r }; }
        }
      }
      if (best) target = { ...target, col: best.col, row: best.row };
    }
    const targetCk = cellKey(target.col, target.row);
    let occupant = null;
    for (const [k, c] of cellByKey.entries()) {
      if (k !== draggedKey && cellKey(c.col, c.row) === targetCk) {
        occupant = k;
        break;
      }
    }
    cellByKey.set(draggedKey, { col: target.col, row: target.row });
    if (occupant) {
      cellByKey.set(occupant, { col: oldCell.col, row: oldCell.row });
    }
  }

  const nextPositions = { ...srcPos };
  for (const [k, c] of cellByKey.entries()) {
    nextPositions[k] = {
      x: VIZ_DESK_GRID.padX + c.col * VIZ_DESK_GRID.colW,
      y: VIZ_DESK_GRID.padY + c.row * VIZ_DESK_GRID.rowH
    };
  }
  return nextPositions;
}

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSongMeasureCount(song) {
  if (!song || !Array.isArray(song.tracks) || song.tracks.length === 0) return 0;
  let maxM = 0;
  for (const tr of song.tracks) {
    if (tr && Array.isArray(tr.measures) && tr.measures.length > maxM) {
      maxM = tr.measures.length;
    }
  }
  return maxM;
}

function collectUniqueSubFolders(entries) {
  const seen = new Set();
  const out = [];
  for (const it of entries) {
    const sf = String(it?.subFolder || '').trim();
    if (!sf) continue;
    const key = sf.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(sf);
    }
  }
  return out;
}

export function buildVisualizerLibraryCatalog({
  studioItems = [],
  studioDemos = [],
  allProgressions = [],
  progressionFolderMap = {},
  sweepItems = [],
  tabItems = [],
  workshopExercises = [],
  builtinLessons = []
} = {}) {
  const folderMap = (progressionFolderMap && typeof progressionFolderMap === 'object')
    ? progressionFolderMap
    : {};

  const byFolder = {
    studio: [],
    composer: [],
    sweeps: [],
    exercises: [],
    demos: []
  };

  // 1. Studio TAB (zapisane utwory + wbudowane Demo)
  for (const it of (Array.isArray(studioItems) ? studioItems : [])) {
    if (!it || !it.id) continue;
    const song = it.song || null;
    const bpm = Number(song?.tempoBpm || it.bpm) || 120;
    const tracks = Array.isArray(song?.tracks) ? song.tracks.length : 1;
    const bars = getSongMeasureCount(song);
    const title = String(song?.title || it.name || it.title || 'Projekt Studio TAB').trim();
    const subFolder = String(it.folder || '').trim() || 'Bez katalogu';
    const isImport = it.source === 'imported';
    byFolder.studio.push({
      id: `studio:${it.id}`,
      folderId: 'studio',
      sourceId: `studio_lib:${it.id}`,
      title,
      subtitle: String(song?.artist || (isImport ? 'Plik importowany' : 'Projekt lokalny')).trim(),
      meta: `${bpm} BPM · ${tracks} ś. · ${bars} t.`,
      subFolder,
      badge: isImport ? 'Import' : 'Studio TAB',
      isDemo: false
    });
  }
  for (const d of (Array.isArray(studioDemos) ? studioDemos : [])) {
    if (!d || !d.demoKey) continue;
    const song = d.song || null;
    const bpm = Number(song?.tempoBpm) || 120;
    const title = String(d.name || song?.title || d.demoKey).trim();
    byFolder.studio.push({
      id: `studio_demo:${d.demoKey}`,
      folderId: 'studio',
      sourceId: `demo:${d.demoKey}`,
      title,
      subtitle: 'Przykład wbudowany',
      meta: `${bpm} BPM · Demo TAB`,
      subFolder: 'Demo',
      badge: 'Demo',
      isDemo: true
    });
  }

  // 2. Kompozytor (własne przed wbudowanymi, deduplikacja po id)
  const progSeen = new Set();
  const rawProgs = Array.isArray(allProgressions) ? allProgressions.filter(p => p && p.id) : [];
  const sortedProgs = [
    ...rawProgs.filter(p => Boolean(p._custom)),
    ...rawProgs.filter(p => !p._custom)
  ];
  for (const p of sortedProgs) {
    const pid = String(p.id);
    if (progSeen.has(pid)) continue;
    progSeen.add(pid);
    const isCustom = Boolean(p._custom);
    const subFolder = isCustom
      ? (String(folderMap[pid] || p.folder || '').trim() || 'Własne')
      : 'Wbudowane';
    const secChords = Array.isArray(p?.composerData?.songSections?.[0]?.chords)
      ? p.composerData.songSections[0].chords
      : [];
    const barSymbols = Array.isArray(p.bars)
      ? p.bars.map(b => b?.symbol).filter(Boolean)
      : secChords.map(c => c?.customLabel || c?.symbol).filter(Boolean);
    const chordCount = barSymbols.length || secChords.length || (Array.isArray(p.bars) ? p.bars.length : 0);
    const bpm = Number(p.bpm || p?.composerData?.bpm) || 92;
    const preview = barSymbols.slice(0, 4).join(' → ');
    byFolder.composer.push({
      id: `composer:${pid}`,
      folderId: 'composer',
      sourceId: `prog_lib:${pid}`,
      title: String(p.title || p.name || 'Progresja akordów').trim(),
      subtitle: preview || String(p.style || (isCustom ? 'Własna progresja' : 'Progresja wbudowana')).trim(),
      meta: `${bpm} BPM · ${chordCount} akord.`,
      subFolder,
      badge: isCustom ? 'Własna' : 'Wbudowana',
      isDemo: !isCustom
    });
  }

  // 3. Sweep Picking (zapisane układy + wbudowany przykład neoklasyczny)
  for (const it of (Array.isArray(sweepItems) ? sweepItems : [])) {
    if (!it || !it.id) continue;
    const segs = Array.isArray(it.items) ? it.items : [];
    const chain = segs.map(s => s?.symbol).filter(Boolean).join(' → ');
    byFolder.sweeps.push({
      id: `sweep:${it.id}`,
      folderId: 'sweeps',
      sourceId: `sweep_lib:${it.id}`,
      title: String(it.name || it.title || 'Układ Sweep').trim(),
      subtitle: chain || 'Zapisany układ Sweep Picking',
      meta: `${segs.length} ogniw${chain ? ` · ${chain}` : ''}`,
      subFolder: 'Moje Sweepy',
      badge: 'Sweep',
      isDemo: false
    });
  }
  const lessonsArr = Array.isArray(builtinLessons) ? builtinLessons : [];
  const neoSweep = lessonsArr.find(l => l && l.id === 'lesson_sweep_neoclassical');
  if (neoSweep) {
    byFolder.sweeps.push({
      id: `sweep_builtin:${neoSweep.id}`,
      folderId: 'sweeps',
      sourceId: neoSweep.id,
      title: String(neoSweep.title || 'Neoklasyczny Sweep').trim(),
      subtitle: 'Wbudowany przykład Sweep Picking',
      meta: `${Number(neoSweep.bpm) || 96} BPM · ${Array.isArray(neoSweep.events) ? neoSweep.events.length : 0} zdarzeń`,
      subFolder: 'Wbudowane',
      badge: 'Demo Sweep',
      isDemo: true
    });
  }

  // 4. Biblioteka ćwiczeń (własne TAB-y + ćwiczenia skalowe / techniczne)
  const seenTabIds = new Set();
  for (const tb of (Array.isArray(tabItems) ? tabItems : [])) {
    if (!tb || !tb.id) continue;
    const tid = String(tb.id);
    seenTabIds.add(tid);
    const evLen = Array.isArray(tb.recordedEvents) ? tb.recordedEvents.length : 0;
    const bpm = Number(tb.bpm || tb.tempoBpm) || 120;
    byFolder.exercises.push({
      id: `tab:${tid}`,
      folderId: 'exercises',
      sourceId: `tab_lib:${tid}`,
      title: String(tb.title || tb.name || 'Ćwiczenie TAB').trim(),
      subtitle: String(tb.category || 'Własna tabulatura').trim(),
      meta: `${evLen} zdarzeń · ${bpm} BPM`,
      subFolder: 'Własne TAB',
      badge: 'Własny TAB',
      isDemo: false
    });
  }
  for (const ex of (Array.isArray(workshopExercises) ? workshopExercises : [])) {
    if (!ex || !ex.id) continue;
    const exId = String(ex.id);
    if (seenTabIds.has(exId)) continue;
    const cat = String(ex.category || 'Ćwiczenia skalowe').trim();
    const lvl = String(ex.level || 'Ćwiczenie').trim();
    byFolder.exercises.push({
      id: `workshop:${exId}`,
      folderId: 'exercises',
      sourceId: `workshop_ex:${exId}`,
      title: String(ex.title || ex.name || 'Ćwiczenie skalowe').trim(),
      subtitle: `${cat} · ${lvl}`,
      meta: `${cat} · ${lvl}`,
      subFolder: cat,
      badge: lvl,
      isDemo: true
    });
  }

  // 5. Gotowe melodie i Demo (lekcje 3D + demo ze Studio TAB)
  for (const l of lessonsArr) {
    if (!l || !l.id) continue;
    byFolder.demos.push({
      id: `lesson:${l.id}`,
      folderId: 'demos',
      sourceId: String(l.id),
      title: String(l.title || l.id).trim(),
      subtitle: 'Wbudowana lekcja 3D',
      meta: `${Number(l.bpm) || 92} BPM · ${Array.isArray(l.events) ? l.events.length : 0} zdarzeń`,
      subFolder: 'Lekcje 3D',
      badge: 'Lekcja 3D',
      isDemo: true
    });
  }
  for (const d of (Array.isArray(studioDemos) ? studioDemos : [])) {
    if (!d || !d.demoKey) continue;
    const song = d.song || null;
    const bpm = Number(song?.tempoBpm) || 120;
    byFolder.demos.push({
      id: `demo:${d.demoKey}`,
      folderId: 'demos',
      sourceId: `demo:${d.demoKey}`,
      title: String(d.name || song?.title || d.demoKey).trim(),
      subtitle: 'Utwór demonstracyjny Studio TAB',
      meta: `${bpm} BPM · Demo TAB`,
      subFolder: 'Demo Studio TAB',
      badge: 'Demo TAB',
      isDemo: true
    });
  }

  const folders = VIZ_LIBRARY_FOLDERS.map(def => {
    const entries = byFolder[def.id] || [];
    return {
      ...def,
      count: entries.length,
      subFolders: collectUniqueSubFolders(entries),
      previewNames: entries.slice(0, 3).map(e => e.title)
    };
  });

  // Unikalne elementy (globalny widok / wyszukiwanie)
  const uniqueBySource = new Map();
  for (const def of VIZ_LIBRARY_FOLDERS) {
    for (const item of (byFolder[def.id] || [])) {
      if (!uniqueBySource.has(item.sourceId)) {
        uniqueBySource.set(item.sourceId, item);
      }
    }
  }
  const items = Array.from(uniqueBySource.values());

  return {
    items,
    byFolder,
    folders,
    totalCount: items.length
  };
}

export function filterVisualizerLibraryItems(
  catalog,
  { folderId = '__all__', subFolder = '__all__', query = '' } = {}
) {
  if (!catalog || typeof catalog !== 'object') return [];
  const q = String(query || '').trim().toLowerCase();
  const folderLabelMap = new Map(
    (catalog.folders || VIZ_LIBRARY_FOLDERS).map(f => [f.id, f.label.toLowerCase()])
  );

  let pool;
  if (!folderId || folderId === '__all__') {
    pool = Array.isArray(catalog.items) ? catalog.items : [];
  } else {
    pool = Array.isArray(catalog.byFolder?.[folderId]) ? catalog.byFolder[folderId] : [];
  }

  const sfNorm = (subFolder && subFolder !== '__all__')
    ? String(subFolder).trim().toLowerCase()
    : '';

  return pool.filter(it => {
    if (!it) return false;
    if (sfNorm && String(it.subFolder || '').trim().toLowerCase() !== sfNorm) {
      return false;
    }
    if (!q) return true;
    const fLabel = folderLabelMap.get(it.folderId) || '';
    const hay = [
      it.title,
      it.subtitle,
      it.meta,
      it.subFolder,
      it.badge,
      fLabel
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

export function renderVisualizerLibraryHtml({
  catalog,
  activeFolder = '__all__',
  activeSubFolder = '__all__',
  viewMode = 'desktop',
  query = '',
  desktopPositions = {},
  currentSummaries = {},
  activeSourceId = '',
  activeTitle = ''
} = {}) {
  const safeCatalog = catalog || buildVisualizerLibraryCatalog();
  const knownFolderIds = new Set(VIZ_LIBRARY_FOLDERS.map(f => f.id));
  const effFolder = knownFolderIds.has(activeFolder) ? activeFolder : '__all__';
  const effFolderObj = effFolder !== '__all__'
    ? safeCatalog.folders.find(f => f.id === effFolder) || null
    : null;
  const effSubFolders = effFolderObj ? (effFolderObj.subFolders || []) : [];
  const effSubFolder = (activeSubFolder && activeSubFolder !== '__all__' && effSubFolders.includes(activeSubFolder))
    ? activeSubFolder
    : '__all__';

  const visibleItems = filterVisualizerLibraryItems(safeCatalog, {
    folderId: effFolder,
    subFolder: effSubFolder,
    query
  });

  const qTrim = String(query || '').trim();
  const showDesktop = (viewMode === 'desktop' && !qTrim);
  const posMap = (desktopPositions && typeof desktopPositions === 'object') ? desktopPositions : {};

  const folderLabelById = new Map(safeCatalog.folders.map(f => [f.id, f.label]));
  const folderIconById = new Map(safeCatalog.folders.map(f => [f.id, f.icon]));

  const quickCurCards = [
    {
      sourceId: 'studio_song',
      icon: 'score',
      title: 'Studio TAB',
      sub: currentSummaries?.studio_song || 'Bieżący utwór',
      primary: true
    },
    {
      sourceId: 'composer_prog',
      icon: 'music',
      title: 'Kompozytor',
      sub: currentSummaries?.composer_prog || 'Bieżąca progresja',
      primary: false
    },
    {
      sourceId: 'sweep_current',
      icon: 'bolt',
      title: 'Sweep Picking',
      sub: currentSummaries?.sweep_current || 'Bieżący układ',
      primary: false
    },
    {
      sourceId: 'exercise_current',
      icon: 'edit',
      title: 'Własne ćwiczenie',
      sub: currentSummaries?.exercise_current || 'Bieżąca tabulatura',
      primary: false
    }
  ];

  const renderFolderPills = safeCatalog.folders.map(f => {
    const isAct = (effFolder === f.id);
    const isDemo = (f.id === 'demos');
    return `<div class="studio-lib-folder-pill ${isAct ? 'active' : ''} ${isDemo ? 'is-demo-folder' : ''}">
      <button type="button" class="studio-lib-folder-select" data-viz-select-folder="${escapeHtml(f.id)}">
        ${uiIcon(f.icon)} <span>${escapeHtml(f.label)}</span> <small>(${f.count})</small>
      </button>
    </div>`;
  }).join('');

  const renderSubFolderPills = (effFolderObj && effSubFolders.length > 1)
    ? `<div class="studio-lib-folders" style="padding-top:2px;">
        <button type="button" class="studio-lib-folder-pill ${effSubFolder === '__all__' ? 'active' : ''}" data-viz-select-subfolder="__all__">
          <span>Wszystkie w ${escapeHtml(effFolderObj.label)}</span> <small>(${effFolderObj.count})</small>
        </button>
        ${effSubFolders.map(sf => {
          const cnt = (safeCatalog.byFolder[effFolder] || []).filter(x => x.subFolder === sf).length;
          return `<button type="button" class="studio-lib-folder-pill ${effSubFolder === sf ? 'active' : ''}" data-viz-select-subfolder="${escapeHtml(sf)}">
            ${uiIcon('folder')} <span>${escapeHtml(sf)}</span> <small>(${cnt})</small>
          </button>`;
        }).join('')}
      </div>`
    : '';

  const renderGridCard = (it) => {
    const isCurrent = Boolean(activeSourceId && activeSourceId === it.sourceId);
    const fIcon = folderIconById.get(it.folderId) || 'music';
    const fName = folderLabelById.get(it.folderId) || it.folderId;
    const tagText = effFolder === '__all__' ? `${fName} · ${it.subFolder}` : it.subFolder;
    return `<div class="studio-lib-card ${isCurrent ? 'active-song' : ''} ${it.isDemo ? 'is-demo' : ''}"
                 style="cursor:default;"
                 data-viz-tile-source="${escapeHtml(it.sourceId)}">
      <div class="studio-lib-card-top">
        <span class="studio-lib-grip" aria-hidden="true">${it.isDemo ? '★' : '♪'}</span>
        <strong class="studio-lib-card-title">${escapeHtml(it.title)}</strong>
        <span class="studio-lib-src-badge ${it.isDemo ? 'demo' : ''}">${escapeHtml(it.badge)}</span>
      </div>
      <div class="studio-lib-card-meta">${escapeHtml(it.meta || it.subtitle || '')}</div>
      <div class="studio-lib-card-bottom">
        <span class="studio-lib-folder-tag ${it.isDemo ? '' : 'muted'}" title="${escapeHtml(tagText)}">
          ${uiIcon(fIcon)} ${escapeHtml(tagText)}
        </span>
        <div class="studio-lib-card-btns">
          <button type="button" class="studio-btn sm primary" data-viz-play-source="${escapeHtml(it.sourceId)}">${uiIcon('play')} Puść 3D</button>
          <button type="button" class="studio-btn sm" data-viz-open-source="${escapeHtml(it.sourceId)}">Otwórz</button>
        </div>
      </div>
    </div>`;
  };

  const renderDesktopCanvas = () => {
    const tiles = [];
    if (effFolder === '__all__') {
      safeCatalog.folders.forEach(f => {
        tiles.push({
          key: `folder:${f.id}`,
          kind: 'folder',
          folder: f
        });
      });
    } else {
      tiles.push({
        key: '__up__',
        kind: 'up'
      });
      visibleItems.forEach(it => {
        tiles.push({
          key: `item:${effFolder}:${it.sourceId}`,
          kind: 'item',
          item: it
        });
      });
    }

    const cols = VIZ_DESK_GRID.cols;
    const reservedCells = effFolder !== '__all__' ? ['0:0'] : [];
    const draggableKeys = tiles.filter(t => t.kind !== 'up').map(t => t.key);
    const alignedMap = resolveVizDesktopDrop(posMap, null, 0, 0, draggableKeys, { cols, reservedCells });
    let maxBottom = 420;

    const tilesHtml = tiles.map((tile) => {
      const snapped = tile.kind === 'up'
        ? { x: VIZ_DESK_GRID.padX, y: VIZ_DESK_GRID.padY }
        : (alignedMap[tile.key] || { x: VIZ_DESK_GRID.padX, y: VIZ_DESK_GRID.padY });
      const x = snapped.x;
      const y = snapped.y;
      maxBottom = Math.max(maxBottom, y + 154);

      if (tile.kind === 'up') {
        return `<div class="studio-desk-tile is-up" style="left:${x}px;top:${y}px;"
                     data-viz-select-folder="__all__"
                     title="Kliknij, aby wrócić na główny Pulpit Wizualizera 3D">
          <div class="studio-desk-tile-icon">↖</div>
          <div class="studio-desk-tile-title">Wróć na Pulpit</div>
          <div class="studio-desk-tile-sub">Wszystkie biblioteki</div>
        </div>`;
      }

      if (tile.kind === 'folder') {
        const f = tile.folder;
        const preview = f.previewNames.length > 0
          ? f.previewNames.map(nm => `<span class="studio-desk-mini-item">${escapeHtml(nm)}</span>`).join('')
          : `<span class="studio-desk-mini-item muted">${escapeHtml(f.desc)}</span>`;
        return `<div class="studio-desk-tile is-folder ${f.id === 'demos' ? 'is-demo' : ''}"
                     style="left:${x}px;top:${y}px;"
                     data-viz-desk-key="${escapeHtml(tile.key)}"
                     data-viz-folder="${escapeHtml(f.id)}"
                     title="${escapeHtml(f.desc)} — kliknij, aby otworzyć podbibliotekę">
          <div class="studio-desk-folder-tab"></div>
          <div class="studio-desk-tile-head">
            <span class="studio-desk-tile-icon">${uiIcon(f.icon)}</span>
            <strong class="studio-desk-tile-title">${escapeHtml(f.label)}</strong>
            <span class="studio-desk-count">${f.count}</span>
          </div>
          <div class="studio-desk-preview-list">${preview}</div>
          <div class="studio-desk-tile-actions">
            <button type="button" class="studio-btn sm" data-viz-select-folder="${escapeHtml(f.id)}">Otwórz folder</button>
          </div>
        </div>`;
      }

      const it = tile.item;
      const isCurrent = Boolean(activeSourceId && activeSourceId === it.sourceId);
      const fIcon = folderIconById.get(it.folderId) || 'music';
      return `<div class="studio-desk-tile ${it.isDemo ? 'is-demo' : 'is-project'} ${isCurrent ? 'active-song' : ''}"
                   style="left:${x}px;top:${y}px;"
                   data-viz-desk-key="${escapeHtml(tile.key)}"
                   data-viz-tile-source="${escapeHtml(it.sourceId)}"
                   title="Przeciągnij, aby ułożyć na pulpicie · Kliknij dwukrotnie lub „Puść 3D”, aby odtworzyć">
        <div class="studio-desk-tile-head">
          <span class="studio-desk-tile-icon">${uiIcon(fIcon)}</span>
          <strong class="studio-desk-tile-title">${escapeHtml(it.title)}</strong>
          <span class="studio-lib-src-badge ${it.isDemo ? 'demo' : ''}">${escapeHtml(it.badge)}</span>
        </div>
        <div class="studio-desk-tile-sub">${escapeHtml(it.meta || it.subtitle || '')}</div>
        <div class="studio-desk-tile-actions">
          <button type="button" class="studio-btn sm primary" data-viz-play-source="${escapeHtml(it.sourceId)}">${uiIcon('play')} Puść 3D</button>
          <button type="button" class="studio-btn sm" data-viz-open-source="${escapeHtml(it.sourceId)}">Otwórz</button>
        </div>
      </div>`;
    }).join('');

    const emptyNotice = (effFolder !== '__all__' && visibleItems.length === 0)
      ? `<div class="studio-lib-empty" style="margin:18px 18px 18px 246px;">
          <strong>Brak elementów w tej podbibliotece</strong>
          <span>Zapisz własne projekty w odpowiednim module albo wróć na główny Pulpit.</span>
        </div>`
      : '';

    return `<div id="vizDesktopCanvas" class="studio-desktop-canvas" style="min-height:${maxBottom}px;">
      ${tilesHtml}
      ${emptyNotice}
    </div>`;
  };

  const gridHtml = `<div class="studio-lib-grid">
    ${visibleItems.length > 0
      ? visibleItems.map(renderGridCard).join('')
      : `<div class="studio-lib-empty">
          <strong>Brak pasujących elementów</strong>
          <span>Zmień frazę wyszukiwania lub wybierz inną podbibliotekę powyżej.</span>
        </div>`}
  </div>`;

  const returnBtnHtml = activeTitle
    ? `<button type="button" class="studio-btn sm primary" data-viz-action="open-player">${uiIcon('play')} Wróć do: ${escapeHtml(activeTitle)}</button>`
    : '';

  const quickFooterDemos = [
    { sourceId: 'demo:rock_riff_em', label: 'Neon Riff (Em)' },
    { sourceId: 'demo:blues_shuffle_a', label: 'Blues Shuffle (A)' },
    { sourceId: 'demo:bach_bourree_em', label: 'Bach — Bourrée (Em)' },
    { sourceId: 'demo:paganini_caprice24', label: 'Paganini — Kaprys 24' },
    { sourceId: 'demo:metal_gallop_em', label: 'Metalowy galop (Em)' },
    { sourceId: 'demo:rock_ballad_am', label: 'Ballada rockowa (Am)' },
    { sourceId: 'lesson_sweep_neoclassical', label: 'Neoklasyczny Sweep' },
    { sourceId: 'lesson_arp_ballad', label: 'Ballada Arpeggio' },
    { sourceId: 'lesson_pulloff', label: 'Pentatonika Pull-Off' }
  ];

  return `<div class="studio-lib-shell">
    <div id="vizLibraryPanel" class="studio-lib-panel fullpage">
      <div class="studio-hub-templates">
        <div class="studio-hub-tpl-lead">
          <span class="section-label" style="margin:0;">OTWÓRZ BIEŻĄCE Z MODUŁÓW (SZYBKI START 3D)</span>
          ${returnBtnHtml}
        </div>
        <div class="studio-hub-tpl-row">
          ${quickCurCards.map(c => `
            <button type="button" class="studio-hub-tpl-card ${c.primary ? 'primary-tpl' : ''}" data-viz-play-source="${escapeHtml(c.sourceId)}">
              <span class="studio-hub-tpl-ico">${uiIcon(c.icon)}</span>
              <span class="studio-hub-tpl-meta"><strong>${escapeHtml(c.title)}</strong><small>${escapeHtml(c.sub)}</small></span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="studio-lib-head">
        <div class="studio-lib-breadcrumbs">
          <button type="button" class="studio-btn sm ${effFolder === '__all__' ? 'active' : ''}" data-viz-select-folder="__all__">
            ${uiIcon('grid')} Pulpit (${safeCatalog.totalCount} elementów)
          </button>
          ${effFolderObj ? `<span class="studio-crumb-sep">›</span><span class="studio-crumb-cur">${uiIcon(effFolderObj.icon)} ${escapeHtml(effFolderObj.label)}</span>` : ''}
        </div>
        <div class="studio-lib-actions">
          <div class="studio-dual-mode-switch" title="Przełącz widok Pulpit / Siatka">
            <button type="button" class="${viewMode === 'desktop' ? 'active' : ''}" data-viz-view-mode="desktop">Pulpit</button>
            <button type="button" class="${viewMode !== 'desktop' ? 'active' : ''}" data-viz-view-mode="grid">Siatka</button>
          </div>
          <input id="vizLibSearchInput" type="search" class="studio-lib-search" placeholder="Szukaj utworu, progresji, sweepu, ćwiczenia..."
                 value="${escapeHtml(query)}">
          <button type="button" class="studio-btn sm" data-viz-action="refresh-lib">${uiIcon('refresh')} Odśwież</button>
          ${showDesktop ? `<button type="button" class="studio-btn sm" data-viz-action="reset-desktop-layout" title="Wyrównaj kafelki na pulpicie do siatki">${uiIcon('grid')} Wyrównaj</button>` : ''}
        </div>
      </div>

      <div class="studio-lib-folders">
        <button type="button" class="studio-lib-folder-pill ${effFolder === '__all__' ? 'active' : ''}" data-viz-select-folder="__all__">
          ${uiIcon('layers')} <span>Wszystkie</span> <small>(${safeCatalog.totalCount})</small>
        </button>
        ${renderFolderPills}
      </div>
      ${renderSubFolderPills}

      ${showDesktop ? renderDesktopCanvas() : gridHtml}

      <div class="studio-lib-demos">
        <span class="section-label" style="margin:0;">SZYBKI START (DEMO I LEKCJE 3D):</span>
        ${quickFooterDemos.map(d => `
          <button type="button" class="studio-btn sm ${activeSourceId === d.sourceId ? 'active' : ''}" data-viz-play-source="${escapeHtml(d.sourceId)}">${escapeHtml(d.label)}</button>
        `).join('')}
      </div>
    </div>
  </div>`;
}
