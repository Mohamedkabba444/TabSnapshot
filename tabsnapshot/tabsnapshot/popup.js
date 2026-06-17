/**
 * popup.js
 * ---------------------------------------------------------------------------
 * Core application logic for the TabSnapshot popup UI.
 *
 * Features in this version:
 *  - Snapshot capture (current window or ALL windows — #10)
 *  - Color labels per snapshot (#4)
 *  - Snapshot duplication (#5)
 *  - Favicon chips on card face (#7)
 *  - "Open single tab" from URL preview (#8)
 *  - Per-snapshot notes field (#9)
 *  - Partial restore (checkbox list)
 *  - Rename, archive, soft-delete, permanent-delete with confirmation
 *  - Search/filter, export/import JSON
 *  - Scheduled auto-snapshot (alarms API)
 *  - Storage quota guard
 * ---------------------------------------------------------------------------
 */

(function () {
  'use strict';

  // -------------------------------------------------------------------------
  // Constants
  // -------------------------------------------------------------------------

  const STORAGE_KEY_SNAPSHOTS  = 'tabSnapshotLibrary';
  const STORAGE_KEY_ARCHIVE    = 'tabSnapshotArchive';
  const STORAGE_KEY_AUTO_CLOSE = 'tabSnapshotAutoCloseEnabled';
  const STORAGE_KEY_LAST_OPENED = 'tabSnapshotLastOpened';
  const STORAGE_KEY_SORT_ORDER  = 'tabSnapshotSortOrder';

  const NON_RESTORABLE_PREFIXES = ['chrome://', 'edge://', 'about:', 'chrome-extension://'];

  const MAX_SNAPSHOT_COUNT   = 100;
  const STORAGE_WARNING_BYTES = 4.5 * 1024 * 1024;

  /**
   * Color label palette (#4).
   * Each entry: { id, label, hex } — id is stored on the record, hex drives the
   * left-border CSS custom property.
   */
  const COLOR_LABELS = [
    { id: 'blue',   label: 'Blue',   hex: '#3b82f6' },
    { id: 'green',  label: 'Green',  hex: '#22c55e' },
    { id: 'yellow', label: 'Yellow', hex: '#eab308' },
    { id: 'red',    label: 'Red',    hex: '#ef4444' },
    { id: 'purple', label: 'Purple', hex: '#a855f7' },
    { id: 'gray',   label: 'Gray',   hex: '#6b7280' },
  ];

  /** Counter to avoid auto-name collisions within a single popup session. */
  let autoNameCounter = 0;

  // -------------------------------------------------------------------------
  // DOM References
  // -------------------------------------------------------------------------

  const searchToggleBtn   = document.getElementById('search-toggle-btn');
  const searchBarWrapper  = document.getElementById('search-bar-wrapper');
  const searchInput       = document.getElementById('snapshot-search-input');

  const snapshotBtn       = document.getElementById('snapshot-btn');
  const snapshotBtnLabel  = document.getElementById('snapshot-btn-label');
  const snapshotAllBtn    = document.getElementById('snapshot-all-btn');   // #10

  const saveForm          = document.getElementById('snapshot-save-form');
  const projectNameInput  = document.getElementById('project-name-input');
  const autoCloseToggle   = document.getElementById('auto-close-toggle');
  const saveStatusMessage = document.getElementById('save-status-message');

  const workspaceListEl       = document.getElementById('workspace-list');
  const emptyStateTemplate    = document.getElementById('empty-state-template');
  const workspaceCardTemplate = document.getElementById('workspace-card-template');

  const archiveListEl     = document.getElementById('archive-list');
  const archiveListWrapper = document.getElementById('archive-list-wrapper');
  const archiveCountEl    = document.getElementById('archive-count');
  const toggleArchiveBtn  = document.getElementById('toggle-archive-btn');

  const importFileInput   = document.getElementById('import-file-input');

  // Auto-snapshot scheduler
  const toggleAutoSnapshotBtn      = document.getElementById('toggle-auto-snapshot-btn');
  const autoSnapshotPanel          = document.getElementById('auto-snapshot-panel');
  const autoSnapshotEnabledToggle  = document.getElementById('auto-snapshot-enabled-toggle');
  const autoSnapshotTimeRow        = document.getElementById('auto-snapshot-time-row');
  const autoSnapshotHourSelect     = document.getElementById('auto-snapshot-hour-select');
  const autoSnapshotStatus         = document.getElementById('auto-snapshot-status');

  // Restore modal
  const restoreOverlay        = document.getElementById('restore-confirm-overlay');
  const restoreTabCountEl     = document.getElementById('restore-confirm-tab-count');
  const restoreUrlPreviewList = document.getElementById('restore-url-preview-list');
  const restoreSelectAllToggle = document.getElementById('restore-select-all-toggle');
  const restoreCancelBtn      = document.getElementById('restore-confirm-cancel-btn');
  const restoreProceedBtn     = document.getElementById('restore-confirm-proceed-btn');

  // Delete confirm modal
  const deleteConfirmOverlay  = document.getElementById('delete-confirm-overlay');
  const deleteConfirmNameEl   = document.getElementById('delete-confirm-name');
  const deleteConfirmCancelBtn = document.getElementById('delete-confirm-cancel-btn');
  const deleteConfirmProceedBtn = document.getElementById('delete-confirm-proceed-btn');

  let pendingRestoreProjectName = null;
  let pendingDeleteProjectName  = null;
  let pendingDeleteSource       = 'archive';

  // -------------------------------------------------------------------------
  // Storage helpers
  // -------------------------------------------------------------------------

  async function loadSnapshotLibrary() {
    const d = await browserAPI.storage.local.get(STORAGE_KEY_SNAPSHOTS);
    return d[STORAGE_KEY_SNAPSHOTS] || {};
  }

  async function loadArchive() {
    const d = await browserAPI.storage.local.get(STORAGE_KEY_ARCHIVE);
    return d[STORAGE_KEY_ARCHIVE] || {};
  }

  async function saveSnapshotLibrary(library) {
    await browserAPI.storage.local.set({ [STORAGE_KEY_SNAPSHOTS]: library });
  }

  async function saveArchive(archive) {
    await browserAPI.storage.local.set({ [STORAGE_KEY_ARCHIVE]: archive });
  }

  // -------------------------------------------------------------------------
  // Tab capture helpers
  // -------------------------------------------------------------------------

  /**
   * Maps raw browser tab objects to restorable records.
   * Carries _tabId for exact-ID close (bug fix #1 backport) and favIconUrl
   * for display. Both are stripped from the object before writing to storage.
   */
  function buildRestorableTabList(tabs) {
    return tabs.filter((t) => {
      if (!t.url) return false;
      return !NON_RESTORABLE_PREFIXES.some((p) => t.url.startsWith(p));
    }).map((t) => ({
      title:      t.title || t.url,
      url:        t.url,
      favIconUrl: t.favIconUrl || null,
      _tabId:     t.id,
    }));
  }

  /** Returns the storage-safe shape (no _tabId). */
  function stripEphemeralFields(tabs) {
    return tabs.map(({ title, url, favIconUrl }) => ({ title, url, favIconUrl }));
  }

  /** Builds a unique snapshot name that won't collide with existing library keys. */
  function uniqueName(base, library) {
    if (!library[base]) return base;
    autoNameCounter += 1;
    return `${base} (${autoNameCounter})`;
  }

  // -------------------------------------------------------------------------
  // Capture — current window (#default) and all windows (#10)
  // -------------------------------------------------------------------------

  async function refreshSnapshotButtonLabel() {
    try {
      const tabs = await browserAPI.tabs.query({ currentWindow: true });
      const count = buildRestorableTabList(tabs).length;
      snapshotBtnLabel.textContent = `Snapshot Current Tabs (${count})`;
      snapshotBtn.disabled = count === 0;
    } catch {
      snapshotBtnLabel.textContent = 'Snapshot Current Tabs';
    }
  }

  /**
   * Saves one snapshot record to the library map, checking quota first.
   * Returns false if the quota guard blocked the save.
   */
  async function persistSnapshot(library, projectName, tabs, extra = {}) {
    if (!library[projectName] && Object.keys(library).length >= MAX_SNAPSHOT_COUNT) {
      showSaveStatus(`Limit reached (${MAX_SNAPSHOT_COUNT}). Delete or archive snapshots first.`, true);
      return false;
    }
    library[projectName] = {
      tabs:        stripEphemeralFields(tabs),
      createdAt:   new Date().toISOString(),
      lastOpenedAt: null,
      color:       null,   // #4 — color label, set via picker on the card
      notes:       '',     // #9 — freeform notes, set via textarea on the card
      ...extra,
    };
    return true;
  }

  /** Captures the current window's tabs into a named snapshot. */
  async function captureCurrentWorkspace() {
    const allTabs       = await browserAPI.tabs.query({ currentWindow: true });
    const restorable    = buildRestorableTabList(allTabs);

    if (restorable.length === 0) {
      showSaveStatus('No restorable tabs in this window.', true);
      return;
    }

    const library     = await loadSnapshotLibrary();
    const base        = projectNameInput.value.trim() ||
                        `Snapshot — ${new Date().toLocaleString()}`;
    const projectName = uniqueName(base, library);

    const saved = await persistSnapshot(library, projectName, restorable);
    if (!saved) return;

    await saveSnapshotLibrary(library);
    await checkStorageQuota();

    // Close by exact tab ID — fix #1 backport.
    if (autoCloseToggle.checked) {
      const ids = restorable.map((t) => t._tabId).filter(Boolean);
      if (ids.length) await browserAPI.tabs.remove(ids);
    }

    projectNameInput.value = '';
    showSaveStatus(`Saved "${projectName}" (${restorable.length} tab${restorable.length === 1 ? '' : 's'}).`, false);
    await renderSnapshotLibrary();
    await refreshSnapshotButtonLabel();
  }

  /**
   * Feature #10 — Snapshot all windows.
   * Queries every normal browser window and saves each one as a separate
   * snapshot named "Window N — <timestamp>", skipping windows with no
   * restorable tabs. One click captures the entire browser state.
   */
  async function captureAllWindows() {
    const allWindows = await browserAPI.windows.getAll({ populate: true, windowTypes: ['normal'] });

    if (allWindows.length === 0) {
      showSaveStatus('No open windows found.', true);
      return;
    }

    const library    = await loadSnapshotLibrary();
    const timestamp  = new Date().toLocaleString();
    const label      = projectNameInput.value.trim();
    let savedCount   = 0;

    for (let i = 0; i < allWindows.length; i++) {
      const win        = allWindows[i];
      const restorable = buildRestorableTabList(win.tabs || []);
      if (restorable.length === 0) continue;

      // Name: "My Project — Window 1" / "My Project — Window 2", or auto-timestamped.
      const base = label
        ? `${label} — Window ${i + 1}`
        : `All Windows ${timestamp} — Window ${i + 1}`;
      const projectName = uniqueName(base, library);

      const saved = await persistSnapshot(library, projectName, restorable);
      if (saved) savedCount++;
    }

    if (savedCount === 0) {
      showSaveStatus('No restorable tabs found across any window.', true);
      return;
    }

    await saveSnapshotLibrary(library);
    await checkStorageQuota();

    if (autoCloseToggle.checked) {
      // Close all restorable tabs across all captured windows by ID.
      for (const win of allWindows) {
        const ids = buildRestorableTabList(win.tabs || []).map((t) => t._tabId).filter(Boolean);
        if (ids.length) await browserAPI.tabs.remove(ids);
      }
    }

    projectNameInput.value = '';
    showSaveStatus(`Saved ${savedCount} window snapshot${savedCount === 1 ? '' : 's'}.`, false);
    await renderSnapshotLibrary();
    await refreshSnapshotButtonLabel();
  }

  async function checkStorageQuota() {
    if (!browserAPI.storage.local.getBytesInUse) return;
    try {
      const bytes = await browserAPI.storage.local.getBytesInUse(null);
      if (bytes > STORAGE_WARNING_BYTES) {
        showSaveStatus('Warning: storage nearly full. Export and archive old snapshots.', true);
      }
    } catch { /* non-fatal */ }
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  async function renderSnapshotLibrary() {
    const library       = await loadSnapshotLibrary();
    const archive       = await loadArchive();
    const lastOpenedObj = await browserAPI.storage.local.get(STORAGE_KEY_LAST_OPENED);
    const lastOpened    = lastOpenedObj[STORAGE_KEY_LAST_OPENED] || null;
    const searchTerm    = searchInput.value.trim().toLowerCase();

    renderList(workspaceListEl, library, { searchTerm, isArchived: false, lastOpened });
    renderList(archiveListEl,   archive,  { searchTerm, isArchived: true,  lastOpened });

    archiveCountEl.textContent = String(Object.keys(archive).length);
  }

  function snapshotMatchesSearch(name, record, term) {
    if (name.toLowerCase().includes(term)) return true;
    if (record.notes && record.notes.toLowerCase().includes(term)) return true;  // #9: search notes
    return record.tabs.some(
      (t) => t.url.toLowerCase().includes(term) ||
             (t.title && t.title.toLowerCase().includes(term))
    );
  }

  function renderList(containerEl, collection, { searchTerm, isArchived, lastOpened }) {
    containerEl.innerHTML = '';

    const entries = Object.entries(collection)
      .filter(([name, rec]) => !searchTerm || snapshotMatchesSearch(name, rec, searchTerm))
      .sort((a, b) => new Date(b[1].createdAt) - new Date(a[1].createdAt));

    if (entries.length === 0 && !isArchived) {
      containerEl.appendChild(emptyStateTemplate.content.cloneNode(true));
      return;
    }

    for (const [name, rec] of entries) {
      containerEl.appendChild(buildWorkspaceCard(name, rec, { isArchived, lastOpened }));
    }
  }

  // -------------------------------------------------------------------------
  // Card builder
  // -------------------------------------------------------------------------

  /**
   * Resolves the hex color for a snapshot's color label, falling back to the
   * default blue if the stored id doesn't match any palette entry.
   */
  function resolveColor(colorId) {
    const found = COLOR_LABELS.find((c) => c.id === colorId);
    return found ? found.hex : '#3b82f6';
  }

  function formatMetaLine(record) {
    const d    = new Date(record.createdAt);
    const date = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return `Saved: ${date}, ${time} · Tabs: ${record.tabs.length}`;
  }

  function buildWorkspaceCard(projectName, record, { isArchived, lastOpened }) {
    const frag   = workspaceCardTemplate.content.cloneNode(true);
    const cardEl = frag.querySelector('.workspace-card');

    cardEl.dataset.projectName = projectName;
    if (isArchived) cardEl.classList.add('is-archived');

    // Apply color label (#4) as a CSS custom property on the element so the
    // left-border color rule in CSS can reference it via var(--card-color).
    cardEl.style.setProperty('--card-color', resolveColor(record.color));

    // --- Title ---
    const titleEl = cardEl.querySelector('.workspace-card-title');
    titleEl.textContent = projectName;
    titleEl.addEventListener('dblclick', () => beginRenameSnapshot(cardEl, projectName, isArchived));

    // --- Meta line ---
    const metaEl = cardEl.querySelector('.workspace-card-meta');
    metaEl.textContent = formatMetaLine(record);
    if (projectName === lastOpened) {
      const pill = document.createElement('span');
      pill.className = 'last-opened-pill';
      pill.textContent = 'Last opened';
      metaEl.appendChild(document.createElement('br'));
      metaEl.appendChild(pill);
    }

    // --- Feature #7: favicon chips on card face (up to 5) ---
    const chipsRow = cardEl.querySelector('.favicon-chips-row');
    const chipsToShow = record.tabs.slice(0, 5);
    chipsToShow.forEach((tab) => {
      if (!tab.favIconUrl) return;
      const img = document.createElement('img');
      img.src    = tab.favIconUrl;
      img.alt    = tab.title || '';
      img.title  = tab.title || tab.url;
      img.width  = 14;
      img.height = 14;
      img.className = 'favicon-chip';
      img.addEventListener('error', () => { img.style.display = 'none'; });
      chipsRow.appendChild(img);
    });
    if (record.tabs.length > 5) {
      const more = document.createElement('span');
      more.className = 'favicon-chip-overflow';
      more.textContent = `+${record.tabs.length - 5}`;
      chipsRow.appendChild(more);
    }

    // --- Feature #4: color picker swatch strip ---
    const colorPickerRow = cardEl.querySelector('.color-picker-row');
    COLOR_LABELS.forEach((colorDef) => {
      const swatch = document.createElement('button');
      swatch.type  = 'button';
      swatch.className = 'color-swatch';
      swatch.title = colorDef.label;
      swatch.style.background = colorDef.hex;
      if (record.color === colorDef.id) swatch.classList.add('color-swatch-active');
      swatch.addEventListener('click', () => setSnapshotColor(projectName, colorDef.id, isArchived, cardEl));
      colorPickerRow.appendChild(swatch);
    });
    // "No color" clear button
    const clearSwatch = document.createElement('button');
    clearSwatch.type      = 'button';
    clearSwatch.className = 'color-swatch color-swatch-clear';
    clearSwatch.title     = 'Remove color';
    clearSwatch.textContent = '✕';
    clearSwatch.addEventListener('click', () => setSnapshotColor(projectName, null, isArchived, cardEl));
    colorPickerRow.appendChild(clearSwatch);

    // --- Feature #9: notes textarea ---
    const notesTextarea = cardEl.querySelector('.snapshot-notes');
    notesTextarea.value = record.notes || '';
    notesTextarea.addEventListener('blur', () =>
      saveSnapshotNotes(projectName, notesTextarea.value, isArchived)
    );

    // --- URL preview list with open-tab buttons (#8) ---
    const previewListEl = cardEl.querySelector('.url-preview-list');
    record.tabs.forEach((tab) => {
      previewListEl.appendChild(buildPreviewListItem(tab));
    });

    // --- Action buttons ---
    const restoreBtn  = cardEl.querySelector('.restore-action');
    const editBtn     = cardEl.querySelector('.edit-action');
    const duplicateBtn = cardEl.querySelector('.duplicate-action'); // #5
    const archiveBtn  = cardEl.querySelector('.archive-action');
    const deleteBtn   = cardEl.querySelector('.delete-action');

    if (!isArchived) {
      restoreBtn.addEventListener('click',   () => openRestoreConfirmation(projectName, record));
      editBtn.addEventListener('click',      () => beginRenameSnapshot(cardEl, projectName, false));
      duplicateBtn.addEventListener('click', () => duplicateSnapshot(projectName));  // #5
      archiveBtn.title = 'Archive (recoverable)';
      archiveBtn.addEventListener('click',   () => archiveSnapshot(projectName));
      deleteBtn.title  = 'Delete forever';
      deleteBtn.addEventListener('click',    () => deleteSnapshotPermanently(projectName, 'active'));
    } else {
      restoreBtn.title = 'Restore from archive';
      restoreBtn.addEventListener('click',   () => unarchiveSnapshot(projectName));
      editBtn.addEventListener('click',      () => beginRenameSnapshot(cardEl, projectName, true));
      duplicateBtn.addEventListener('click', () => duplicateSnapshot(projectName, true)); // #5
      archiveBtn.remove();
      deleteBtn.title = 'Delete forever';
      deleteBtn.addEventListener('click',    () => deleteSnapshotPermanently(projectName, 'archive'));
    }

    if (isArchived) {
      const li = document.createElement('li');
      li.appendChild(cardEl);
      return li;
    }
    return cardEl;
  }

  // -------------------------------------------------------------------------
  // Feature #8 — Preview list item with "open single tab" button
  // -------------------------------------------------------------------------

  /**
   * Builds one <li> in the collapsible URL preview.
   * Adds an "external link" icon button that opens just that URL in the current
   * window as a new tab — no need to restore the whole snapshot.
   */
  function buildPreviewListItem(tab) {
    const li = document.createElement('li');
    li.className = 'url-preview-item';
    li.title     = tab.url;

    // Favicon
    if (tab.favIconUrl) {
      const img = document.createElement('img');
      img.src   = tab.favIconUrl;
      img.className = 'url-preview-favicon';
      img.width  = 14;
      img.height = 14;
      img.alt    = '';
      img.addEventListener('error', () => { img.style.display = 'none'; });
      li.appendChild(img);
    }

    // Label
    const label = document.createElement('span');
    label.className = 'url-preview-label';
    label.textContent = tab.title || tab.url;
    li.appendChild(label);

    // Open-single-tab button (#8)
    const openBtn = document.createElement('button');
    openBtn.className = 'url-open-btn';
    openBtn.title     = 'Open this tab';
    openBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" width="12" height="12">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
      <polyline points="15 3 21 3 21 9"/>
      <line x1="10" y1="14" x2="21" y2="3"/>
    </svg>`;
    openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      browserAPI.tabs.create({ url: tab.url });
    });
    li.appendChild(openBtn);

    return li;
  }

  // -------------------------------------------------------------------------
  // Feature #4 — Color label
  // -------------------------------------------------------------------------

  /**
   * Persists a new color id on a snapshot record, then updates the card's
   * CSS custom property in place (no full re-render needed).
   */
  async function setSnapshotColor(projectName, colorId, isArchived, cardEl) {
    const collection = isArchived ? await loadArchive() : await loadSnapshotLibrary();
    if (!collection[projectName]) return;

    collection[projectName].color = colorId;
    isArchived ? await saveArchive(collection) : await saveSnapshotLibrary(collection);

    // Update card border color in-place without re-rendering the whole list.
    cardEl.style.setProperty('--card-color', resolveColor(colorId));

    // Update swatch active state
    cardEl.querySelectorAll('.color-swatch').forEach((sw) => sw.classList.remove('color-swatch-active'));
    if (colorId) {
      const activeSwatch = [...cardEl.querySelectorAll('.color-swatch')]
        .find((sw) => sw.title === COLOR_LABELS.find((c) => c.id === colorId)?.label);
      activeSwatch?.classList.add('color-swatch-active');
    }
  }

  // -------------------------------------------------------------------------
  // Feature #5 — Duplicate snapshot
  // -------------------------------------------------------------------------

  /**
   * Creates an exact copy of a snapshot under a new name suffixed with " (copy)".
   * Useful for branching off a "base" template (e.g. morning news tabs) without
   * losing the original.
   */
  async function duplicateSnapshot(projectName, fromArchive = false) {
    const library = await loadSnapshotLibrary();
    const archive = fromArchive ? await loadArchive() : null;
    const source  = fromArchive ? archive : library;

    const original = source?.[projectName];
    if (!original) return;

    const base    = `${projectName} (copy)`;
    const newName = uniqueName(base, library);

    library[newName] = {
      ...JSON.parse(JSON.stringify(original)), // deep clone
      createdAt:   new Date().toISOString(),
      lastOpenedAt: null,
    };

    await saveSnapshotLibrary(library);
    showSaveStatus(`Duplicated as "${newName}".`, false);
    await renderSnapshotLibrary();
  }

  // -------------------------------------------------------------------------
  // Feature #9 — Notes
  // -------------------------------------------------------------------------

  /**
   * Persists updated notes text for a snapshot on textarea blur.
   * Writes only the notes field so the rest of the record is unchanged.
   */
  async function saveSnapshotNotes(projectName, notes, isArchived) {
    const collection = isArchived ? await loadArchive() : await loadSnapshotLibrary();
    if (!collection[projectName]) return;
    if (collection[projectName].notes === notes) return; // No change

    collection[projectName].notes = notes;
    isArchived ? await saveArchive(collection) : await saveSnapshotLibrary(collection);
  }

  // -------------------------------------------------------------------------
  // Rename
  // -------------------------------------------------------------------------

  function beginRenameSnapshot(cardEl, currentName, isArchived) {
    const titleEl = cardEl.querySelector('.workspace-card-title');
    if (!titleEl) return;

    const input = document.createElement('input');
    input.type      = 'text';
    input.className = 'workspace-card-title-input';
    input.value     = currentName;
    input.maxLength = 80;
    titleEl.replaceWith(input);
    input.focus();
    input.select();

    const commit = async () => {
      const newName = input.value.trim();
      if (newName && newName !== currentName) {
        await renameSnapshot(currentName, newName, isArchived);
      } else {
        await renderSnapshotLibrary();
      }
    };

    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter')  input.blur();
      if (e.key === 'Escape') { input.removeEventListener('blur', commit); renderSnapshotLibrary(); }
    });
  }

  async function renameSnapshot(oldName, newName, isArchived) {
    const col = isArchived ? await loadArchive() : await loadSnapshotLibrary();
    if (col[newName]) {
      showSaveStatus(`"${newName}" already exists.`, true);
      await renderSnapshotLibrary();
      return;
    }
    col[newName] = col[oldName];
    delete col[oldName];
    isArchived ? await saveArchive(col) : await saveSnapshotLibrary(col);
    await renderSnapshotLibrary();
  }

  // -------------------------------------------------------------------------
  // Archive / Unarchive / Delete
  // -------------------------------------------------------------------------

  async function archiveSnapshot(projectName) {
    const library = await loadSnapshotLibrary();
    const archive = await loadArchive();
    if (!library[projectName]) return;
    archive[projectName] = library[projectName];
    delete library[projectName];
    await saveSnapshotLibrary(library);
    await saveArchive(archive);
    await renderSnapshotLibrary();
    showSaveStatus(`Moved "${projectName}" to archive.`, false);
  }

  async function unarchiveSnapshot(projectName) {
    const library = await loadSnapshotLibrary();
    const archive = await loadArchive();
    if (!archive[projectName]) return;
    library[projectName] = archive[projectName];
    delete archive[projectName];
    await saveSnapshotLibrary(library);
    await saveArchive(archive);
    await renderSnapshotLibrary();
  }

  async function deleteSnapshotPermanently(projectName, source = 'archive') {
    pendingDeleteProjectName = projectName;
    pendingDeleteSource      = source;
    deleteConfirmNameEl.textContent = `"${projectName}"`;
    deleteConfirmOverlay.hidden = false;
  }

  function closeDeleteConfirmation() {
    deleteConfirmOverlay.hidden  = true;
    pendingDeleteProjectName     = null;
    pendingDeleteSource          = 'archive';
  }

  async function performPermanentDelete() {
    if (!pendingDeleteProjectName) return;
    if (pendingDeleteSource === 'active') {
      const lib = await loadSnapshotLibrary();
      delete lib[pendingDeleteProjectName];
      await saveSnapshotLibrary(lib);
    } else {
      const arc = await loadArchive();
      delete arc[pendingDeleteProjectName];
      await saveArchive(arc);
    }
    closeDeleteConfirmation();
    await renderSnapshotLibrary();
  }

  // -------------------------------------------------------------------------
  // Restore modal (partial restore)
  // -------------------------------------------------------------------------

  function openRestoreConfirmation(projectName, record) {
    pendingRestoreProjectName = projectName;
    restoreUrlPreviewList.innerHTML = '';

    record.tabs.forEach((tab, idx) => {
      const li = document.createElement('li');
      li.className = 'restore-checklist-item';

      const cbId = `restore-tab-cb-${idx}`;
      const cb   = document.createElement('input');
      cb.type      = 'checkbox';
      cb.id        = cbId;
      cb.className = 'restore-tab-checkbox';
      cb.checked   = true;
      cb.dataset.tabIndex = String(idx);
      cb.addEventListener('change', updateRestoreCount);

      const lbl = document.createElement('label');
      lbl.htmlFor   = cbId;
      lbl.className = 'restore-checklist-label';

      if (tab.favIconUrl) {
        const img = document.createElement('img');
        img.src   = tab.favIconUrl;
        img.className = 'url-preview-favicon';
        img.width = 14; img.height = 14; img.alt = '';
        img.addEventListener('error', () => { img.style.display = 'none'; });
        lbl.appendChild(img);
      }

      const txt = document.createElement('span');
      txt.textContent = tab.title || tab.url;
      txt.title       = tab.url;
      lbl.appendChild(txt);

      li.appendChild(cb);
      li.appendChild(lbl);
      restoreUrlPreviewList.appendChild(li);
    });

    restoreSelectAllToggle.checked = true;
    restoreSelectAllToggle.indeterminate = false;
    updateRestoreCount();
    restoreOverlay.hidden = false;
  }

  function updateRestoreCount() {
    const all     = restoreUrlPreviewList.querySelectorAll('.restore-tab-checkbox');
    const checked = [...all].filter((c) => c.checked).length;
    restoreTabCountEl.textContent = String(all.length);
    restoreSelectAllToggle.checked       = checked === all.length;
    restoreSelectAllToggle.indeterminate = checked > 0 && checked < all.length;
    restoreProceedBtn.disabled           = checked === 0;
  }

  function closeRestoreConfirmation() {
    restoreOverlay.hidden         = true;
    pendingRestoreProjectName     = null;
    restoreProceedBtn.disabled    = false;
  }

  async function performRestore() {
    if (!pendingRestoreProjectName) return;
    const library = await loadSnapshotLibrary();
    const record  = library[pendingRestoreProjectName];
    if (!record?.tabs.length) { closeRestoreConfirmation(); return; }

    const checked = restoreUrlPreviewList.querySelectorAll('.restore-tab-checkbox:checked');
    const selected = checked.length > 0
      ? [...checked].map((cb) => record.tabs[Number(cb.dataset.tabIndex)])
      : record.tabs;

    const [first, ...rest] = selected;
    const newWin = await browserAPI.windows.create({ url: first.url });
    for (const tab of rest) {
      await browserAPI.tabs.create({ windowId: newWin.id, url: tab.url });
    }

    record.lastOpenedAt = new Date().toISOString();
    library[pendingRestoreProjectName] = record;
    await saveSnapshotLibrary(library);
    await browserAPI.storage.local.set({ [STORAGE_KEY_LAST_OPENED]: pendingRestoreProjectName });

    closeRestoreConfirmation();
    await renderSnapshotLibrary();
  }

  // -------------------------------------------------------------------------
  // Export / Import
  // -------------------------------------------------------------------------

  async function exportSnapshotsToJson() {
    const payload = {
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      snapshots: await loadSnapshotLibrary(),
      archivedSnapshots: await loadArchive(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = `tabsnapshot-export-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function importSnapshotsFromJson(file) {
    try {
      const payload = JSON.parse(await file.text());
      const library = await loadSnapshotLibrary();
      const archive = await loadArchive();
      mergeImportedCollection(library, payload.snapshots || {});
      mergeImportedCollection(archive,  payload.archivedSnapshots || {});
      await saveSnapshotLibrary(library);
      await saveArchive(archive);
      await renderSnapshotLibrary();
      showSaveStatus('Import complete.', false);
    } catch (err) {
      console.error('TabSnapshot import error:', err);
      showSaveStatus('Import failed — not valid TabSnapshot JSON.', true);
    }
  }

  function mergeImportedCollection(target, incoming) {
    for (const [name, rec] of Object.entries(incoming)) {
      let finalName = name; let s = 1;
      while (target[finalName]) {
        finalName = `${name} (imported${s > 1 ? ' ' + s : ''})`;
        s++;
      }
      target[finalName] = rec;
    }
  }

  // -------------------------------------------------------------------------
  // Status messages
  // -------------------------------------------------------------------------

  function showSaveStatus(message, isError) {
    saveStatusMessage.textContent = message;
    saveStatusMessage.classList.toggle('status-error',   isError);
    saveStatusMessage.classList.toggle('status-success', !isError);
    clearTimeout(showSaveStatus._t);
    showSaveStatus._t = setTimeout(() => {
      saveStatusMessage.textContent = '';
      saveStatusMessage.classList.remove('status-error', 'status-success');
    }, 4000);
  }

  // -------------------------------------------------------------------------
  // Auto-snapshot scheduler
  // -------------------------------------------------------------------------

  async function initAutoSnapshotScheduler() {
    for (let h = 0; h < 24; h++) {
      const opt = document.createElement('option');
      opt.value = String(h);
      opt.textContent = new Date(2000, 0, 1, h, 0)
        .toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      autoSnapshotHourSelect.appendChild(opt);
    }

    const d = await browserAPI.storage.local.get([
      'tabSnapshotAutoSnapshotEnabled',
      'tabSnapshotAutoSnapshotHour',
    ]);
    const enabled  = d.tabSnapshotAutoSnapshotEnabled === true;
    const hour     = typeof d.tabSnapshotAutoSnapshotHour === 'number' ? d.tabSnapshotAutoSnapshotHour : 9;

    autoSnapshotEnabledToggle.checked = enabled;
    autoSnapshotHourSelect.value      = String(hour);
    autoSnapshotTimeRow.classList.toggle('hidden', !enabled);
    updateAutoSnapshotStatusText(enabled, hour);

    autoSnapshotEnabledToggle.addEventListener('change', async () => {
      const on = autoSnapshotEnabledToggle.checked;
      const h  = Number(autoSnapshotHourSelect.value);
      autoSnapshotTimeRow.classList.toggle('hidden', !on);
      await browserAPI.storage.local.set({ tabSnapshotAutoSnapshotEnabled: on });
      on ? await scheduleAutoSnapshot(h) : chrome.alarms.clear('dailyAutoSnapshot');
      updateAutoSnapshotStatusText(on, h);
    });

    autoSnapshotHourSelect.addEventListener('change', async () => {
      const h = Number(autoSnapshotHourSelect.value);
      await scheduleAutoSnapshot(h);
      updateAutoSnapshotStatusText(true, h);
    });

    toggleAutoSnapshotBtn.addEventListener('click', () => {
      const exp = toggleAutoSnapshotBtn.getAttribute('aria-expanded') === 'true';
      toggleAutoSnapshotBtn.setAttribute('aria-expanded', String(!exp));
      autoSnapshotPanel.classList.toggle('expanded', !exp);
    });
  }

  async function scheduleAutoSnapshot(hour) {
    const now  = new Date();
    const next = new Date(now);
    next.setHours(hour, 0, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    await browserAPI.storage.local.set({ tabSnapshotAutoSnapshotHour: hour });
    chrome.alarms.clear('dailyAutoSnapshot', () => {
      chrome.alarms.create('dailyAutoSnapshot', { when: next.getTime(), periodInMinutes: 1440 });
    });
  }

  function updateAutoSnapshotStatusText(enabled, hour) {
    if (!enabled) { autoSnapshotStatus.textContent = 'Auto-snapshot is off.'; return; }
    const t = new Date(2000, 0, 1, hour, 0).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    autoSnapshotStatus.textContent = `Daily backup saves at ${t} every day.`;
  }

  // -------------------------------------------------------------------------
  // Init
  // -------------------------------------------------------------------------

  async function initAutoCloseToggle() {
    const d = await browserAPI.storage.local.get(STORAGE_KEY_AUTO_CLOSE);
    autoCloseToggle.checked = d[STORAGE_KEY_AUTO_CLOSE] !== false;
    autoCloseToggle.addEventListener('change', () =>
      browserAPI.storage.local.set({ [STORAGE_KEY_AUTO_CLOSE]: autoCloseToggle.checked })
    );
  }

  function bindEventListeners() {
    snapshotBtn.addEventListener('click', captureCurrentWorkspace);
    snapshotAllBtn.addEventListener('click', captureAllWindows);  // #10

    saveForm.addEventListener('submit', (e) => { e.preventDefault(); captureCurrentWorkspace(); });

    searchToggleBtn.addEventListener('click', () => {
      const exp = searchBarWrapper.classList.toggle('expanded');
      searchToggleBtn.classList.toggle('active', exp);
      searchToggleBtn.setAttribute('aria-expanded', String(exp));
      if (exp) searchInput.focus();
      else { searchInput.value = ''; renderSnapshotLibrary(); }
    });

    searchInput.addEventListener('input', () => renderSnapshotLibrary());

    toggleArchiveBtn.addEventListener('click', () => {
      const exp = toggleArchiveBtn.getAttribute('aria-expanded') === 'true';
      toggleArchiveBtn.setAttribute('aria-expanded', String(!exp));
      archiveListWrapper.classList.toggle('expanded', !exp);
    });

    importFileInput.addEventListener('change', () => {
      const f = importFileInput.files[0];
      if (f) importSnapshotsFromJson(f);
      importFileInput.value = '';
    });

    restoreCancelBtn.addEventListener('click', closeRestoreConfirmation);
    restoreProceedBtn.addEventListener('click', performRestore);

    restoreSelectAllToggle.addEventListener('change', () => {
      restoreUrlPreviewList.querySelectorAll('.restore-tab-checkbox')
        .forEach((cb) => { cb.checked = restoreSelectAllToggle.checked; });
      updateRestoreCount();
    });

    restoreOverlay.addEventListener('click', (e) => {
      if (e.target === restoreOverlay) closeRestoreConfirmation();
    });

    deleteConfirmCancelBtn.addEventListener('click', closeDeleteConfirmation);
    deleteConfirmProceedBtn.addEventListener('click', performPermanentDelete);
    deleteConfirmOverlay.addEventListener('click', (e) => {
      if (e.target === deleteConfirmOverlay) closeDeleteConfirmation();
    });

    document.addEventListener('keydown', (e) => {
      const isSave = (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toUpperCase() === 'S';
      if (!isSave) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      captureCurrentWorkspace();
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await initAutoCloseToggle();
    await initAutoSnapshotScheduler();
    bindEventListeners();
    await refreshSnapshotButtonLabel();
    await renderSnapshotLibrary();
  });
})();
