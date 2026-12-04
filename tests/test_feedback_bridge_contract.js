'use strict';
/* Verify the browser bridge sends the per-question answers expected by API #413.
 * Runs under plain Node.js with a small browser/fetch mock; no network or secrets.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'docs/feedback_bridge.js'), 'utf8');
const requests = [];
const message = { style: {}, textContent: '' };
const context = {
  API_BASE: 'https://api.asbe-siah.ir',
  feedback: {
    q1: 5, q2: 3, q3: 'maybe', q4: 4, q5: 2,
    q6: 'no', q7: 'no', q8: 'maybe', q9: 'متن پیشنهادی', q10: 5
  },
  state: {
    sessionId: 'session-test',
    examCode: '1405',
    lastResult: { tops: [{ name: 'رشتهٔ آزمایشی' }] },
    likedCodes: ['M-1'],
    strategyAnswers: ['A'],
    valueAnswers: ['Q1A']
  },
  submitFeedback: async function () {
    throw new Error('original submitFeedback should be replaced by bridge');
  },
  document: {
    readyState: 'complete',
    addEventListener: function () {},
    getElementById: function (id) {
      return id === 'feedback-msg' ? message : null;
    }
  },
  localStorage: {
    getItem: function () { return '[]'; },
    setItem: function () {}
  },
  fetch: async function (url, options) {
    requests.push({ url, options });
    return { ok: true, json: async function () { return { ok: true }; } };
  },
  console
};
context.window = context;
vm.createContext(context);
vm.runInContext(source, context, { filename: 'feedback_bridge.js' });

(async function () {
  await context.submitFeedback();
  assert.strictEqual(requests.length, 1, 'one primary API request must be sent');
  assert.strictEqual(requests[0].url, 'https://api.asbe-siah.ir/api/v1/feedback');
  const payload = JSON.parse(requests[0].options.body);

  // The seven signals must be sent individually, not only in comments/averages.
  assert.strictEqual(payload.results_fit, 3);
  assert.strictEqual(payload.admission_usefulness, 4);
  assert.strictEqual(payload.innovation_score, 5);
  assert.strictEqual(payload.would_recommend_verbatim, 'maybe');
  assert.strictEqual(payload.motivation_ranking, 'no');
  assert.strictEqual(payload.motivation_pay_individuality, 'no');
  assert.strictEqual(payload.motivation_pay_career, 'maybe');

  // Existing compatibility fields and contextual comments remain intact.
  assert.strictEqual(payload.major_fit, 5);
  assert.strictEqual(payload.motive_accuracy, 3);
  assert.strictEqual(payload.strategy_fit, 4);
  assert.strictEqual(payload.value_fit, 2);
  assert.strictEqual(payload.nps, 7);
  assert.ok(payload.comments.includes('need_traditional=no'));
  assert.ok(payload.comments.includes('pay_for_individuality=no'));

  // Invalid new ratings are not silently clamped to 5.
  context.feedback.q2 = 9;
  requests.length = 0;
  await context.submitFeedback();
  const invalidPayload = JSON.parse(requests[0].options.body);
  assert.strictEqual(invalidPayload.results_fit, null);

  console.log('PASS feedback bridge: all seven per-question signals sent; legacy fields preserved; invalid scores stay null');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
