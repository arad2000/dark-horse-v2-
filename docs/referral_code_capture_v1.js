/* referral_code_capture_v1.js — makes a ?ref= link survive until signup/purchase.
 *
 * Why this exists
 * ---------------
 * Until now the only way to use a referral code was to type it by hand into
 * the signup field (dh-c-ref) or the purchase field (dh-buy-ref). A counsellor
 * could not hand out a link, and every student who forgot the code was a lost
 * attribution. Every comparable platform (Maktabkhooneh, Omidify, Novin,
 * Mapgard, Norato) uses a link with a 30-90 day attribution window.
 *
 * What it does — three narrow things
 * ----------------------------------
 *   1. On load, reads ?ref=CODE from the current URL and stores it.
 *   2. Fills an empty referral input (dh-c-ref / dh-buy-ref) with that code,
 *      and re-fills it if a modal is repainted.
 *   3. That is all. It never registers an account, never calls the API,
 *      never grants a commission, never touches quota, payment or results.
 *
 * The stored value is client-side convenience only. The server remains the
 * authority on whether a code exists, is active, or is allowed; an unknown
 * code simply fails at signup exactly as if it had been typed by hand.
 *
 * Window: 60 days from the click on the link.
 */
(function (global) {
  'use strict';

  var KEY = 'dh_ref_code_v1';
  var WINDOW_MS = 60 * 24 * 60 * 60 * 1000;
  var CODE_RE = /^[A-Z0-9]{4,32}$/;
  var FIELDS = ['dh-c-ref', 'dh-buy-ref'];

  function normalize(raw) {
    return String(raw == null ? '' : raw).trim().toUpperCase();
  }

  function readStored() {
    try {
      var raw = JSON.parse(global.localStorage.getItem(KEY) || 'null');
      if (!raw || !raw.code || !raw.at) return '';
      if (Date.now() - Number(raw.at) > WINDOW_MS) {
        global.localStorage.removeItem(KEY);
        return '';
      }
      var code = normalize(raw.code);
      return CODE_RE.test(code) ? code : '';
    } catch (_) { return ''; }
  }

  function store(code) {
    try {
      global.localStorage.setItem(KEY, JSON.stringify({ code: code, at: Date.now() }));
    } catch (_) {}
  }

  function readFromUrl() {
    try {
      var params = new URLSearchParams(global.location && global.location.search || '');
      var code = normalize(params.get('ref'));
      if (!CODE_RE.test(code)) return '';
      store(code);
      return code;
    } catch (_) { return ''; }
  }

  function fillFields(code) {
    if (!code || !global.document) return;
    for (var i = 0; i < FIELDS.length; i++) {
      var el = global.document.getElementById(FIELDS[i]);
      // Only ever fill an empty field: a code the user typed wins.
      if (el && !String(el.value || '').trim()) el.value = code;
    }
  }

  var code = readFromUrl() || readStored();

  function start() {
    if (!code) return;
    fillFields(code);
    if (typeof global.MutationObserver !== 'function' || !global.document.body) return;
    // Modals are built after this script runs, so watch for the input appearing.
    new global.MutationObserver(function () { fillFields(code); })
      .observe(global.document.body, { childList: true, subtree: true });
  }

  if (global.document && global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  global.DHReferralCapture = {
    get: function () { return code || readStored(); },
    key: KEY,
    windowDays: 60
  };
})(typeof window !== 'undefined' ? window : this);
