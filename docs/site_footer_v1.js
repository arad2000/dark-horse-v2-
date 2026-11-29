/* site_footer_v1.js — infrastructure supporter line.
 *
 * The line lives in the HTML of the public pages, not here, so it is present
 * even if JavaScript fails. This file only does three narrow things:
 *
 *   1. hides the line while a journey (the test) is running, so it never
 *      appears inside the exam;
 *   2. puts it back if a full-body render removed it;
 *   3. routes the liara.ir link through the same external-navigation contract
 *      every other outbound link uses (Android WebView/PWA leaves the app).
 *
 * It reads nothing but window.__dhInJourney. It does not touch the engine,
 * the journey state, payment or referral code.
 */
(function (global) {
  'use strict';

  var FOOTER_ID = 'dh-support-foot';
  var JOURNEY_CLASS = 'dh-journey-running';
  var LIARA_URL = 'https://liara.ir';

  function footer() { return document.getElementById(FOOTER_ID); }

  function syncJourney() {
    var running = false;
    try { running = !!global.__dhInJourney; } catch (_) { running = false; }
    try {
      document.documentElement.classList.toggle(JOURNEY_CLASS, running);
    } catch (_) {}
  }

  function openExternal(url) {
    try {
      if (global.AndroidBridge &&
          typeof global.AndroidBridge.openExternalUrl === 'function') {
        global.AndroidBridge.openExternalUrl(url);
        return true;
      }
    } catch (_) {}
    try {
      var ua = String(global.navigator && global.navigator.userAgent || '');
      var standalone = false;
      try { standalone = !!(global.matchMedia && global.matchMedia('(display-mode: standalone)').matches); } catch (_) {}
      if (/Android/i.test(ua) && !/Chrome\/\d+/.test(ua) || (standalone && /Android/i.test(ua))) {
        var hostpath = url.replace(/^https?:\/\//, '');
        global.location.href = 'intent://' + hostpath +
          '#Intent;scheme=https;action=android.intent.action.VIEW;' +
          'category=android.intent.category.BROWSABLE;package=com.android.chrome;' +
          'S.browser_fallback_url=' + encodeURIComponent(url) + ';end';
        return true;
      }
    } catch (_) {}
    try {
      global.open(url, '_blank', 'noopener,noreferrer');
      return true;
    } catch (_) { return false; }
  }

  function armLink() {
    var node = footer();
    if (!node) return;
    var link = node.querySelector('a[href*="liara.ir"]');
    if (!link || link.getAttribute('data-dh-armed') === '1') return;
    link.setAttribute('data-dh-armed', '1');
    link.onclick = function (event) {
      try {
        if (event) {
          event.preventDefault();
          if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
          if (typeof event.stopPropagation === 'function') event.stopPropagation();
        }
      } catch (_) {}
      openExternal(LIARA_URL);
      return false;
    };
  }

  function watchApp() {
    var app = document.getElementById('app');
    if (!app || typeof MutationObserver === 'undefined') return;
    try {
      new MutationObserver(function () {
        syncJourney();
        armLink();
      }).observe(app, { childList: true, subtree: false });
    } catch (_) {}
  }

  function boot() {
    syncJourney();
    armLink();
    watchApp();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
