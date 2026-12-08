# 📸 TabSnapshot

**A lightweight, privacy-first browser extension for capturing and restoring entire browser workspaces with a single click.**

![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue?style=flat-square)
![Cross Browser](https://img.shields.io/badge/Browser-Chrome%20%7C%20Firefox%20%7C%20Edge%20%7C%20Safari-green?style=flat-square)
![Vanilla JS](https://img.shields.io/badge/Built%20With-Vanilla%20JS-yellow?style=flat-square)
![Version](https://img.shields.io/badge/Version-1.0.0-blue?style=flat-square)
![License](https://img.shields.io/badge/License-All%20Rights%20Reserved-red?style=flat-square)

[Overview](#-overview) · [Screenshots](#-screenshots) · [Features](#-features) · [Architecture](#-architecture) · [Data Model](#-data-model) · [Getting Started](#-getting-started) · [Keyboard Shortcuts](#-keyboard-shortcuts) · [Security & Privacy](#-security--privacy) · [License](#-license)

---

## 📌 Overview

Knowledge workers, students, and engineers don't think in tabs — they think in **projects**. Yet browsers treat every tab as an isolated entity, leading to two compounding problems:

- **Cognitive overload** — a cluttered tab bar creates visual noise, disrupts focus, and increases context-switching anxiety.
- **System resource drain** — dozens of active tabs silently consume RAM and measurably degrade machine performance.

TabSnapshot introduces a **"digital moving box"** metaphor. Capture your current open tabs under a named project (e.g. `"AWS Backend Debugging"` or `"Math 434 — Linear Algebra"`), safely close them to reclaim your workspace, and restore the entire environment in one click whenever you need to return.

Everything is stored **locally on your device**. No accounts. No servers. No telemetry.

---

## 🖼️ Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <img src="screenshots/popup-saved-snapshots.png" alt="TabSnapshot popup with three saved snapshots: AWS Backend Debugging, Math 434 Linear Algebra and Marketing Q4 Planning, showing colour tags, site icons, URL previews and notes" width="360">
      <br><sub><b>Saved snapshots</b>: colour tags, site icons, URL previews and notes</sub>
    </td>
    <td align="center" width="50%">
      <img src="screenshots/popup-empty-state.png" alt="TabSnapshot popup before any snapshots are saved, showing the snapshot buttons, an optional label field and a No Snapshots Yet message" width="360">
      <br><sub><b>First run</b>: label a workspace and take your first snapshot</sub>
    </td>
  </tr>
</table>

---

## ✨ Features

### Workspace Capture

| Feature | Description |
|---|---|
| **Snapshot Current Window** | Saves all restorable tabs in the active window under a named label. Internal browser pages (`chrome://`, `about:`, `edge://`) and empty tabs are automatically skipped. |
| **Snapshot All Windows** | Captures every open normal browser window simultaneously, saving each as a separate snapshot — `"My Project — Window 1"`, `"My Project — Window 2"`, etc. One click to preserve your entire browser state. |
| **Optional Label** | Supply a project name before saving. If left blank, the snapshot is auto-named with a timestamp. Rapid saves within the same minute are disambiguated with a counter suffix to prevent silent overwrites. |
| **Auto-Close Toggle** | Choose whether captured tabs are closed automatically after saving. Closing is performed by exact tab ID — not URL matching — so duplicate URLs (e.g. two Google Docs tabs) are each closed correctly. |
| **Live Tab Count** | The primary button displays the current restorable tab count in real time: *Snapshot Current Tabs (14)*. |

### Workspace Library

| Feature | Description |
|---|---|
| **Card-Based Library** | Saved snapshots appear as cards sorted newest-first, each showing the project name, capture date, tab count, and a favicon chip row. |
| **Favicon Chips** | Up to 5 site favicons appear on the card face — no need to expand anything to get a visual sense of what's inside a snapshot. Overflowing tabs show a `+N` count. |
| **Color Labels** | Assign one of six colors (blue, green, yellow, red, purple, gray) to a snapshot via the swatch strip on each card. The card's left border reflects the chosen color. Useful for visually separating work, research, and personal collections at a glance. |
| **Notes Field** | Each card has a collapsible notes textarea where you can jot context about the workspace. Notes are saved on blur — no button required. Notes are also included in search. |
| **"Last Opened" Indicator** | A green pill badge marks the most recently restored snapshot so you can resume work without hunting. |
| **Search & Filter** | The search bar (activated via the magnifying-glass icon) fuzzy-searches across snapshot names, tab titles, URLs, and notes simultaneously. |

### Snapshot Management

| Feature | Description |
|---|---|
| **Inline Rename** | Double-click a snapshot title (or click the pencil icon) to rename it in place. Commit with Enter, cancel with Escape. Duplicate names are rejected with an error. |
| **Duplicate** | Clone any snapshot with one click. The copy is saved under `"<name> (copy)"` in the active library, with a fresh creation timestamp. Works on both active and archived snapshots. |
| **Archive (Soft Delete)** | The archive button moves a snapshot out of the active library into a recoverable archive section, rather than destroying it immediately. |
| **Restore from Archive** | Archived snapshots can be moved back to the active library at any time. |
| **Delete Forever** | Permanently deletes a snapshot from either the active library or the archive. A confirmation modal prevents accidental data loss. |
| **Export to JSON** | Serializes the entire library and archive to a timestamped `.json` file for backup, migration, or cross-device transfer. |
| **Import from JSON** | Merges a previously exported file back into the library. Colliding names are automatically suffixed with `(imported)` to prevent silent overwrites. |

### Restore

| Feature | Description |
|---|---|
| **Partial Restore** | A checkbox list in the restore modal lets you select individual tabs before restoring. A master "Select all" toggle with indeterminate state is provided for convenience. The Restore button is disabled until at least one tab is selected. |
| **New Window Restore** | Restored tabs always open in a fresh browser window, keeping your current workspace clean. |
| **Open Single Tab** | Each URL in the expanded preview list has an external-link button (visible on hover) that opens just that one tab in the current window — no need to restore the whole snapshot. |
| **URL Preview** | A collapsible preview in both the card and the restore modal lists all tab titles and favicons before committing to a restore. |

### Automation

| Feature | Description |
|---|---|
| **Scheduled Auto-Snapshot** | Enable a daily backup that fires automatically at a chosen hour (12 AM–11 PM) using the browser's `alarms` API. The service worker captures the focused window without the popup needing to be open. Each day's backup is stored under `"Daily Backup — <date>"` and overwrites the previous entry for the same calendar day, keeping the library tidy. |
| **Keyboard Shortcut** | `Ctrl+Shift+S` (Windows/Linux) or `Cmd+Shift+S` (Mac) saves a snapshot globally — even when the popup is closed. When the popup is open, the shortcut is suppressed if focus is inside a text input to prevent accidental triggers. |
| **Badge Counter** | The extension icon displays the number of active (non-archived) snapshots as a badge. Updates live as snapshots are saved or deleted. |

---

## 🏗️ Architecture

### Project Structure

```
tabsnapshot/
├── manifest.json          # MV3 config — permissions, keyboard commands, CSP
├── popup.html             # Extension popup shell (360×480px)
├── popup.js               # Core logic: capture, render, restore, manage
├── popup.css              # All popup styles — no external CSS dependencies
├── background.js          # MV3 service worker: badge, keyboard shortcut, alarms
├── browser-polyfill.js    # Runtime namespace bridge (chrome.* ↔ browser.*)
└── images/
    ├── icon-16.png
    ├── icon-48.png
    └── icon-128.png
```

### Cross-Browser Compatibility

TabSnapshot targets Chrome, Firefox, Edge, and Safari from a single unified codebase using a runtime namespace bridge in `browser-polyfill.js`:

```
[ popup.js / background.js ]
           │
           ▼
  [ browserAPI abstraction ]
           │
  ┌────────┴────────┐
  ▼                 ▼
chrome.*          browser.*
(Chrome, Edge,  (Firefox, Safari —
 Brave)          WebExtensions API)
```

All extension logic references `browserAPI` exclusively. The bridge resolves the correct global at runtime, keeping application code clean and engine-agnostic.

No external libraries, no CDN dependencies, no build step required. Everything runs on plain Vanilla JS.

### No External Dependencies

The popup uses hand-written CSS that replicates the visual design without Tailwind. Lucide icons are embedded as inline SVGs. Google Fonts is not loaded — the font stack falls back gracefully to system UI fonts. This keeps the extension fully functional with no network access at all.

### Manifest V3 Compliance

- Background logic runs in an ephemeral **service worker** (`background.js`) — no persistent background pages.
- All scripts are bundled locally. `eval()` and remote script injection are prohibited by the extension-page CSP.
- No `<all_urls>` host permission. The extension cannot read page content or intercept network traffic.

### Data Flow — Capture

```
User clicks "Snapshot Current Tabs"
             │
             ▼
  browserAPI.tabs.query({ currentWindow: true })
             │
             ▼
  buildRestorableTabList()
  ┌──────────────────────────────────────────┐
  │  filter: skip chrome://, about:, edge:// │
  │  map: { title, url, favIconUrl, _tabId } │
  └──────────────────────────────────────────┘
             │
             ▼
  stripEphemeralFields()  →  remove _tabId before storage write
             │
             ▼
  chrome.storage.local.set({ tabSnapshotLibrary: { ... } })
             │
             ▼
  Auto-close by exact tab ID  →  browserAPI.tabs.remove([id, id, ...])
```

### Data Flow — Restore

```
User confirms restore modal
             │
             ▼
  Read checked tab indices from checkbox list
             │
             ▼
  browserAPI.windows.create({ url: selectedTabs[0].url })
             │
             ▼
  browserAPI.tabs.create({ windowId, url }) for each remaining tab
             │
             ▼
  Write lastOpenedAt + STORAGE_KEY_LAST_OPENED to storage
```

---

## 🗄️ Data Model

Each snapshot is stored as an entry in the `tabSnapshotLibrary` object under `chrome.storage.local`. The archive uses the identical shape under `tabSnapshotArchive`.

```js
// chrome.storage.local key: "tabSnapshotLibrary"
{
  "My Project Name": {
    tabs: [
      {
        title:      "GitHub — tabsnapshot",
        url:        "https://github.com/...",
        favIconUrl: "https://github.com/favicon.ico"  // null if unavailable
      },
      // ...
    ],
    createdAt:    "2025-03-14T09:00:00.000Z",  // ISO 8601
    lastOpenedAt: "2025-03-15T11:30:00.000Z",  // null until first restore
    color:        "blue",    // null | "blue" | "green" | "yellow" | "red" | "purple" | "gray"
    notes:        "Sprint 4 research tabs",    // freeform string, max 500 chars
    isAutoSnapshot: false    // true only on alarms-triggered daily backups
  }
}
```

### Storage Keys

| Key | Type | Description |
|---|---|---|
| `tabSnapshotLibrary` | Object | Active snapshot map |
| `tabSnapshotArchive` | Object | Archived (soft-deleted) snapshot map |
| `tabSnapshotAutoCloseEnabled` | Boolean | Whether tabs are closed after capture (default: `true`) |
| `tabSnapshotLastOpened` | String | Name of the most recently restored snapshot |
| `tabSnapshotAutoSnapshotEnabled` | Boolean | Whether daily auto-snapshot is active |
| `tabSnapshotAutoSnapshotHour` | Number | Hour (0–23) for the daily alarm (default: `9`) |

### Export Format

```json
{
  "formatVersion": 1,
  "exportedAt": "2025-03-14T09:00:00.000Z",
  "snapshots": { },
  "archivedSnapshots": { }
}
```

---

## 🚀 Getting Started

### Prerequisites

- A Chromium-based browser (Chrome 88+, Edge, Brave) **or** Firefox / Safari with WebExtensions support.
- A code editor (VS Code recommended).
- No build tools, package managers, or compilers required.

### Installation

```bash
# Clone or download the repository
git clone https://github.com/your-username/tabsnapshot.git
cd tabsnapshot
```

**Chrome / Edge / Brave**

1. Navigate to `chrome://extensions`
2. Enable **Developer mode** (toggle, top-right corner)
3. Click **Load unpacked**
4. Select the `tabsnapshot/` project directory
5. The extension appears in your toolbar immediately

**Firefox**

1. Navigate to `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on**
3. Select `manifest.json` from the project directory

> ⚠️ Firefox temporary add-ons are unloaded on browser restart. Use [web-ext](https://github.com/mozilla/web-ext) for persistent local development in Firefox.

### Reloading After Changes

After editing any source file, go to `chrome://extensions` and click the **↺ reload** button on the TabSnapshot card. The popup reflects your latest changes immediately — no build step needed.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action | Context |
|---|---|---|
| `Ctrl+Shift+S` / `Cmd+Shift+S` | Save current workspace as a snapshot | Global (works even when popup is closed) |
| `Enter` | Submit the label input / confirm rename | Inside label input or rename field |
| `Escape` | Cancel an in-progress rename | During inline rename |

---

## 🔍 Debugging

```bash
# Inspect the popup DOM and console
# Right-click the extension icon → "Inspect popup"

# View service worker logs (Chrome)
# chrome://extensions → TabSnapshot → "service worker" link

# Verify storage state from the extension inspector console
chrome.storage.local.get(null, console.log)

# Check active alarm state
chrome.alarms.getAll(console.log)

# Clear all stored snapshots during development
chrome.storage.local.clear()
```

---

## 🔒 Security & Privacy

TabSnapshot is built on a **Local-First, Zero-Server** architecture. Privacy is a default constraint, not an optional setting.

| Guarantee | Implementation |
|---|---|
| **Data never leaves the device** | All session data is written exclusively to `chrome.storage.local`. Zero external API calls, zero network requests of any kind. |
| **No analytics or tracking** | No telemetry, no third-party SDKs, no remote endpoints. |
| **Principle of least privilege** | Only `tabs`, `storage`, `windows`, and `alarms` permissions are declared. The extension cannot read page content, intercept requests, or access any domain. |
| **Strict CSP enforcement** | `script-src 'self'` blocks `eval()` and remote script injection. All scripts are bundled locally. |
| **No `<all_urls>` permission** | The manifest explicitly omits broad host permissions, preventing domain-level access entirely. |
| **No remote dependencies** | CSS, icons, and fonts are all local. No CDN, no Google Fonts, no external stylesheets are loaded at runtime. |

---

## 🗺️ Roadmap

| Status | Item |
|---|---|
| ✅ Shipped | Snapshot capture (current window + all windows) |
| ✅ Shipped | Partial restore with checkbox selection |
| ✅ Shipped | Color labels |
| ✅ Shipped | Favicon chips on card face |
| ✅ Shipped | Open single tab from URL preview |
| ✅ Shipped | Notes field per snapshot |
| ✅ Shipped | Duplicate snapshot |
| ✅ Shipped | Scheduled daily auto-snapshot (alarms API) |
| ✅ Shipped | Archive / soft-delete with recovery |
| ✅ Shipped | JSON export & import |
| ✅ Shipped | Inline rename |
| ✅ Shipped | Search across name, URL, and notes |
| ✅ Shipped | Delete confirmation modal |
| ✅ Shipped | Storage quota guard |
| 🔲 Planned | Export as browser bookmarks HTML (Netscape format) |
| 🔲 Planned | Sort order control (newest / oldest / alphabetical / tab count) |
| 🔲 Planned | Popup height expansion for larger libraries |

---

## 📄 License

Copyright © 2025. All rights reserved.

See [LICENSE](./LICENSE) for full terms. Unauthorized use, reproduction, or distribution of this software or any portion of it is strictly prohibited.

---

*Built with focus, for focus.*
