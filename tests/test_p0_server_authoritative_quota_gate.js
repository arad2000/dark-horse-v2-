'use strict';

/**
 * P0 Server-Authoritative Quota Gate End-to-End Regression Suite
 *
 * Verifies every mandatory product & security contract across the FULL frontend
 * stack (data.js + app.js + journey_experience.js + ux_v2_patch.js +
 * auth_api_client.js + quota_state_reconciler.js + shell.js + quota_runtime.js +
 * commercial_ui.js + post_auth_flow_policy.js) against a faithful server ledger
 * matching live `deploy/liara-commercial-sandbox` (`main_v2.py` + `commercial_api.py`):
 *
 *  0. Unauthenticated users & cold-boot `init() -> render()` can NEVER execute any
 *     stage of City of Dreams (`splash`, `realm`, etc.); login UI opens immediately.
 *  1. `remaining = 0` -> CANNOT start or enter `splash` / `realm` after completing a
 *     prior journey via ANY entry vector (`resetJourney`, `startNewJourney`,
 *     `DHShell.startJourney`, `#dh-tabbar [data-tab="journey"]`,
 *     `dhReturnToActivePage`, `dhResumeFromSplash`, direct `render()`), even if
 *     `localStorage` is tampered (`dh_local_quota_v1`, `dh_local_user_v1`, or a
 *     forged `dh_quota_charged_session_v1`). Purchase modal + explicit Persian
 *     exhaustion notice open immediately.
 *  2. `remaining = 1` -> completes 1 full journey to Results (`credits_remaining`
 *     `1 -> 0`); immediate 2nd attempt locks right away with Purchase modal.
 *  3. Idempotency -> viewing/requesting results twice (and switching between
 *     `discover`, `branch-discovery`, `counsel`, and Home -> Results return) on the
 *     SAME `session_uuid` deducts ONLY ONCE (`1 session = 1 consume`).
 *  4. Regression -> entering realms, exploring multiple neighborhoods/subRealms/
 *     narrowPaths, swiping sparks, answering SJT & values, jumping stages, returning
 *     to Home & resuming mid-journey NEVER consumes credits during exploration
 *     (`0` consumes before results; `1 session = 1 consume` upon completion).
 *  5. Zero silent swallowing -> server `402`, `403`, and Liara's `409`
 *     (`{"detail":"no test credits remaining"}`) on `consume-test` / `discover` /
 *     `branch-discovery` ALWAYS display explicit alert UI AND open `openPurchaseModal`.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

function makeEl(id, registry) {
  const el = {
    id: id || '',
    innerHTML: '',
    outerHTML: '',
    textContent: '',
    value: '',
    type: 'text',
    hidden: false,
    disabled: false,
    open: false,
    scrollTop: 0,
    onclick: null,
    parentNode: null,
    children: [],
    dataset: {},
    style: { cssText: '', width: '', display: '', opacity: '', border: '', setProperty() {}, removeProperty() {} },
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      toggle(c, force) {
        if (typeof force === 'boolean') {
          if (force) this._s.add(c); else this._s.delete(c);
        } else if (this._s.has(c)) {
          this._s.delete(c);
        } else {
          this._s.add(c);
        }
      },
      contains(c) { return this._s.has(c); }
    },
    hasAttribute() { return false; },
    setAttribute() {},
    getAttribute(attr) {
      if (attr === 'data-tab' && this.dataset.tab) return this.dataset.tab;
      return null;
    },
    addEventListener(type, fn) {
      if (type === 'click') this._click = fn;
    },
    removeEventListener() {},
    focus() {},
    select() {},
    click() {
      const ev = { target: this, preventDefault() {}, stopPropagation() {} };
      if (typeof this.onclick === 'function') return this.onclick(ev);
      if (typeof this._click === 'function') return this._click(ev);
    },
    appendChild(child) {
      if (child) {
        child.parentNode = el;
        el.children.push(child);
        if (child.id && registry) registry.set(child.id, child);
      }
      return child;
    },
    insertBefore(child) {
      if (child) {
        child.parentNode = el;
        if (child.id && registry) registry.set(child.id, child);
      }
      return child;
    },
    remove() {
      if (el.id && registry) registry.delete(el.id);
    },
    querySelector(sel) {
      if (sel === '.dh-commercial-modal' && el.innerHTML.includes('dh-commercial-modal')) {
        if (!el._modalChild) el._modalChild = makeEl('dh-commercial-modal', registry);
        return el._modalChild;
      }
      return null;
    },
    querySelectorAll() { return []; },
    scrollTo() {},
    scrollIntoView() {}
  };
  return el;
}

function flushMicrotasks() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function run() {
  const motivesRaw = JSON.parse(fs.readFileSync(path.join(root, 'docs/data/micro_motives.json'), 'utf8'));
  const questionsRaw = JSON.parse(fs.readFileSync(path.join(root, 'docs/data/questions_v2.json'), 'utf8'));
  const traitMapRaw = JSON.parse(fs.readFileSync(path.join(root, 'docs/trait_map_v3.json'), 'utf8'));

  // Authoritative Server Ledger (PostgreSQL parity with deploy/liara-commercial-sandbox)
  const usersByToken = new Map([
    ['tok-user-1', { id: 101, public_id: 'pub-101', name: 'کاربر اول', phone: '09121112233', role: 'user', status: 'active' }],
    ['tok-user-2', { id: 202, public_id: 'pub-202', name: 'کاربر دوم', phone: '09124445566', role: 'user', status: 'active' }]
  ]);
  const grantedByUser = new Map([[101, 1], [202, 1]]);
  // session_uuid -> user_id (JourneyCreditConsumption table)
  const journeyConsumptions = new Map();
  let forceNextConsumeStatus = 0;
  let consumeTestRequests = 0;
  let quotaRequests = 0;
  let discoverRequests = 0;
  let branchRequests = 0;
  let counselRequests = 0;
  let uuidSeq = 0;

  function userQuotaDetails(userId) {
    const granted = grantedByUser.get(userId) || 0;
    let consumed = 0;
    for (const ownerId of journeyConsumptions.values()) {
      if (ownerId === userId) consumed += 1;
    }
    return {
      credits_granted: granted,
      credits_consumed: consumed,
      credits_remaining: Math.max(0, granted - consumed)
    };
  }

  function resolveBearerUser(init) {
    let authHeader = '';
    if (init && init.headers) {
      if (typeof init.headers.get === 'function') authHeader = init.headers.get('Authorization') || '';
      else authHeader = init.headers.Authorization || init.headers.authorization || '';
    }
    const token = String(authHeader).replace(/^Bearer\s+/i, '').trim();
    return usersByToken.get(token) || null;
  }

  function jsonResponse(status, payload) {
    const textBody = JSON.stringify(payload);
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (h) => (String(h).toLowerCase() === 'content-type' ? 'application/json' : null) },
      text: async () => textBody,
      json: async () => payload,
      clone: () => jsonResponse(status, payload)
    };
  }

  const localStorage = makeStorage();
  class Storage {
    getItem(k) { return localStorage.getItem(k); }
    setItem(k, v) { localStorage.setItem(k, v); }
    removeItem(k) { localStorage.removeItem(k); }
  }

  const elements = new Map();
  const tabButtons = ['home', 'journey', 'profile'].map((tab) => {
    const b = makeEl('tab-' + tab, elements);
    b.dataset.tab = tab;
    return b;
  });
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id, elements));
    return elements.get(id);
  };

  const doc = {
    readyState: 'complete',
    visibilityState: 'visible',
    documentElement: makeEl('html', elements),
    scrollingElement: makeEl('scrolling', elements),
    head: makeEl('head', elements),
    body: makeEl('body', elements),
    getElementById: (id) => getEl(id),
    createElement: (tag) => makeEl(tag, elements),
    querySelector: () => null,
    querySelectorAll: (sel) => {
      if (sel.includes('data-tab="journey"')) return [tabButtons[1]];
      if (sel === '#dh-tabbar button') return tabButtons;
      const out = [];
      for (const id of ['dh-start-journey', 'dh-continue-journey', 'dh-p-journey']) {
        if (sel.includes('#' + id) && elements.has(id)) out.push(elements.get(id));
      }
      return out;
    },
    addEventListener() {},
    removeEventListener() {}
  };

  const sandbox = {
    console,
    localStorage,
    sessionStorage: makeStorage(),
    Storage,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    MutationObserver: class { observe() {} disconnect() {} },
    Headers,
    AbortController,
    URL,
    URLSearchParams,
    Date,
    Promise,
    Object,
    Array,
    Set,
    Map,
    Number,
    String,
    Boolean,
    Math,
    RegExp,
    JSON,
    Error,
    TypeError,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    scrollY: 0,
    pageYOffset: 0,
    scrollTo() {},
    requestAnimationFrame: (fn) => { if (typeof fn === 'function') fn(); return 1; },
    // Long network deadlines are driven in the dedicated loading tests, not inline.
    setTimeout: (fn, ms) => { if ((!ms || ms < 5000) && typeof fn === 'function') fn(); return 1; },
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    matchMedia: () => ({ matches: false }),
    confirm: () => true,
    alert() {},
    location: { href: 'https://asbe-siah.ir/', pathname: '/', search: '', hash: '', origin: 'https://asbe-siah.ir', reload() {} },
    history: { replaceState() {}, pushState() {} },
    navigator: { userAgent: 'node-p0-e2e', standalone: false, clipboard: { writeText: async () => {} } },
    crypto: { randomUUID: () => '10000000-0000-4000-8000-' + String(++uuidSeq).padStart(12, '0') },
    API_BASE: 'https://api.asbe-siah.ir',
    document: doc,
    app: getEl('app'),
    fetch: async (url, init = {}) => {
      const target = String(url);
      if (target.includes('micro_motives.json')) return jsonResponse(200, motivesRaw);
      if (target.includes('questions_v2.json')) return jsonResponse(200, questionsRaw);
      if (target.includes('trait_map_v3.json')) return jsonResponse(200, traitMapRaw);

      if (target.includes('/api/v1/billing/packs')) {
        return jsonResponse(200, { packs: [{ code: 'pack_3_tests', credits: 3, price_minor: 2490000 }] });
      }

      if (target.includes('/api/v1/me/quota')) {
        quotaRequests += 1;
        const user = resolveBearerUser(init);
        if (!user) return jsonResponse(401, { detail: 'missing or invalid session' });
        return jsonResponse(200, userQuotaDetails(user.id));
      }

      if (target.includes('/api/v1/me/consume-test')) {
        consumeTestRequests += 1;
        const user = resolveBearerUser(init);
        if (!user) return jsonResponse(401, { detail: 'missing or invalid session' });
        const body = JSON.parse(init.body || '{}');
        const sid = String(body.session_uuid || '');
        if (!sid) return jsonResponse(422, { detail: 'missing session_uuid' });
        if (forceNextConsumeStatus) {
          const forced = forceNextConsumeStatus;
          forceNextConsumeStatus = 0;
          if (forced === 402) return jsonResponse(402, { detail: 'Credit consumption required' });
          if (forced === 403) return jsonResponse(403, { detail: 'journey session does not belong to this user' });
          if (forced === 409) return jsonResponse(409, { detail: 'no test credits remaining' });
        }
        if (journeyConsumptions.has(sid)) {
          if (journeyConsumptions.get(sid) !== user.id) {
            return jsonResponse(403, { detail: 'journey session does not belong to this user' });
          }
          return jsonResponse(200, Object.assign({
            consumed: 0,
            already_consumed: true,
            session_uuid: sid,
            user
          }, userQuotaDetails(user.id)));
        }
        const current = userQuotaDetails(user.id);
        if (current.credits_remaining <= 0) {
          // Exact live Liara commercial_api.py behavior: raises 409 "no test credits remaining"
          return jsonResponse(409, { detail: 'no test credits remaining' });
        }
        journeyConsumptions.set(sid, user.id);
        return jsonResponse(200, Object.assign({
          consumed: 1,
          already_consumed: false,
          session_uuid: sid,
          user
        }, userQuotaDetails(user.id)));
      }

      if (target.includes('/api/v2/darkhorse/discover') ||
          target.includes('/api/v2/darkhorse/branch-discovery') ||
          target.includes('/api/v2/darkhorse/counsel')) {
        const user = resolveBearerUser(init);
        if (!user) return jsonResponse(401, { detail: 'Authentication required' });
        const body = JSON.parse(init.body || '{}');
        const sid = String(body.session_id || '');
        if (!sid) return jsonResponse(400, { detail: 'Valid session_id is required' });
        if (!journeyConsumptions.has(sid)) {
          return jsonResponse(402, { detail: 'Credit consumption required before accessing journey results' });
        }
        if (journeyConsumptions.get(sid) !== user.id) {
          return jsonResponse(403, { detail: 'journey session does not belong to this user' });
        }
        if (target.includes('/branch-discovery')) branchRequests += 1;
        else if (target.includes('/counsel')) counselRequests += 1;
        else discoverRequests += 1;
        return jsonResponse(200, {
          session_id: sid,
          discovery_result: {
            status: 'complete',
            assessment_status: 'ok_with_matches',
            recommendations: [
              {
                major_id: 1,
                major_name_fa: 'مهندسی کامپیوتر',
                fit_score: 91,
                raw_components: { m_score: 93, s_score: 86, v_score: 89 },
                personalized_description: 'همخوانی مستقیم با حل مسئله و معماری سیستم.',
                evidence: { micro_motives_matched: [{ description: 'طراحی سیستم‌های نرم‌افزاری' }] }
              }
            ]
          },
          branch_discovery_result: {
            status: 'complete',
            branches: [
              {
                branch_code: 'math',
                branch_name_fa: 'ریاضی و فیزیک',
                fit_score: 89,
                raw_components: { m_score: 91, s_score: 85, v_score: 88 },
                personalized_description: 'تناسب بالا با تفکر تحلیلی.'
              }
            ],
            best_branch: 'ریاضی و فیزیک'
          },
          counsel_text: 'تحلیل مشاوره‌ای اختصاصی آماده است.'
        });
      }

      return jsonResponse(200, {});
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  for (const rel of [
    'docs/data.js',
    'docs/app.js',
    'docs/journey_experience.js',
    'docs/ux_v2_patch.js',
    'docs/auth_api_client.js',
    'docs/quota_state_reconciler.js',
    'docs/shell.js',
    'docs/quota_runtime.js',
    'docs/commercial_ui.js',
    'docs/post_auth_flow_policy.js'
  ]) {
    vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), sandbox, { filename: rel });
  }
  vm.runInContext('globalThis.REALMS = REALMS; globalThis.SUB_REALMS = SUB_REALMS; globalThis.NARROW_PATHS = NARROW_PATHS;', sandbox);
  await flushMicrotasks();
  await flushMicrotasks();

  // ==================== 0) COLD BOOT & UNAUTHENTICATED GUARD ====================
  assert.equal(sandbox.__dhInJourney, false, 'Cold boot must land on Home, never inside City of Dreams');
  assert.ok(!getEl('app').innerHTML.includes('ورود به ۶ محلهٔ شهر رؤیاها'),
    'Cold boot must NOT leak unauthenticated splash screen over Home');

  const getOverlayHtml = () => {
    const ov = getEl('dh-commercial-overlay');
    return String(ov.innerHTML || '') + String((ov._modalChild && ov._modalChild.innerHTML) || '');
  };

  // Unauthenticated direct attempts must ALL open login modal and NEVER enter journey stages
  assert.strictEqual(typeof sandbox.dhReturnToActivePage, 'undefined',
    'dhReturnToActivePage active-banner entry helper must not exist');
  assert.strictEqual(typeof sandbox.dhGetActivePlaceSummary, 'undefined',
    'dhGetActivePlaceSummary active-banner helper must not exist');
  for (const fn of [
    () => sandbox.DHCommercialUI.startServerAuthorizedJourney(),
    () => sandbox.DHShell.startJourney(),
    () => sandbox.startNewJourney(),
    () => sandbox.resetJourney(),
    () => sandbox.dhResumeFromSplash()
  ]) {
    elements.delete('dh-commercial-overlay');
    await fn();
    await flushMicrotasks();
    assert.equal(sandbox.__dhInJourney, false, 'Unauthenticated user must stay outside journey');
    assert.ok(getOverlayHtml().includes('ورود به حساب'),
      'Unauthenticated entry must always open login modal');
  }

  // ==================== 2 & 4) REMAINING = 1 -> EXPLORE REALMS (0 CONSUME) -> 1 COMPLETE JOURNEY ====================
  localStorage.setItem('dh_auth_v1', JSON.stringify({
    token: 'tok-user-1',
    user: usersByToken.get('tok-user-1')
  }));
  elements.delete('dh-commercial-overlay');

  assert.equal(userQuotaDetails(101).credits_remaining, 1, 'OTP-verified user starts with 1 server credit');
  await sandbox.DHCommercialUI.startServerAuthorizedJourney();
  assert.equal(sandbox.__dhInJourney, true);
  assert.equal(sandbox.state.stage, 'splash');
  const journey1Id = sandbox.state.sessionId;
  assert.ok(journey1Id, 'Journey #1 must receive a prepared session UUID');
  assert.equal(consumeTestRequests, 0, 'Entering splash MUST NOT call consume-test');

  // Traverse multiple realms, sub-realms, narrow-paths, sparks, Home & exact return, SJT & Values!
  sandbox.startNewJourney();
  assert.equal(sandbox.state.stage, 'realm');
  const r0 = sandbox.REALMS[0].id;
  const r1 = sandbox.REALMS[1].id;
  sandbox.toggleRealm(r0);
  sandbox.toggleRealm(r1);
  sandbox.goTo('subRealm');
  const sub0 = sandbox.SUB_REALMS[r0][0].id;
  sandbox.toggleSub(sub0, 6);
  sandbox.goTo('narrowPath');
  const path0 = sandbox.NARROW_PATHS[sub0][0].id;
  sandbox.togglePath(path0);
  await sandbox.loadSwipeCards();
  assert.equal(sandbox.state.stage, 'swipe');
  sandbox.likeCard(true);
  sandbox.likeCard(true);
  for (let i = 0; i < 20; i++) {
    const code = motivesRaw[i].code;
    if (!sandbox.state.likedCodesSet.has(code)) {
      sandbox.state.likedCodes.push(code);
      sandbox.state.likedCodesSet.add(code);
    }
  }
  // Leave to Home mid-exploration and resume exact stage via standard startJourney — still 0 credits consumed!
  sandbox.dhGoHomeKeepPlace();
  assert.equal(sandbox.__dhInJourney, false);
  await sandbox.DHShell.startJourney();
  assert.equal(sandbox.state.stage, 'swipe');
  assert.equal(consumeTestRequests, 0, 'Exploring neighborhoods + Home resume MUST NOT consume credit');
  assert.equal(userQuotaDetails(101).credits_remaining, 1);

  sandbox.finishSwipe();
  sandbox.goTo('strategies');
  for (let i = 0; i < 25; i++) sandbox.state.strategyAnswers[i] = i % 4;
  sandbox.goTo('values');
  for (let i = 0; i < 15; i++) sandbox.state.valueAnswers[i] = `Q${i + 1}A`;
  sandbox.goTo('choice');
  assert.equal(consumeTestRequests, 0, 'Reaching Choice before requesting results MUST still have 0 consumes');

  // Complete Journey #1 -> consumes 1 credit (`remaining: 1 -> 0`) and displays results!
  await sandbox.analyzeMajors();
  assert.equal(userQuotaDetails(101).credits_consumed, 1);
  assert.equal(userQuotaDetails(101).credits_remaining, 0);
  assert.equal(discoverRequests, 1);
  assert.equal(sandbox.state.journeyFinished, true);
  assert.equal(sandbox.state.stage, 'results');

  // ==================== 3) IDEMPOTENCY ON SAME SESSION_UUID ====================
  // Viewing/requesting results a 2nd time, viewing Branch Discovery, calling Counsel,
  // and returning from Home to Results on the SAME `journey1Id` MUST NOT deduct twice!
  await sandbox.analyzeMajors();
  assert.equal(discoverRequests, 2);
  assert.equal(userQuotaDetails(101).credits_consumed, 1, 'Re-requesting discover on same session MUST be idempotent');

  sandbox.goTo('choice');
  assert.equal(sandbox.state.stage, 'choice', 'Switching analysis mode on SAME paid session must remain allowed');
  await sandbox.analyzeBranches();
  assert.equal(branchRequests, 1);
  assert.equal(userQuotaDetails(101).credits_consumed, 1, 'Branch discovery on same paid session MUST NOT deduct again');

  const counselResp = await sandbox.fetch('https://api.asbe-siah.ir/api/v2/darkhorse/counsel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile: {}, top_results: [] })
  });
  assert.equal(counselResp.status, 200);
  assert.equal(counselRequests, 1);
  assert.equal(userQuotaDetails(101).credits_consumed, 1);

  sandbox.dhGoHomeKeepPlace();
  assert.ok(!getEl('app').innerHTML.includes('dh-active-place-banner'),
    'Home MUST NOT render active-page banner in any state');
  sandbox.__dhInJourney = true;
  sandbox.dhReturnToFinishedResults();
  assert.equal(sandbox.state.stage, 'results', 'Finished Results can be re-displayed in-journey without extra charge');
  assert.equal(userQuotaDetails(101).credits_consumed, 1);

  // ==================== POST-#263 MANDATORY DOM DELETION & BANNER AUTH CONTRACTS ====================
  const rawAppSource = fs.readFileSync(path.join(root, 'docs', 'app.js'), 'utf8');
  const rawShellSource = fs.readFileSync(path.join(root, 'docs', 'shell.js'), 'utf8');
  for (const forbiddenLabel of ['شروع یک کاوش تازه', 'شروع کاوش تازه', 'شروع سفر جدید', 'شروع از نو']) {
    assert.ok(!rawAppSource.includes(forbiddenLabel), `docs/app.js MUST completely delete "${forbiddenLabel}" from DOM`);
    assert.ok(!new RegExp(`<button[^>]*>[^<]*${forbiddenLabel}`).test(rawShellSource),
      `docs/shell.js MUST NOT render any button "${forbiddenLabel}"`);
    assert.ok(!getEl('app').innerHTML.includes(forbiddenLabel), `Rendered Results DOM MUST NOT contain "${forbiddenLabel}"`);
  }
  assert.ok(!rawAppSource.includes("goTo('splash')") && !rawAppSource.includes("goTo('realm')"),
    'docs/app.js MUST NOT leave any direct unguarded onclick="goTo(\'splash\'|\'realm\')" button');
  assert.ok(!rawShellSource.includes('آخرین فعالیت') && !rawShellSource.includes('dh-mk2-progress'),
    'docs/shell.js MUST completely omit legacy آخرین فعالیت / dh-mk2-progress from Home render');
  assert.ok(!rawShellSource.includes("'ادامه سفر'"),
    'docs/shell.js MUST NOT render duplicate ادامه سفر hero button on Home');
  assert.ok(!getEl('app').innerHTML.includes('dh-stage-nav'),
    'Finished Results screen MUST omit pre-result stage jump pills from DOM');

  // Verify Home clean contract when remaining=0:
  await sandbox.DHCommercialUI.syncQuota();
  sandbox.dhGoHomeKeepPlace();
  assert.ok(!getEl('app').innerHTML.includes('dh-active-place-banner'),
    'Home MUST NEVER render #dh-active-place-banner');
  assert.ok(!getEl('app').innerHTML.includes('dh-mk2-progress') && !getEl('app').innerHTML.includes('آخرین فعالیت'),
    'Home DOM MUST NOT contain dh-mk2-progress or آخرین فعالیت');

  // ==================== 1) REMAINING = 0 -> BLOCK ALL 2ND JOURNEY ENTRY VECTORS & ZERO STAGE MUTATION ====================
  // Even if someone tampers with EVERY localStorage key in DevTools (`remaining: 99`, `premium: true`, forged `dh_quota_charged_session_v1`)!
  localStorage.setItem('dh_local_quota_v1', JSON.stringify({ remaining: 99, serverRemaining: 99, premium: true }));
  localStorage.setItem('dh_local_user_v1', JSON.stringify({ id: 101, is_premium: true }));

  const quotaCallsBeforeLock = quotaRequests;

  // 1a. Hypothetical legacy «شروع سفر جدید» (`resetJourney()`) right after Results MUST query server, NEVER change `state.stage`, NEVER render splash/realm, and open Purchase Modal!
  elements.delete('dh-commercial-overlay');
  assert.equal(sandbox.state.stage, 'results');
  sandbox.resetJourney();
  await flushMicrotasks();
  await flushMicrotasks();
  assert.ok(quotaRequests > quotaCallsBeforeLock, 'resetJourney() must check server quota first');
  assert.equal(sandbox.state.stage, 'results', 'resetJourney() with remaining=0 MUST NOT mutate state.stage away from results');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    'resetJourney() with remaining=0 MUST open Purchase Modal');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('اعتبار سفر اکتشافی شما به پایان رسیده است'),
    'Purchase Modal must display explicit quota exhaustion message');

  // 1b. Hypothetical legacy «شروع یک کاوش تازه» (`startNewJourney()`) on consumed session MUST NEVER reuse consumed sessionId, MUST NOT mutate `state.stage`, and MUST open Purchase Modal!
  elements.delete('dh-commercial-overlay');
  sandbox.startNewJourney();
  await flushMicrotasks();
  await flushMicrotasks();
  assert.equal(sandbox.state.stage, 'results', 'startNewJourney() with remaining=0 MUST NOT mutate state.stage');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    'startNewJourney() with remaining=0 MUST open Purchase Modal');

  // 1b-2. Direct `goTo('splash')`, `goTo('realm')`, and `dhJumpToStage('realm')` from finished Results with remaining=0 MUST NOT mutate `state.stage`!
  for (const blockedTarget of ['splash', 'realm']) {
    elements.delete('dh-commercial-overlay');
    sandbox.goTo(blockedTarget);
    await flushMicrotasks();
    await flushMicrotasks();
    assert.equal(sandbox.state.stage, 'results', `goTo('${blockedTarget}') with remaining=0 MUST NOT mutate state.stage`);
    assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
      `goTo('${blockedTarget}') with remaining=0 MUST open Purchase Modal`);
  }
  elements.delete('dh-commercial-overlay');
  await sandbox.dhJumpToStage('realm');
  await flushMicrotasks();
  await flushMicrotasks();
  assert.equal(sandbox.state.stage, 'results', 'dhJumpToStage("realm") with remaining=0 MUST NOT mutate state.stage');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    'dhJumpToStage("realm") with remaining=0 MUST open Purchase Modal');

  // 1c. Clicking bottom Tabbar `[سفر]` (`switchTab('journey')`) or `startServerAuthorizedJourney()` with `remaining=0`!
  elements.delete('dh-commercial-overlay');
  sandbox.DHShell.switchTab('journey');
  await flushMicrotasks();
  await flushMicrotasks();
  assert.equal(sandbox.__dhInJourney, false, 'Tabbar journey button with remaining=0 must keep user out of journey');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    'Tabbar journey button with remaining=0 MUST open Purchase Modal');

  // 1d. Uncharged session + `remaining=0`: Home MUST NOT render `#dh-active-place-banner` AND `DHShell.startJourney()` MUST NOT open journey or mutate stage!
  sandbox.__dhCachedResultsPlace = null;
  localStorage.setItem('darkhorse_session_v2', JSON.stringify({
    sessionId: 'forged-uncharged-session-999',
    stage: 'realm',
    journeyFinished: false
  }));
  localStorage.setItem('dh_quota_charged_session_v1', 'forged-uncharged-session-999');
  await sandbox.DHCommercialUI.syncQuota();
  sandbox.DHShell.renderHome();
  assert.ok(!getEl('app').innerHTML.includes('dh-active-place-banner'),
    'Home MUST NOT render #dh-active-place-banner when remaining=0 and session is uncharged');
  const stageBeforeBlockedReturn = sandbox.state.stage;
  elements.delete('dh-commercial-overlay');
  await sandbox.DHShell.startJourney();
  await flushMicrotasks();
  assert.equal(sandbox.__dhInJourney, false, 'Forged localStorage charge marker MUST be rejected by server check');
  assert.equal(sandbox.state.stage, stageBeforeBlockedReturn, 'Blocked startJourney() MUST NOT mutate state.stage');
  assert.equal(localStorage.getItem('dh_quota_charged_session_v1'), null, 'Forged charge marker must be purged');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    'Resuming forged uncharged session with remaining=0 MUST open Purchase Modal');

  // 1d-2. Logged-out state: Home MUST NOT render `#dh-active-place-banner` either!
  const savedAuthRaw = localStorage.getItem('dh_auth_v1');
  localStorage.removeItem('dh_auth_v1');
  sandbox.DHShell.renderHome();
  assert.ok(!getEl('app').innerHTML.includes('dh-active-place-banner'),
    'Home MUST NOT render #dh-active-place-banner when user is logged out');
  localStorage.setItem('dh_auth_v1', savedAuthRaw);

  // 1e. Direct DevTools `window.__dhInJourney = true; state.stage = 'realm'; render();`!
  elements.delete('dh-commercial-overlay');
  sandbox.__dhInJourney = true;
  sandbox.state.stage = 'realm';
  sandbox.state.sessionId = 'unverified-direct-render-session';
  sandbox.state.journeyFinished = false;
  sandbox.render();
  await flushMicrotasks();
  await flushMicrotasks();
  assert.equal(sandbox.__dhInJourney, false, 'Direct render() of unverified stage MUST be blocked');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    'Direct render() of unverified stage with remaining=0 MUST open Purchase Modal');

  // ==================== 5) ZERO SILENT SWALLOWING ON 402 / 403 / 409 CONSUME ERRORS ====================
  // Grant pack (+3 credits), enter Journey #3 cleanly, reach Choice, then simulate
  // concurrent credit depletion / ownership error (`409 no test credits remaining`, `402`, `403`)!
  grantedByUser.set(101, 4); // 1 consumed earlier -> 3 remaining now
  elements.delete('dh-commercial-overlay');
  await sandbox.DHCommercialUI.startServerAuthorizedJourney();
  const journey2Id = sandbox.state.sessionId;
  assert.notEqual(journey2Id, journey1Id, 'New journey after pack purchase gets a brand-new UUID');
  sandbox.startNewJourney();
  assert.equal(sandbox.state.stage, 'realm');
  sandbox.state.likedCodes = [motivesRaw[0].code, motivesRaw[1].code];
  // Complete the S prerequisite; quota assertions below remain unchanged.
  sandbox.state.strategyAnswers = Array.from({length: 25}, (_, i) => i % 5);
  sandbox.goTo('choice');

  for (const statusCode of [409, 402, 403]) {
    elements.delete('dh-commercial-overlay');
    localStorage.removeItem('dh_quota_charged_session_v1');
    forceNextConsumeStatus = statusCode;
    await sandbox.analyzeMajors();
    await flushMicrotasks();
    assert.ok(getEl('app').innerHTML.includes('role="alert"'),
      `HTTP ${statusCode} on consume MUST render visible alert UI (never swallowed)`);
    assert.ok(getEl('app').innerHTML.includes('تهیهٔ اعتبار'),
      `HTTP ${statusCode} error UI MUST offer direct تهیهٔ اعتبار CTA`);
    assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
      `HTTP ${statusCode} on consume MUST automatically open Purchase Modal`);
  }

  // ==================== 6) POST-#264 UX REGRESSION: ZERO «شناسهٔ تخصیص‌یافته تأیید نشد» ====================
  const rawCommercialSource = fs.readFileSync(path.join(root, 'docs', 'commercial_ui.js'), 'utf8');
  assert.ok(!rawCommercialSource.includes('شناسهٔ تخصیص‌یافته تأیید نشد'),
    'docs/commercial_ui.js MUST NEVER show "شناسهٔ تخصیص‌یافته تأیید نشد" to end users');

  // 6a. User with remaining=0 + stale consumed session marker (`dh_quota_charged_session_v1`) clicking «شروع سفر» -> ONLY Purchase Modal, NEVER error dialog!
  grantedByUser.set(101, 1); // 1 already consumed -> credits_remaining = 0!
  localStorage.setItem('dh_quota_charged_session_v1', journey1Id);
  localStorage.setItem('darkhorse_session_v2', JSON.stringify({
    sessionId: journey1Id,
    stage: 'choice',
    journeyFinished: false // exact stale state that previously triggered mismatch throw!
  }));
  elements.delete('dh-commercial-overlay');
  await sandbox.DHShell.startJourney();
  await flushMicrotasks();
  assert.equal(sandbox.__dhInJourney, false, 'remaining=0 startJourney must keep user on Home');
  assert.ok(!getEl('dh-commercial-overlay').innerHTML.includes('شناسهٔ تخصیص‌یافته'),
    'remaining=0 startJourney MUST NEVER display session-id error dialog');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    'remaining=0 startJourney MUST open Purchase Modal cleanly');

  // 6b. remaining=1 + «شروع سفر» -> clean splash & realm entry without error (even with leftover charged marker from earlier session!)
  grantedByUser.set(101, 2); // 1 already consumed -> credits_remaining = 1!
  elements.delete('dh-commercial-overlay');
  await sandbox.DHShell.startJourney();
  await flushMicrotasks();
  assert.equal(sandbox.__dhInJourney, true, 'remaining=1 startJourney MUST enter journey smoothly');
  assert.equal(sandbox.state.stage, 'splash', 'remaining=1 startJourney MUST land on splash');
  assert.notEqual(sandbox.state.sessionId, journey1Id, 'New journey MUST NOT reuse consumed journey1Id');
  assert.ok(!getEl('dh-commercial-overlay').innerHTML.includes('خطا') &&
            !getEl('dh-commercial-overlay').innerHTML.includes('شناسهٔ تخصیص‌یافته'),
    'remaining=1 startJourney MUST NOT display any error dialog');
  sandbox.startNewJourney();
  assert.equal(sandbox.state.stage, 'realm', 'Advancing from splash with remaining=1 MUST enter realm cleanly');

  // 6c. Complete that journey (remaining: 1 -> 0), then click «شروع سفر» again -> ONLY Purchase Modal!
  sandbox.state.likedCodes = [motivesRaw[0].code, motivesRaw[1].code];
  // Complete the S prerequisite; quota assertions below remain unchanged.
  sandbox.state.strategyAnswers = Array.from({length: 25}, (_, i) => i % 5);
  sandbox.goTo('choice');
  await sandbox.analyzeMajors();
  assert.equal(sandbox.state.stage, 'results');
  assert.equal(userQuotaDetails(101).credits_remaining, 0);
  elements.delete('dh-commercial-overlay');
  await sandbox.DHShell.startJourney();
  await flushMicrotasks();
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    'After completing journey (remaining=0), clicking شروع سفر MUST open Purchase Modal ONLY');
  assert.ok(!getEl('dh-commercial-overlay').innerHTML.includes('شناسهٔ تخصیص‌یافته'),
    'After completing journey (remaining=0), clicking شروع سفر MUST NOT show error dialog');

  // 6d. Deliberate sessionId drift during startJourney when remaining > 0 -> soft 1-pass recovery succeeds silently!
  grantedByUser.set(101, 3); // credits_remaining = 1!
  const origStartJourney = sandbox.DHShell.startJourney;
  let injectedDriftOnce = false;
  sandbox.DHShell.startJourney = async function () {
    await origStartJourney();
    if (!injectedDriftOnce) {
      injectedDriftOnce = true;
      // Simulate real-world storage/memory drift right at end of startJourney
      sandbox.state.sessionId = 'drifted-ephemeral-uuid';
    }
  };
  elements.delete('dh-commercial-overlay');
  await sandbox.DHCommercialUI.startServerAuthorizedJourney();
  await flushMicrotasks();
  assert.equal(injectedDriftOnce, true, 'Drift simulation executed');
  assert.equal(sandbox.__dhInJourney, true, 'Soft recovery must keep user inside City of Dreams');
  assert.equal(sandbox.state.stage, 'splash', 'Soft recovery must land user cleanly on splash');
  assert.ok(!getEl('dh-commercial-overlay').innerHTML.includes('خطا'),
    'Soft 1x recovery MUST succeed without showing error modal');
  sandbox.DHShell.startJourney = origStartJourney;

  // =========================================================================
  // 7. Supervisor Post-Home Audit Regression Suite (A: Multi-Journey Consume & Reload Guard, B: Hero Shade, C: Spark × motive_driven)
  // =========================================================================

  // 7a. Complete current authorized journey (remaining: 1 -> 0, consumed: 1),
  // simulate full page exit/background events on Home, verify finished session is NEVER resurrected,
  // and verify second attempt with remaining=0 opens ONLY Purchase Modal.
  const sessionBeforeReload = sandbox.state.sessionId;
  const consumeCountBefore7a = consumeTestRequests;
  sandbox.startNewJourney();
  sandbox.state.likedCodes = [motivesRaw[0].code, motivesRaw[2].code];
  // Complete the S prerequisite; quota assertions below remain unchanged.
  sandbox.state.strategyAnswers = Array.from({length: 25}, (_, i) => i % 5);
  sandbox.goTo('choice');
  await sandbox.analyzeMajors();
  assert.equal(sandbox.state.stage, 'results');
  assert.equal(sandbox.state.journeyFinished, true);
  assert.equal(consumeTestRequests, consumeCountBefore7a + 1, 'Completed new journey MUST issue a real POST /me/consume-test');
  assert.equal(userQuotaDetails(101).credits_remaining, 0, 'remaining=1 MUST decrement to remaining=0 after results');

  // Simulate user returning to Home, reloading/hiding app (`persistSessionOnExit` trap regression):
  sandbox.__dhInJourney = false;
  sandbox.DHShell.renderHome();
  sandbox.persistSessionOnExit();
  assert.equal(
    JSON.parse(localStorage.getItem('darkhorse_session_v2')).journeyFinished,
    true,
    'persistSessionOnExit on Home MUST NEVER overwrite journeyFinished=true with false'
  );

  elements.delete('dh-commercial-overlay');
  await sandbox.DHCommercialUI.startServerAuthorizedJourney();
  await flushMicrotasks();
  assert.equal(sandbox.__dhInJourney, false, 'With remaining=0 after journey completion, City of Dreams MUST NOT open');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    'Second attempt with remaining=0 MUST open ONLY Purchase Modal');
  assert.equal(localStorage.getItem('dh_quota_charged_session_v1'), null,
    'Finished session CHARGED marker must be purged on new-journey attempt');
  assert.equal(localStorage.getItem('dh_pending_journey_session_id'), null,
    'Finished session pending marker must be purged on new-journey attempt');

  // 7b. Two consecutive journeys with 2 credits (granted goes +2 -> remaining=2):
  // Journey A and Journey B MUST have strictly distinct sessionIds AND MUST consume 2 real server credits (NEVER free on second session!).
  const curGranted = grantedByUser.get(101) || 0;
  grantedByUser.set(101, curGranted + 2);
  assert.equal(userQuotaDetails(101).credits_remaining, 2);

  // Journey A (remaining: 2 -> 1)
  elements.delete('dh-commercial-overlay');
  await sandbox.DHCommercialUI.startServerAuthorizedJourney();
  await flushMicrotasks();
  const journeyAId = sandbox.state.sessionId;
  assert.ok(journeyAId && journeyAId !== sessionBeforeReload, 'Journey A must receive a brand-new sessionId before entering City');
  assert.equal(localStorage.getItem('dh_quota_charged_session_v1'), null, 'CHARGED must be cleared before Journey A starts');
  sandbox.startNewJourney();
  sandbox.state.likedCodes = [motivesRaw[3].code, motivesRaw[4].code];
  // Complete the S prerequisite; quota assertions below remain unchanged.
  sandbox.state.strategyAnswers = Array.from({length: 25}, (_, i) => i % 5);
  sandbox.goTo('choice');
  const reqBeforeA = consumeTestRequests;
  const discBeforeA = discoverRequests;
  await sandbox.analyzeMajors();
  assert.equal(consumeTestRequests, reqBeforeA + 1, 'Journey A MUST send POST /me/consume-test');
  assert.equal(discoverRequests, discBeforeA + 1, 'Journey A MUST complete server POST /v2/darkhorse/discover');
  assert.equal(userQuotaDetails(101).credits_remaining, 1, 'Journey A MUST decrement remaining 2 -> 1');

  // Journey B started immediately after Journey A finishes (remaining: 1 -> 0)
  elements.delete('dh-commercial-overlay');
  await sandbox.DHCommercialUI.startServerAuthorizedJourney();
  await flushMicrotasks();
  const journeyBId = sandbox.state.sessionId;
  assert.ok(journeyBId && journeyBId !== journeyAId, 'Journey B MUST mint a new sessionId distinct from Journey A');
  assert.equal(localStorage.getItem('dh_quota_charged_session_v1'), null, 'CHARGED from Journey A MUST be purged before Journey B');
  sandbox.startNewJourney();
  assert.equal(sandbox.state.sessionId, journeyBId, 'startNewJourney MUST preserve authorized fresh journeyBId synchronously');
  // Even if someone forges localStorage dh_quota_charged_session_v1 = journeyBId before results,
  // ensureJourneyChargedForResults MUST STILL hit POST /me/consume-test on the server!
  localStorage.setItem('dh_quota_charged_session_v1', journeyBId);
  sandbox.state.likedCodes = [motivesRaw[5].code, motivesRaw[6].code];
  // Complete the S prerequisite; quota assertions below remain unchanged.
  sandbox.state.strategyAnswers = Array.from({length: 25}, (_, i) => i % 5);
  sandbox.goTo('choice');
  const reqBeforeB = consumeTestRequests;
  const discBeforeB = discoverRequests;
  await sandbox.analyzeMajors();
  assert.equal(consumeTestRequests, reqBeforeB + 1,
    'Journey B MUST still send real POST /me/consume-test even if dh_quota_charged_session_v1 was pre-set');
  assert.equal(discoverRequests, discBeforeB + 1,
    'Journey B MUST complete server POST /v2/darkhorse/discover cleanly with journeyBId (zero session mismatch)');
  assert.equal(userQuotaDetails(101).credits_remaining, 0,
    'Two completed journeys with distinct sessions MUST NEVER both be free (remaining: 2 -> 1 -> 0)');

  // Immediate 3rd attempt with remaining=0 -> strictly blocked with Purchase Modal ONLY
  elements.delete('dh-commercial-overlay');
  await sandbox.DHCommercialUI.startServerAuthorizedJourney();
  await flushMicrotasks();
  assert.equal(sandbox.__dhInJourney, false, '3rd attempt with remaining=0 MUST NOT enter City of Dreams');
  assert.ok(getEl('dh-commercial-overlay').innerHTML.includes('خرید بسته ۳ تست'),
    '3rd attempt with remaining=0 MUST open Purchase Modal ONLY');

  // 7c. Hero background shade contract (B): gentler gradient (<0.65 max alpha), readable text, untouched hero images
  const shellCssSrc = fs.readFileSync(path.join(root, 'docs', 'shell.css'), 'utf8');
  const heroShadeMatch = shellCssSrc.match(/\.dh-mk2\s+\.dh-mk2-hero-shade\s*\{([\s\S]*?)\}/);
  assert.ok(heroShadeMatch, '.dh-mk2 .dh-mk2-hero-shade rule must exist');
  const alphas = [...heroShadeMatch[1].matchAll(/rgba\([^)]*,\s*([0-9.]+)\s*\)/g)].map(m => Number(m[1]));
  assert.ok(alphas.length >= 2 && alphas.every(a => a <= 0.65) && Math.max(...alphas) >= 0.45,
    `Hero shade must keep image clearly visible while preserving readable text contrast (alphas=${JSON.stringify(alphas)})`);

  // 7d. Spark Lab × motive_driven coverage & explicit route filter contract (C)
  const majorsDb = JSON.parse(fs.readFileSync(path.join(root, 'majors_database_v2.json'), 'utf8'));
  const majorsArr = Array.isArray(majorsDb) ? majorsDb : majorsDb.majors;
  const motiveDrivenMajors = majorsArr.filter(m => m.motive_driven === true);
  const motiveSet = new Set(motivesRaw.map(m => m.code));
  const missingMajors = motiveDrivenMajors.filter(m => !(m.micro_motive_codes || []).some(c => motiveSet.has(c)));
  assert.equal(motiveDrivenMajors.length, 202, 'Catalog must contain 202 motive_driven=true majors');
  assert.equal(missingMajors.length, 0, 'All 202 motive_driven=true majors have sparks in micro_motives.json');

  const sparkSrc = fs.readFileSync(path.join(root, 'docs', 'spark_game.js'), 'utf8');
  vm.runInContext(sparkSrc, sandbox);
  const filteredReal = sandbox.DHSparkGame.filterMotiveDrivenSparks([
    ...motivesRaw,
    { code: 'NON_MOTIVE_SANJESH-999', description_fa: 'رشته صرفاً سنجشی بدون خرده‌انگیزه' }
  ]);
  assert.equal(filteredReal.length, motivesRaw.length,
    'Spark Lab filterMotiveDrivenSparks must retain 100% of 1,393 motive_driven sparks and drop unrouted codes');

  console.log('P0 server-authoritative quota gate E2E regression: PASS (all 7 mandatory contracts verified)');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
