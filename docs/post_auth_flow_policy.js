/* post_auth_flow_policy.js v3
 * Authentication must not trigger a purchase or consume a test automatically.
 * After successful login/OTP the user remains on Profile with the server-granted
 * free credit. Journey consumption starts only after an explicit Journey click.
 */
(function (global) {
  'use strict';

  var QUOTA_KEY = 'dh_local_quota_v1';
  var justAuthenticated = false;
  var explicitJourneyRequested = false;
  var flagTimer = null;

  function getUserKey() {
    try {
      var u = global.DHAuth && typeof global.DHAuth.getUser === 'function'
        ? (global.DHAuth.getUser() || {}) : {};
      return String(u.id || u.user_id || u.phone || u.mobile || u.username || '');
    } catch (_) { return ''; }
  }

  function readQuotaCache() {
    try {
      var raw = JSON.parse(localStorage.getItem(QUOTA_KEY) || 'null');
      return raw && typeof raw === 'object' ? raw : null;
    } catch (_) { return null; }
  }

  function writeQuotaSnapshot(remaining) {
    var current = readQuotaCache() || {};
    var userKey = getUserKey();
    var sameUser = !!userKey && String(current.userKey || '') === userKey;
    var used = sameUser ? Number(current.used) : 0;
    if (!isFinite(used) || used < 0) used = 0;
    var q = Number(remaining);
    if (!isFinite(q) || q < 0) q = 0;
    try {
      localStorage.setItem(QUOTA_KEY, JSON.stringify({
        userKey: userKey,
        used: used,
        premium: sameUser ? !!current.premium : false,
        serverRemaining: q,
        remaining: q
      }));
    } catch (_) {}
  }

  function markAuthenticated() {
    justAuthenticated = true;
    // Preserve a Journey click that initiated login; Profile-only login remains non-explicit.
    if (flagTimer) clearTimeout(flagTimer);
    flagTimer = setTimeout(function () {
      justAuthenticated = false;
      explicitJourneyRequested = false;
    }, 5000);
  }

  function consumeAuthFlag() {
    justAuthenticated = false;
    explicitJourneyRequested = false;
    if (flagTimer) clearTimeout(flagTimer);
    flagTimer = null;
  }

  function renderProfile() {
    try {
      if (global.DHShell && typeof global.DHShell.renderProfile === 'function') {
        global.DHShell.renderProfile();
        return;
      }
    } catch (_) {}
    try {
      var btn = document.querySelector('#dh-tabbar button[data-tab="profile"]');
      if (btn) btn.click();
    } catch (_) {}
  }

  function syncGrantedQuotaThenProfile() {
    try {
      if (!global.DHAuth || typeof global.DHAuth.quota !== 'function') {
        renderProfile();
        return;
      }
      global.DHAuth.quota().then(function (data) {
        writeQuotaSnapshot(data && data.credits_remaining);
        renderProfile();
      }).catch(function () { renderProfile(); });
    } catch (_) { renderProfile(); }
  }

  function wrapAuthMethod(name) {
    if (!global.DHAuth || typeof global.DHAuth[name] !== 'function') return;
    var original = global.DHAuth[name];
    if (original.__dhPostAuthWrapped) return;
    var wrapped = async function () {
      var result = await original.apply(this, arguments);
      if (result && (result.user || result.token)) markAuthenticated();
      return result;
    };
    wrapped.__dhPostAuthWrapped = true;
    global.DHAuth[name] = wrapped;
  }

  function installJourneyClickGuard() {
    document.addEventListener('click', function (event) {
      try {
        var btn = event.target && event.target.closest && event.target.closest('#dh-start-journey,#dh-continue-journey,#dh-p-journey,#dh-startup-start');
        if (btn) {
          explicitJourneyRequested = true;
          justAuthenticated = false;
          return;
        }
      } catch (_) {}
    }, true);
  }

  function installAuthWrappers() {
    wrapAuthMethod('login');
    wrapAuthMethod('verifyRegistration');
  }

  function installConsumeGuard() {
    if (!global.DHAuth || typeof global.DHAuth.consumeTest !== 'function') return;
    var original = global.DHAuth.consumeTest;
    if (original.__dhPostAuthWrapped) return;
    var wrapped = async function () {
      if (justAuthenticated && !explicitJourneyRequested) {
        var q = 0;
        try {
          var serverQ = await global.DHAuth.quota();
          q = Number(serverQ && serverQ.credits_remaining);
          if (isFinite(q) && q >= 0) writeQuotaSnapshot(q);
        } catch (_) {}
        return { consumed: 0, credits_remaining: isFinite(q) && q >= 0 ? q : 0, automatic: true };
      }
      // DHAuth.consumeTest persists the successful consumption locally.
      // This guard only blocks an automatic post-auth call.
      return original.apply(this, arguments);
    };
    wrapped.__dhPostAuthWrapped = true;
    global.DHAuth.consumeTest = wrapped;
  }

  function installJourneyGuard() {
    if (!global.DHShell || typeof global.DHShell.startJourney !== 'function') return;
    var original = global.DHShell.startJourney;
    if (original.__dhPostAuthWrapped) return;
    var wrapped = function () {
      if (justAuthenticated && !explicitJourneyRequested) {
        consumeAuthFlag();
        syncGrantedQuotaThenProfile();
        return;
      }
      return original.apply(this, arguments);
    };
    wrapped.__dhPostAuthWrapped = true;
    global.DHShell.startJourney = wrapped;
  }

  // A signed-in operator returning from the referral panel asks for profile via
  // ?tab=profile. Landing on profile is a navigation intent only; it must never
  // touch the session or the quota cache.
  function requestedTab() {
    try {
      var tab = new URLSearchParams(global.location && global.location.search || '').get('tab');
      return String(tab || '').toLowerCase();
    } catch (_) { return ''; }
  }

  function landOnRequestedTab() {
    if (requestedTab() !== 'profile') return;
    if (!global.DHAuth || typeof global.DHAuth.isLoggedIn !== 'function') return;
    var signedIn = false;
    try { signedIn = !!global.DHAuth.isLoggedIn(); } catch (_) { signedIn = false; }
    if (!signedIn) return;
    renderProfile();
  }

  // The purchase dialog is identified by its own marker, not by a product
  // sentence: the price table and the credit count are the server's, so any
  // copy check here would silently stop matching after a plan change.
  function isPurchaseOverlay(overlay, modalText) {
    if (!overlay) return false;
    if (typeof overlay.querySelector === 'function' && overlay.querySelector('#dh-buy-now')) return true;
    return modalText.indexOf('خرید اعتبار سفر') > -1;
  }

  function watchForAutoPurchase() {
    if (!document.body || typeof MutationObserver === 'undefined') return;
    new MutationObserver(function () {
      if (!justAuthenticated || explicitJourneyRequested) return;
      var overlay = document.getElementById('dh-commercial-overlay');
      if (!overlay) return;
      var modalText = String(overlay.textContent || '');
      if (!isPurchaseOverlay(overlay, modalText)) return;
      try { overlay.remove(); } catch (_) {}
      consumeAuthFlag();
      syncGrantedQuotaThenProfile();
    }).observe(document.body, { childList: true, subtree: true });
  }

  function boot() {
    installAuthWrappers();
    installConsumeGuard();
    installJourneyClickGuard();
    installJourneyGuard();
    watchForAutoPurchase();
    landOnRequestedTab();
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      installAuthWrappers();
      installConsumeGuard();
      installJourneyGuard();
      if (tries >= 20) clearInterval(timer);
    }, 100);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
