'use strict';
/* The admin panel must show what the person answered, not a coerced value.
 *
 * The panel used to print "توصیه: بله" for anyone whose NPS was >= 7, which
 * includes "شاید". It also labelled an average of four different questions as
 * "دقت". Both are fixed here, and this test fails if either regresses.
 *
 * Dependency-free, like the other frontend tests: CI runs them with plain node.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'docs/admin_feedback_ui_v1.js'), 'utf8');

/* Render one row through the panel's own formatting logic. */
function renderRows(rows) {
  const start = SRC.indexOf('list.innerHTML = rows.map(');
  assert.ok(start !== -1, 'the row renderer must still exist');
  const end = SRC.indexOf("}).join('');", start);
  assert.ok(end !== -1);
  const body = SRC.slice(start, end + "}).join('');".length);

  const list = { innerHTML: '' };
  const ctx = {
    list,
    rows,
    text: (v) => String(v == null ? '' : v),
    document: { getElementById: () => null },
    console
  };
  vm.createContext(ctx);
  vm.runInContext(body, ctx);
  return list.innerHTML;
}

/* ---------------- the reported defect ---------------- */

const maybeRow = {
  id: 18, satisfaction_score: 3, accuracy_rating: 3,
  would_recommend: true,              // nps 7 => true, the old misleading value
  would_recommend_verbatim: 'maybe',  // what the person actually chose
  results_fit: 3, innovation_score: 4, admission_usefulness: 4,
  motivation_ranking: 'no', motivation_pay_individuality: 'no', motivation_pay_career: 'no',
  comments: 'x', created_at: '2026-12-01T22:51:58'
};

const html = renderRows([maybeRow]);
assert.ok(html.indexOf('شاید') !== -1,
  '"maybe" must be shown as شاید, not turned into بله');
assert.ok(!/توصیه: بله/.test(html),
  '"maybe" must not be displayed as a yes recommendation');

/* An explicit yes still reads as بله. */
const yesRow = Object.assign({}, maybeRow, { would_recommend_verbatim: 'yes' });
assert.ok(/توصیه: بله/.test(renderRows([yesRow])), 'an explicit yes must still read بله');

/* An explicit no reads as خیر. */
const noRow = Object.assign({}, maybeRow, { would_recommend_verbatim: 'no' });
assert.ok(/توصیه: خیر/.test(renderRows([noRow])), 'an explicit no must read خیر');

/* ---------------- the misleading average ---------------- */

assert.ok(!/· دقت: /.test(html),
  'the blended average must not be labelled plainly as "دقت"; use دقت نتایج with its own field');
assert.ok(/دقت نتایج: 3/.test(html), 'the results-fit answer must be shown');

/* ---------------- motivation signals are visible ---------------- */

['نیاز به رتبه', 'پرداخت برای فردیت', 'پرداخت برای آیندهٔ شغلی', 'نوآوری'].forEach((label) => {
  assert.ok(html.indexOf(label) !== -1, 'the panel must show ' + label);
});
assert.ok(/نوآوری: 4/.test(html), 'the innovation score must be visible');

/* Q6 is an answer to a question, in the same vocabulary as the other answers.
 * The form posts yes/no; nothing has ever written need/dont_need. Looking only
 * for the latter turned a real answer into an em dash. */
assert.ok(/نیاز به رتبه: خیر/.test(html),
  'an answered Q6 must be shown, not dropped');

const needRankHtml = renderRows([Object.assign({}, maybeRow, { motivation_ranking: 'yes' })]);
assert.ok(/نیاز به رتبه: بله/.test(needRankHtml), 'a yes answer to Q6 must read بله');

/* Rows written by an earlier build that used the wordier spelling still read. */
const wordyRankHtml = renderRows([Object.assign({}, maybeRow, { motivation_ranking: 'need' })]);
assert.ok(/نیاز به رتبه: بله/.test(wordyRankHtml), 'the legacy need spelling must still read بله');

const unansweredHtml = renderRows([Object.assign({}, maybeRow, { motivation_ranking: null })]);
assert.ok(/نیاز به رتبه: —/.test(unansweredHtml), 'an unanswered Q6 must show a dash');

/* ---------------- Q4 and Q5 have their own labels ---------------- */

assert.ok(/مفید بودن شانس قبولی: 4/.test(html),
  'Q4 admission usefulness must be printed, it is already returned by the API');

/* Q5 must come from its own field, never from value_fit. */
const q5Row = Object.assign({}, maybeRow, { career_interest: 2, value_fit: 5 });
const q5Html = renderRows([q5Row]);
assert.ok(/علاقه به آیندهٔ شغلی: 2/.test(q5Html), 'Q5 must be read from career_interest');
assert.ok(!/علاقه به آیندهٔ شغلی: 5/.test(q5Html), 'value_fit must not be shown as the Q5 answer');

/* A row that predates the column shows a dash rather than a guess. */
const q5Legacy = Object.assign({}, maybeRow, { value_fit: 5 });
assert.ok(/علاقه به آیندهٔ شغلی: —/.test(renderRows([q5Legacy])),
  'a row without career_interest must show a dash, not a value_fit guess');
assert.ok(renderRows([q5Legacy]).indexOf('value_fit') === -1);

/* ---------------- older rows still render ---------------- */

const legacyRow = {
  id: 17, satisfaction_score: 5, accuracy_rating: 5,
  would_recommend: true, comments: 'old', created_at: '2026-11-30T10:00:00'
};
const legacyHtml = renderRows([legacyRow]);
assert.ok(/توصیه: بله/.test(legacyHtml),
  'a row without the verbatim field must fall back to the old boolean');
assert.ok(legacyHtml.indexOf('—') !== -1, 'missing new fields must show a dash, not "undefined"');
assert.ok(legacyHtml.indexOf('undefined') === -1, 'no undefined may leak into the panel');

console.log('PASS admin feedback: maybe ≠ yes, per-question signals shown, Q4/Q5 labelled, legacy rows safe');
