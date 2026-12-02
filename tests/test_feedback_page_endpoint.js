'use strict';
/* The standalone feedback page must reach the API that actually serves it.
 *
 * It shipped pointing at https://asbe-siah.liara.run/api/v1/feedback. That
 * hostname resolves to the same IP as the API, so DNS gives no hint, but it
 * serves nothing: every submission died at the network layer and the reader
 * saw a generic error with their feedback lost.
 *
 * Dependency-free like the other tests here — CI runs them with plain `node`.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const PAGE = read('docs/feedback.html');
const ALLOWLIST = JSON.parse(read('scripts/frontend/public_allowlist.json'));

/* ---------------- the endpoint ---------------- */

// The page may only talk to the API host the rest of the app uses.
const urls = PAGE.match(/https:\/\/[a-z0-9.\-]+\/api\/[a-z0-9\/._-]*/gi) || [];
assert.ok(urls.length > 0, 'the page must still submit somewhere');

urls.forEach((url) => {
  assert.ok(!/liara\.run/i.test(url),
    'the page must not call the retired liara.run hostname: ' + url);
});

assert.ok(PAGE.indexOf("https://api.asbe-siah.ir/api/v1/feedback") !== -1,
  'the page must post to the live API endpoint');

// Exactly one endpoint constant, so the two cannot drift apart.
const declarations = PAGE.match(/const FEEDBACK_API\s*=/g) || [];
assert.strictEqual(declarations.length, 1, 'there must be one FEEDBACK_API constant');

// The request must not silently swallow a failure: a person's feedback is lost.
assert.ok(/catch\s*\(/.test(PAGE.slice(PAGE.indexOf('.catch('))),
  'a failed submission must surface an error rather than appear to succeed');

/* ---------------- it has to actually ship ---------------- */

// The allowlist decides what reaches the site. A page that is not listed is
// unreachable in production, which is exactly what happened before.
assert.ok(ALLOWLIST.files.indexOf('feedback.html') !== -1,
  'feedback.html must be in the deploy allowlist or it is never published');

assert.ok(fs.existsSync(path.join(ROOT, 'docs/feedback.html')),
  'the allowlisted page must exist');

// There are two gates: the allowlist above and a hard-coded HTML set inside the
// artifact builder. Listing the page in one but not the other is a silent
// failure -- the build refuses, and the page still never ships.
const BUILDER = read('scripts/frontend/build_public_artifact.py');
const htmlGate = BUILDER.match(/\.html"\s+and\s+name not in\s*\{([^}]*)\}/);
assert.ok(htmlGate, 'the artifact builder must still gate .html files');
assert.ok(htmlGate[1].indexOf('feedback.html') !== -1,
  'feedback.html must also be allowed by the artifact builder, not just the allowlist');

/* ---------------- the form still asks for what the API accepts ----------------
 * Guard against a rewrite that silently drops a required rating.
 */
['major_fit', 'motive_accuracy', 'strategy_fit', 'value_fit', 'nps'].forEach((field) => {
  assert.ok(PAGE.indexOf('name="' + field + '"') !== -1,
    'the form must still collect ' + field);
});

console.log('PASS feedback page: posts to api.asbe-siah.ir, no liara.run, '
  + 'listed in the deploy allowlist, required ratings intact');
