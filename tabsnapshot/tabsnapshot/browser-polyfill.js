/**
 * browser-polyfill.js
 * ---------------------------------------------------------------------------
 * Minimal runtime namespace bridge so the rest of the codebase can reference
 * a single global `browserAPI` object regardless of which browser engine is
 * running the extension.
 *
 *  - Chromium-based browsers (Chrome, Edge, Brave) expose a callback-based
 *    `chrome.*` API.
 *  - Firefox and Safari expose a Promise-based `browser.*` API natively
 *    (the standard WebExtensions API).
 *
 * To keep `popup.js` and `background.js` clean and standards-compliant, we
 * always code against Promise-based calls. If the global `browser` object
 * already exists (Firefox/Safari), we use it directly. Otherwise (Chrome/
 * Edge), we wrap the relevant `chrome.*` methods in Promises.
 * ---------------------------------------------------------------------------
 */

(function initBrowserApiBridge(globalScope) {
  // Firefox & Safari already provide a Promise-based `browser` global.
  if (typeof globalScope.browser !== 'undefined') {
    globalScope.browserAPI = globalScope.browser;
    return;
  }

  // Chrome / Edge / Brave: build a thin Promise-based wrapper around `chrome.*`.
  const chromeRef = globalScope.chrome;

  /**
   * Wraps a callback-style chrome API method in a Promise.
   * @param {Function} fn - The chrome API method (e.g. chrome.tabs.query)
   * @param {Object} thisArg - The object the method belongs to (e.g. chrome.tabs)
   * @returns {Function} A function returning a Promise
   */
  function promisify(fn, thisArg) {
    return function (...args) {
      return new Promise((resolve, reject) => {
        fn.call(thisArg, ...args, (result) => {
          if (chromeRef.runtime.lastError) {
            reject(new Error(chromeRef.runtime.lastError.message));
          } else {
            resolve(result);
          }
        });
      });
    };
  }

  globalScope.browserAPI = {
    tabs: {
      query: promisify(chromeRef.tabs.query, chromeRef.tabs),
      create: promisify(chromeRef.tabs.create, chromeRef.tabs),
      remove: promisify(chromeRef.tabs.remove, chromeRef.tabs),
    },
    windows: {
      create:  promisify(chromeRef.windows.create,  chromeRef.windows),
      // Feature #10: needed to enumerate all open windows for "Snapshot All Windows"
      getAll:  promisify(chromeRef.windows.getAll,  chromeRef.windows),
    },
    storage: {
      local: {
        get: promisify(chromeRef.storage.local.get, chromeRef.storage.local),
        set: promisify(chromeRef.storage.local.set, chromeRef.storage.local),
        remove: promisify(chromeRef.storage.local.remove, chromeRef.storage.local),
        getBytesInUse: chromeRef.storage.local.getBytesInUse
          ? promisify(chromeRef.storage.local.getBytesInUse, chromeRef.storage.local)
          : undefined,
      },
      sync: {
        get: promisify(chromeRef.storage.sync.get, chromeRef.storage.sync),
        set: promisify(chromeRef.storage.sync.set, chromeRef.storage.sync),
        remove: promisify(chromeRef.storage.sync.remove, chromeRef.storage.sync),
      },
    },
    action: chromeRef.action,
    commands: chromeRef.commands,
    runtime: chromeRef.runtime,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
