/**
 * background.js
 * ---------------------------------------------------------------------------
 * MV3 background service worker.
 *
 * Responsibilities:
 *  1. Keep the toolbar icon badge in sync with the number of ACTIVE (non-archived)
 *     snapshots only. (#2 fix: previously included archived entries, inflating count.)
 *  2. Handle the global keyboard shortcut (Ctrl+Shift+S / Cmd+Shift+S) for saving
 *     a snapshot even when the popup is closed.
 *  3. Fire the daily auto-snapshot alarm.
 * ---------------------------------------------------------------------------
 */

importScripts('browser-polyfill.js');

const STORAGE_KEY_SNAPSHOTS = 'tabSnapshotLibrary';
const STORAGE_KEY_ARCHIVE   = 'tabSnapshotArchive';

/** URL prefixes that can't be restored and must be filtered out at capture time. */
const NON_RESTORABLE_PREFIXES = ['chrome://', 'edge://', 'about:', 'chrome-extension://'];

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------

/**
 * Bug fix #2: Badge count now reflects ACTIVE snapshots only.
 * Previously it summed active + archived, so a user with 5 active and 40 archived
 * snapshots saw "45" — misleading because archived items aren't usable workspaces.
 */
async function refreshBadgeCount() {
  const data = await browserAPI.storage.local.get(STORAGE_KEY_SNAPSHOTS);
  const activeSnapshots = data[STORAGE_KEY_SNAPSHOTS] || {};
  const count = Object.keys(activeSnapshots).length;
  const badgeText = count > 0 ? String(count) : '';

  if (browserAPI.action?.setBadgeText) {
    browserAPI.action.setBadgeText({ text: badgeText });
    browserAPI.action.setBadgeBackgroundColor({ color: '#2563eb' });
  }
}

// ---------------------------------------------------------------------------
// Tab list builder (shared between shortcut-save and alarm-save)
// ---------------------------------------------------------------------------

/**
 * Filters and maps raw tab objects to { title, url, favIconUrl } — the same
 * shape the popup writes to storage. _tabId is carried internally for the
 * shortcut-save auto-close path but must be stripped before persisting.
 *
 * Bug fix #1 (backport from popup.js): the previous version used URL-matching
 * to build the close list. If two tabs shared the same URL only one ID was
 * found, leaving the duplicate open. We now carry _tabId through the pipeline
 * and close by exact ID.
 *
 * @param {chrome.tabs.Tab[]} tabs
 * @returns {Array<{title:string, url:string, favIconUrl:string|null, _tabId:number}>}
 */
function buildRestorableTabList(tabs) {
  return tabs
    .filter((tab) => {
      if (!tab.url) return false;
      return !NON_RESTORABLE_PREFIXES.some((p) => tab.url.startsWith(p));
    })
    .map((tab) => ({
      title:      tab.title || tab.url,
      url:        tab.url,
      favIconUrl: tab.favIconUrl || null,
      _tabId:     tab.id,
    }));
}

// ---------------------------------------------------------------------------
// Keyboard-shortcut snapshot save
// ---------------------------------------------------------------------------

/**
 * Saves a snapshot of the current window's tabs when the global keyboard
 * shortcut fires. Auto-names with a timestamp (same logic as popup.js).
 * Respects the auto-close preference stored in local storage.
 */
async function saveSnapshotViaShortcut() {
  const tabs = await browserAPI.tabs.query({ currentWindow: true });
  const restorableTabs = buildRestorableTabList(tabs);
  if (restorableTabs.length === 0) return;

  const timestamp  = new Date();
  const base       = `Snapshot — ${timestamp.toLocaleString()}`;

  const stored = await browserAPI.storage.local.get(STORAGE_KEY_SNAPSHOTS);
  const library = stored[STORAGE_KEY_SNAPSHOTS] || {};

  // Avoid silent overwrite if two shortcuts fire within the same minute.
  let projectName = base;
  let suffix = 1;
  while (library[projectName]) {
    projectName = `${base} (${++suffix})`;
  }

  // Strip _tabId before persisting — only needed for the close list below.
  const tabsForStorage = restorableTabs.map(({ title, url, favIconUrl }) =>
    ({ title, url, favIconUrl })
  );

  library[projectName] = {
    tabs:        tabsForStorage,
    createdAt:   timestamp.toISOString(),
    lastOpenedAt: null,
    color:       null,
    notes:       '',
  };

  await browserAPI.storage.local.set({ [STORAGE_KEY_SNAPSHOTS]: library });

  // Auto-close by exact tab ID (fix #1 backport — no more URL-matching).
  const autoCloseData = await browserAPI.storage.local.get('tabSnapshotAutoCloseEnabled');
  if (autoCloseData.tabSnapshotAutoCloseEnabled !== false) {
    const idsToClose = restorableTabs.map((t) => t._tabId).filter(Boolean);
    if (idsToClose.length > 0) {
      await browserAPI.tabs.remove(idsToClose);
    }
  }
}

// ---------------------------------------------------------------------------
// Event listeners
// ---------------------------------------------------------------------------

browserAPI.runtime.onInstalled.addListener(() => {
  console.log('TabSnapshot Background Service Engine Active.');
  refreshBadgeCount();
});

browserAPI.runtime.onStartup?.addListener(refreshBadgeCount);

// Keep badge live as the popup saves/deletes.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEY_SNAPSHOTS]) {
    refreshBadgeCount();
  }
});

// Global keyboard shortcut.
browserAPI.commands?.onCommand?.addListener((command) => {
  if (command === 'save-snapshot') saveSnapshotViaShortcut();
});

refreshBadgeCount();

// ---------------------------------------------------------------------------
// Scheduled auto-snapshot (alarms API)
// ---------------------------------------------------------------------------

/**
 * Fires once per day at the user-configured hour. Captures the focused normal
 * window and writes a "Daily Backup — <date>" snapshot that overwrites any
 * earlier entry for the same calendar day, keeping the library tidy.
 */
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'dailyAutoSnapshot') return;

  const prefs = await browserAPI.storage.local.get('tabSnapshotAutoSnapshotEnabled');
  if (!prefs.tabSnapshotAutoSnapshotEnabled) return;

  const windows = await new Promise((resolve) =>
    chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }, resolve)
  );

  const targetWindow = windows.find((w) => w.focused) || windows[0];
  if (!targetWindow) return;

  const restorableTabs = buildRestorableTabList(targetWindow.tabs || []);
  if (restorableTabs.length === 0) return;

  const today = new Date().toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric',
  });
  const snapshotName = `Daily Backup — ${today}`;

  const stored = await browserAPI.storage.local.get(STORAGE_KEY_SNAPSHOTS);
  const library = stored[STORAGE_KEY_SNAPSHOTS] || {};

  library[snapshotName] = {
    tabs:        restorableTabs.map(({ title, url, favIconUrl }) => ({ title, url, favIconUrl })),
    createdAt:   new Date().toISOString(),
    lastOpenedAt: null,
    isAutoSnapshot: true,
    color:       null,
    notes:       '',
  };

  await browserAPI.storage.local.set({ [STORAGE_KEY_SNAPSHOTS]: library });
  await refreshBadgeCount();
  console.log(`TabSnapshot: auto-snapshot "${snapshotName}" saved (${restorableTabs.length} tabs).`);
});
