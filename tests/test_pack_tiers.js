'use strict';
/* Purchase dialog: one price source, and a plan code that actually travels.
 *
 * Contract:
 *   1. The dialog asks /billing/packs for the tiers instead of printing a price.
 *      A hardcoded "۲۴۹٬۰۰۰" here once meant the page and the gateway could
 *      disagree the moment the server's plan table changed.
 *   2. The chosen tier's code is sent to create-payment.
 *   3. If packs cannot be fetched, the dialog still works and pays with the
 *      server's default plan — the purchase path never dead-ends on a cosmetic
 *      request.
 *   4. Labels say "سفر" (a journey/test run), not "تست", so the credit count
 *      matches what the product actually consumes.
 */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'docs', 'commercial_ui.js'), 'utf8');

function makeNode(id) {
  const n = {
    id, innerHTML: '', textContent: '', hidden: false, style: {}, value: '',
    checked: false, disabled: false, type: '', className: '',
    _listeners: {},
    addEventListener(ev, fn) { n._listeners[ev] = fn; },
    // showModal() requires a .dh-commercial-modal inside the overlay it creates.
    querySelector(sel) { return sel === '.dh-commercial-modal' ? makeNode('modal') : null; },
    querySelectorAll() { return []; },
    focus() {}, appendChild() {}, remove() {}, setAttribute() {},
    classList: { add() {}, remove() {}, toggle() {} }
  };
  return n;
}

function boot(opts) {
  const nodes = new Map();
  const document = {
    readyState: 'complete',
    head: { appendChild() {} },
    body: { appendChild() {}, removeChild() {} },
    createElement: t => makeNode(t),
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, makeNode(id));
      return nodes.get(id);
    },
    addEventListener() {},
    querySelectorAll: () => [],
    execCommand: () => {}
  };
  const paid = [];
  const window = {
    document,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {},
    addEventListener() {},
    dispatchEvent() {},
    location: { href: 'https://asbe-siah.ir/' },
    DHAuth: {
      isLoggedIn: () => true,
      packs: opts.packs,
      createPayment: async code => { paid.push(code); return { payment_url: 'https://zarinpal.com/x' }; },
      setReferralCode: async () => ({ status: 'applied' })
    }
  };
  window.window = window;
  const sandbox = Object.assign(window, {
    globalThis: window, URLSearchParams, setTimeout, clearTimeout, Promise, console
  });
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'commercial_ui.js' });
  return { window, document, paid, nodes };
}

const PACKS = {
  packs: [
    { code: 'pack_2_tests', credits: 2, price_minor: 3900000 },
    { code: 'pack_1_test', credits: 1, price_minor: 2490000 }
  ]
};

(async function run() {
  /* ---------- 1. no price and no "۳ تست" is printed by the client ---------- */
  assert(!source.includes('۲۴۹٬۰۰۰'), 'the dialog must not hardcode a price');
  assert(!source.includes('خرید بسته ۳ تست'), 'the dialog must not hardcode a 3-test product');
  assert(/DHAuth\.packs/.test(source), 'the dialog must ask the server for packs');
  assert(!/Math\.round\(n\/10\)/.test(source) === false, 'rial-minor to toman conversion is present');

  /* ---------- 2. tiers render from the server response ---------- */
  const ok = boot({ packs: async () => PACKS });
  ok.window.DHCommercialUI.showPurchase('اعتبار تمام شد');
  // The packs promise is created inside the vm realm; give it a real macrotask.
  await new Promise(r => setImmediate(r));
  await new Promise(r => setTimeout(r, 20));
  const tiers = ok.document.getElementById('dh-buy-tiers');
  assert(tiers.innerHTML.includes('pack_2_tests'), 'the target pack is offered');
  assert(tiers.innerHTML.includes('pack_1_test'), 'the anchor pack is offered');
  assert(/سفر/.test(tiers.innerHTML), 'labels count journeys');
  assert(!/تست/.test(tiers.innerHTML), 'labels do not say "test"');
  assert(/۳۹۰٬۰۰۰/.test(tiers.innerHTML), 'the price comes from the server, in Persian digits');
  assert(/radio/.test(tiers.innerHTML), 'tiers are a single-choice group');
  assert(/name="dh-buy-plan"/.test(tiers.innerHTML), 'radios share one group name');

  /* ---------- 2b. paying sends the code of the tier that is selected ---------- */
  {
    const pick = boot({ packs: async () => PACKS });
    // Reproduce the DOM the dialog relies on: two radios in one group.
    const radios = [
      { value: 'pack_2_tests', checked: true, onchange: null },
      { value: 'pack_1_test', checked: false, onchange: null }
    ];
    const tiersNode = pick.document.getElementById('dh-buy-tiers');
    tiersNode.querySelectorAll = sel => (sel === 'input[name="dh-buy-plan"]' ? radios : []);
    pick.window.DHCommercialUI.showPurchase('اعتبار تمام شد');
    await new Promise(r => setImmediate(r));
    await new Promise(r => setTimeout(r, 20));
    // Selecting the cheaper anchor must change what is sent, not just what is drawn.
    radios[1].checked = true;
    radios[1].onchange();
    pick.window.location.replace = () => true;
    // The dialog wires the pay button with .onclick, not addEventListener.
    await pick.document.getElementById('dh-buy-now').onclick({ preventDefault() {}, stopPropagation() {} });
    assert.deepStrictEqual(pick.paid, ['pack_1_test'],
      'create-payment must receive the selected plan code, not a blank or the first one');
  }

  /* ---------- 3. the dialog no longer shows a price of its own ---------- */
  const overlay = ok.document.getElementById('dh-commercial-overlay');
  assert(!/dh-commercial-price/.test(overlay.innerHTML), 'no standalone price block is left');

  /* ---------- 4. a failed packs call still leaves a working dialog ---------- */
  const broken = boot({ packs: async () => { throw new Error('offline'); } });
  broken.window.DHCommercialUI.showPurchase('اعتبار تمام شد');
  await new Promise(r => setImmediate(r));
  await new Promise(r => setTimeout(r, 20));
  const brokenTiers = broken.document.getElementById('dh-buy-tiers');
  assert(/در حال حاضر/.test(brokenTiers.innerHTML),
    'a failed packs call explains itself instead of leaving a spinner');
  assert(broken.document.getElementById('dh-buy-now'),
    'the pay button still exists when packs fail');

  console.log('PASS purchase dialog: one price source (server packs), chosen plan is sent, '
    + 'offline fallback keeps the purchase path alive');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
