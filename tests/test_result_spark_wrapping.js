'use strict';
const fs = require('fs');
const assert = require('assert');

const app = fs.readFileSync('docs/app.js', 'utf8');
const css = fs.readFileSync('docs/genz_results_layer.css', 'utf8');
const index = fs.readFileSync('docs/index.html', 'utf8');

assert(app.includes('<div class="dh-result-spark-pill">${escapeHtml(m.description || m.code || m)}</div>'),
  'long shared-spark descriptions render as block boxes and remain HTML-escaped');
assert(!app.includes('<span class="dh-result-spark-pill">'), 'no inline-flex spark pills remain');

const wrapperStart = css.indexOf('#app .dh-result-sparks-wrap {');
const pillStart = css.indexOf('#app .dh-result-spark-pill {', wrapperStart);
const nextRule = css.indexOf('\n}', pillStart);
assert(wrapperStart >= 0 && pillStart > wrapperStart && nextRule > pillStart, 'spark wrap styles exist');
const wrapperRule = css.slice(wrapperStart, css.indexOf('\n}', wrapperStart));
const pillRule = css.slice(pillStart, nextRule + 2);
assert.match(wrapperRule, /flex-direction:\s*column/);
assert.match(wrapperRule, /align-items:\s*stretch/);
assert.match(wrapperRule, /width:\s*100%/);
assert.match(wrapperRule, /min-width:\s*0/);
assert.match(pillRule, /display:\s*block/);
assert.match(pillRule, /width:\s*100%/);
assert.match(pillRule, /min-width:\s*0/);
assert.match(pillRule, /max-width:\s*100%/);
assert.match(pillRule, /white-space:\s*normal/);
assert.match(pillRule, /overflow-wrap:\s*anywhere/);
assert.match(pillRule, /border-radius:\s*14px/);
assert(index.includes('genz_results_layer.css?v=ux-v8'), 'the wrapping fix CSS has a new cache key');
assert(index.includes('&result-sparks=1'), 'the result-rendering fix has a new cache key');
console.log('PASS result spark descriptions: full-width boxes, safe wrapping, escaped content, and fresh cache keys');
