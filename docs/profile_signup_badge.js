/**
 * Signup badge — the number of registrations, on the profile tab itself.
 *
 * The admin asked for the count to be visible the moment the app opens, on the
 * tab, before the profile is opened: opening the tab is how the admin decides
 * whether it is worth looking. So this file loads on boot, not on render.
 *
 * Deliberately narrow:
 *
 * * One request on boot, and one more only when the app comes back to the
 *   foreground from the background. There is no interval, no polling, and no
 *   timer: `setInterval` and `setTimeout` do not appear in this file at all.
 * * The watermark lives in the database (`admin_signup_seen`), never in
 *   localStorage. A different phone shows the same number, and clearing the
 *   browser cache cannot resurrect an acknowledged count.
 * * Admins only. An ordinary user gets no badge and causes zero requests: the
 *   role check happens before `fetch`, so the endpoint is never even called.
 * * The badge carries the number and nothing else — no names, no phone, no id.
 *   The names appear in the profile line, after the tab is opened.
 * * The tab bar is rebuilt by shell.js on every render, so the badge is
 *   re-attached from a MutationObserver watching for the tab bar's replacement.
 *   The observer reacts to DOM replacement, not to a clock.
 */
(function (global) {
  'use strict';

  var BADGE_ID = 'dh-profile-signup-badge';
  var TABBAR_ID = 'dh-tabbar';
  var BADGE_LIMIT = 99;

  var lastCount = 0;
  var inFlight = false;
  var observerInstalled = false;

  function text(value) { return String(value == null ? '' : value); }

  function faDigits(value) {
    // This build has no global dhFaNum, so convert locally rather than
    // showing Latin digits in a Persian UI.
    return String(value == null ? '' : value).replace(/\d/g, function (d) {
      return '۰۱۲۳۴۵۶۷۸۹'[Number(d)];
    });
  }

  function authSession() {
    try {
      if (global.DHAuth && typeof global.DHAuth.getSession === 'function') {
        return global.DHAuth.getSession();
      }
    } catch (_) {}
    return null;
  }

  function currentUser() {
    var session = authSession();
    return session && session.user ? session.user : null;
  }

  /* Both roles the API accepts. `is_admin` is kept for older stored sessions. */
  function isAlarmAdmin(user) {
    if (!user) return false;
    return user.is_admin === true || user.role === 'admin' || user.role === 'support';
  }

  function token() {
    var session = authSession();
    return session && session.token ? text(session.token) : '';
  }

  function apiBase() {
    return text(global.API_BASE || 'https://api.asbe-siah.ir').replace(/\/$/, '');
  }

  function profileTab() {
    var nav = document.getElementById(TABBAR_ID);
    if (!nav || typeof nav.querySelector !== 'function') return null;
    return nav.querySelector('button[data-tab="profile"]');
  }

  function removeBadge() {
    var node = document.getElementById(BADGE_ID);
    if (node) node.remove();
  }

  function paint(count) {
    var next = count > 0 ? count : 0;
    var tab = profileTab();
    if (!tab) return;

    var existing = tab.querySelector ? tab.querySelector('.' + BADGE_ID) : null;
    if (!next) {
      lastCount = 0;
      if (existing) existing.remove();
      return;
    }

    var label = next > BADGE_LIMIT ? faDigits(BADGE_LIMIT) + '+' : faDigits(next);

    // Writing the same text again would replace the text node, which the
    // observer below sees as a mutation — a redraw loop on every tick. Only
    // touch the DOM when its state actually differs from what we want.
    var alreadyRight = existing && existing.textContent === label &&
      String(existing.getAttribute('aria-label')) === faDigits(next) + ' ثبت‌نام جدید';
    lastCount = next;
    if (alreadyRight) return;

    if (!existing) {
      existing = document.createElement('span');
      existing.id = BADGE_ID;
      existing.className = BADGE_ID;
      tab.appendChild(existing);
    }
    existing.textContent = label;
    existing.setAttribute('aria-label', faDigits(next) + ' ثبت‌نام جدید');
  }

  /* shell.js replaces the tab bar wholesale on every render, which discards the
   * badge. Re-attach on that event only. */
  function watchTabbar() {
    if (observerInstalled) return;
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    observerInstalled = true;
    var observer = new MutationObserver(function () {
      if (profileTab()) paint(lastCount);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function load() {
    // Guard first: an ordinary user must cause no request at all.
    if (!isAlarmAdmin(currentUser())) { removeBadge(); return; }
    var bearer = token();
    if (!bearer || inFlight) return;
    var askedFor = bearer;
    inFlight = true;
    fetch(apiBase() + '/api/v1/admin/signups/alarm', {
      headers: { Authorization: 'Bearer ' + bearer }
    }).then(function (response) {
      if (!response.ok) throw new Error('status');
      return response.json();
    }).then(function (data) {
      inFlight = false;
      // Ignore a response that arrived after a logout or a different login.
      if (token() !== askedFor) return;
      paint(Number(data && data.count) || 0);
    }).catch(function () {
      inFlight = false;
      removeBadge();
    });
  }

  /* The count is cleared by «دیدم» inside the profile, in profile_ux_v1.js.
   * That file calls this hook so the tab does not keep a stale number. */
  global.DHSignupBadge = {
    refresh: load,
    clear: function () { lastCount = 0; removeBadge(); },
    get count() { return lastCount; }
  };

  function boot() {
    load();
    watchTabbar();
  }

  /* Coming back from the background is a new look at the app, not a poll. */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && document.body) load();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
