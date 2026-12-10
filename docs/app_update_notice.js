/* app_update_notice.js — "a newer version is ready" line on the profile.
 *
 * Reads the release version the server publishes (docs/app_release.json,
 * network-first, never migrated across a cache version) and compares it with the
 * version this copy of the app was built from (docs/sw.js CACHE).
 *
 * Equal versions  -> nothing is created at all. Not hidden: not built.
 * Different       -> a dot on the پروفایل tab, and one row inside the profile
 *                    card. Never on the home screen: an update is news about
 *                    the app, and the home screen is where a student decides
 *                    what to do next.
 *
 * Acknowledged    -> pressing the button, or dismissing the row, records the
 *                    published version on this device. The notice then stays
 *                    gone even if the update could not be applied - a banner
 *                    that cannot remove itself is worse than no banner.
 *
 * The button clears this origin's caches and this origin's service worker
 * registration, then reloads once. It deliberately does not touch localStorage,
 * so the session and the saved journey survive. Uninstalling the app is not a
 * button and never will be.
 */
(function (global) {
  'use strict';

  var RELEASE_URL = 'app_release.json';
  var NOTICE_ID = 'dh-update-notice';
  var STAMP_KEY = 'dh_release_version_v1';

  var ACK_KEY = 'dh_update_seen_cache_v1';
  var BADGE_ID = 'dh-update-tab-dot';
  var PROFILE_ROW_ID = 'dh-update-profile-row';

  var TITLE = 'نسخهٔ تازه‌ای از سامانه آماده است. برای دیدن اصلاحات، یک بار به‌روزرسانی کنید.';
  var BUTTON = 'به‌روزرسانی';
  var FINE_PRINT = 'اگر بعد از به‌روزرسانی هنوز تفاوتی ندیدید، اپ را یک بار حذف و دوباره نصب کنید.';

  /* A WebView (the APK shell) serves the site from its own bundle. Clearing the
   * page cache cannot replace that bundle, so an in-app button that claims to
   * update is a lie. There the notice says what is true and offers nothing. */
  var CONTAINER_TITLE = 'نسخهٔ تازه‌ای از سامانه منتشر شده است. این نسخهٔ درون برنامه با به‌روزرسانی صفحه عوض نمی‌شود؛ برای دیدن تغییرات، نسخهٔ تازهٔ برنامه را نصب کنید.';
  var CONTAINER_FINE = 'باز کردن سایت در مرورگر، تازه‌ترین نسخه را نشان می‌دهد.';

  function inContainer() {
    try {
      if (/\bwv\b/.test(String(navigator.userAgent || ''))) return true;       // Android WebView
      if (global.navigator && global.navigator.standalone === true && !global.matchMedia) return true;
      if (global.__DH_APP_CONTAINER__ === true) return true;                   // explicit APK flag
    } catch (_) {}
    return false;
  }

  var builtCache = null;
  var pendingRelease = null;

  function builtVersion() {
    if (builtCache !== null) return builtCache;
    builtCache = '';
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', 'sw.js', false); // synchronous on purpose: once, tiny file
      xhr.send(null);
      if (xhr.status === 200 || xhr.status === 0) {
        var m = String(xhr.responseText || '').match(/CACHE\s*=\s*['"]([^'"]+)['"]/);
        if (m) builtCache = m[1];
      }
    } catch (_) {}
    return builtCache;
  }

  function pending() {
    if (pendingRelease !== null) return pendingRelease;
    pendingRelease = { current: '', built: builtVersion() };
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', RELEASE_URL + '?_=' + Date.now(), false);
      xhr.setRequestHeader('Cache-Control', 'no-cache');
      xhr.send(null);
      if (xhr.status === 200) {
        var doc = JSON.parse(xhr.responseText);
        pendingRelease.current = String(doc && doc.cache || '');
        pendingRelease.version = String(doc && doc.version || '');
      }
    } catch (_) {}
    return pendingRelease;
  }

  function acknowledged() {
    try { return global.localStorage.getItem(ACK_KEY) === String(pending().current || ''); }
    catch (_) { return false; }
  }

  function acknowledge() {
    try { global.localStorage.setItem(ACK_KEY, String(pending().current || '')); } catch (_) {}
    removeNotice();
    removeTabDot();
    removeProfileRow();
  }

  function isDifferent() {
    var p = pending();
    // Without a published value there is nothing to compare, so nothing to say.
    if (!p.current || !p.built) return false;
    if (p.current === p.built) return false;
    // Already dealt with on this device: stop asking.
    return !acknowledged();
  }

  function removeNotice() {
    var node = document.getElementById(NOTICE_ID);
    if (node && node.parentNode) node.parentNode.removeChild(node);
  }

  /* The dot is attached to the profile tab's own slot, so the tab's own
   * click handler keeps working. Falling back to the button keeps the dot
   * visible if a future tab bar drops the slot. */
  function profileTab() {
    var slot = document.getElementById('dh-update-slot');
    if (slot) return slot;
    var nav = document.getElementById('dh-tabbar');
    if (!nav || typeof nav.querySelector !== 'function') return null;
    return nav.querySelector('button[data-tab="profile"]');
  }

  /* A dot on the tab, the same language the signup badge speaks: the tab is
   * where a reader looks for news about the app, not the home screen. */
  function removeTabDot() {
    var dot = document.getElementById(BADGE_ID);
    if (dot && dot.parentNode) dot.parentNode.removeChild(dot);
  }

  function paintTabDot() {
    if (!isDifferent()) { removeTabDot(); return; }
    var tab = profileTab();
    if (!tab) return;
    var dot = document.getElementById(BADGE_ID);
    if (dot && dot.parentNode === tab) return;
    removeTabDot();
    dot = document.createElement('span');
    dot.id = BADGE_ID;
    dot.className = 'dh-tab-dot';
    dot.setAttribute('aria-label', 'نسخهٔ تازه آماده است');
    tab.appendChild(dot);
  }

  function removeProfileRow() {
    var row = document.getElementById(PROFILE_ROW_ID);
    if (row && row.parentNode) row.parentNode.removeChild(row);
  }

  /* The row lives inside the profile card, beside the signup line, so an update
   * reads as news about the account - not as a step of the journey. */
  function paintProfileRow() {
    var app = document.getElementById('app');
    var wrap = app && app.querySelector ? app.querySelector('.dh-home-wrap') : null;
    if (!wrap) return;
    if (!isDifferent()) { removeProfileRow(); return; }
    if (document.getElementById(PROFILE_ROW_ID)) return;
    var host = card(wrap);
    if (!host) return;
    var row = document.createElement('div');
    row.id = PROFILE_ROW_ID;
    row.className = 'dh-update-row';
    row.setAttribute('role', 'status');

    var text = document.createElement('p');
    text.className = 'dh-update-row-text';
    text.textContent = inContainer() ? CONTAINER_TITLE : 'نسخهٔ تازه‌ای از سامانه آماده است.';
    row.appendChild(text);

    if (!inContainer()) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'dh-update-row-btn';
      button.textContent = BUTTON;
      button.onclick = function (event) {
        if (event) { try { event.preventDefault(); } catch (_) {} }
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = 'در حال به‌روزرسانی…';
        acknowledge();   // gone from the screen even if navigation is blocked
        update(button);
      };
      row.appendChild(button);
    } else {
      var hint = document.createElement('p');
      hint.className = 'dh-update-row-fine';
      hint.textContent = CONTAINER_FINE;
      row.appendChild(hint);
    }

    host.parentNode.insertBefore(row, host.nextSibling);
  }

  // The visual profile card, whatever renders it: shell.js writes a .card,
  // profile_ux_v1.js reflows to a .dh-profile-header. Skip our own notice, which
  // sits immediately before the card, so a second render does not mistake it
  // for the card and insert around itself.
  function card(wrap) {
    if (!wrap) return null;
    var kids = wrap.children || [];
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (el.id === NOTICE_ID) continue;
      var cls = String(el.className || '');
      if (cls.indexOf('dh-profile-header') >= 0 || cls.split(/\s+/).indexOf('card') >= 0) {
        return el;
      }
    }
    return kids.length ? (kids[kids.length - 1].id === NOTICE_ID ? null : kids[kids.length - 1]) : null;
  }

  function makeNotice() {
    var box = document.createElement('div');
    box.id = NOTICE_ID;
    box.className = 'dh-update-notice' + (inContainer() ? ' dh-update-notice-static' : '');
    box.setAttribute('role', 'status');

    var text = document.createElement('p');
    text.className = 'dh-update-notice-text';
    text.textContent = inContainer() ? CONTAINER_TITLE : TITLE;
    box.appendChild(text);

    if (inContainer()) {
      var note = document.createElement('p');
      note.className = 'dh-update-notice-fine';
      note.textContent = CONTAINER_FINE;
      box.appendChild(note);
      return box;
    }

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'dh-update-notice-btn';
    button.textContent = BUTTON;
    button.onclick = function (event) {
      if (event) {
        try { event.preventDefault(); event.stopPropagation(); } catch (_) {}
      }
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = 'در حال به‌روزرسانی…';
      update(button);
      return false;
    };
    box.appendChild(button);

    var fine = document.createElement('p');
    fine.className = 'dh-update-notice-fine';
    fine.textContent = FINE_PRINT;
    box.appendChild(fine);

    return box;
  }

  /* The only reliable way past a cached document: a URL the worker has never
   * seen. Clearing the caches is not enough on its own, because the document
   * itself may already be in the HTTP cache - that is what left readers on the
   * old build with a button that looked like it had worked. */
  function freshUrl() {
    var url;
    try {
      url = new global.URL(global.location.href);
    } catch (_) {
      try {
        url = new global.URL(String(global.location.href || 'https://asbe-siah.ir/'), 'https://asbe-siah.ir/');
      } catch (_2) { return null; }
    }
    var now = String(Date.now());
    var sep = String(url.search || '').indexOf('?') >= 0 ? '&' : '?';
    return String(url.href || 'https://asbe-siah.ir/') + sep + 'dhv=' + now;
  }

  function clearAppStorageAndReload(button) {
    var jobs = [];

    try {
      if (global.caches && typeof global.caches.keys === 'function') {
        jobs.push(global.caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (k) { return global.caches.delete(k); }));
        }));
      }
    } catch (_) {}

    try {
      if (global.navigator && global.navigator.serviceWorker &&
          typeof global.navigator.serviceWorker.getRegistrations === 'function') {
        jobs.push(global.navigator.serviceWorker.getRegistrations().then(function (regs) {
          return Promise.all(regs.map(function (r) { return r.unregister(); }));
        }));
      }
    } catch (_) {}

    // localStorage is intentionally untouched: the account session and the
    // saved journey live there and must survive a version refresh.
    var done = function () {
      try {
        if (button) button.textContent = 'به‌روزرسانی شد';
      } catch (_) {}
      try {
        global.location.assign(freshUrl());
      } catch (_) {
        try { global.location.reload(); } catch (_2) {}
      }
    };

    // Never leave the reader stuck on a spinner if a promise never settles.
    var guard = function () { return new Promise(function (resolve) { setTimeout(resolve, 4000); }); };
    try {
      Promise.race([Promise.all(jobs), guard()]).then(done, done);
    } catch (_) { done(); }
  }

  function update(button) {
    try {
      acknowledge();
      clearAppStorageAndReload(button);
    } catch (_) {
      try { global.location.reload(); } catch (_) {}
    }
  }

  function render() {
    var app = document.getElementById('app');
    var wrap = app && app.querySelector ? app.querySelector('.dh-home-wrap') : null;
    if (!wrap) return;

    if (!isDifferent()) {
      // Nothing new, or already acknowledged: nothing may remain on screen.
      removeNotice();
      removeTabDot();
      removeProfileRow();
      return;
    }

    // The home screen never carries this message. It belongs to پروفایل.
    paintTabDot();
    if (document.documentElement && document.documentElement.classList &&
        document.documentElement.classList.contains('dh-on-profile')) {
      paintProfileRow();
    } else {
      removeProfileRow();
    }
    try { sessionStorage.setItem(STAMP_KEY, pending().version || ''); } catch (_) {}
  }

  function boot() {
    render();
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    try {
      new MutationObserver(function () {
        try { render(); } catch (_) {}
      }).observe(document.body, { childList: true, subtree: false });
    } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  // Exposed for the contract test and for other screens that re-enter profile.
  global.DHUpdateNotice = {
    isDifferent: isDifferent,
    render: render,
    title: TITLE,
    button: BUTTON,
    finePrint: FINE_PRINT
  };
})(window);
