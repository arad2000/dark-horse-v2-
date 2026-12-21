'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const app = fs.readFileSync('docs/app.js', 'utf8');
const css = fs.readFileSync('docs/genz_results_layer.css', 'utf8');
const index = fs.readFileSync('docs/index.html', 'utf8');
const start = app.indexOf('function renderStrategyValueAlternativesHTML(');
const end = app.indexOf('// ==================== توضیح مشاوره‌ای', start);
assert(start >= 0 && end > start, 'the alternatives renderer is present');

const ctx = {
  escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;'),
  dhFaNum: value => String(value).replace(/\d/g, digit => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)])
};
vm.createContext(ctx);
vm.runInContext(app.slice(start, end), ctx);
const render = ctx.renderStrategyValueAlternativesHTML;

const fullCoverage = () => ({
  catalog_count: 230,
  excluded_current_major_id: 99,
  both_dimensions_evaluated: 229,
  one_dimension_evaluated: 0,
  neither_dimension_evaluated: 0,
  incomplete: false
});
const dim = (score, qualifies = score > 0.70) => ({
  status: 'evaluated', score, qualifies
});
const row = (id, name, strategy = 0.82, value = 0.91, options = {}) => ({
  major_id: id,
  major_name: name,
  basis: 'both',
  strategy: dim(strategy, options.strategyQualifies ?? strategy > 0.70),
  value: dim(value, options.valueQualifies ?? value > 0.70),
  evidence: {}
});
const selection = (items, coverage = fullCoverage(), method = 'user_strategy_and_value_gt70_v1') => ({
  method,
  status: 'ready',
  coverage,
  items
});

// No empty shell, placeholder, or stale/unknown-method suggestion is rendered.
assert.strictEqual(render(null, []), '');
assert.strictEqual(render([], []), '');
assert.strictEqual(render(selection([], fullCoverage()), []), '');
assert.strictEqual(render(selection([row(1, 'OLD')], fullCoverage(), 'old_method'), []), '');
assert.strictEqual(render(selection([row(1, 'OR_ONLY', 0.95, 0.50)], fullCoverage()), []), '');
assert.strictEqual(render(selection([row(1, 'AT_THRESHOLD', 0.70, 0.95)], fullCoverage()), []), '');
assert.strictEqual(render(selection([row(1, 'OUT_OF_RANGE', 1.01, 0.95)], fullCoverage()), []), '');
assert.strictEqual(render(selection([row(1, 'FALSE_FLAG', 0.95, 0.95, { valueQualifies: false })], fullCoverage()), []), '');
assert.strictEqual(render(selection([{
  ...row(1, 'UNKNOWN_AXIS'),
  strategy: { status: 'unknown', score: null, qualifies: false }
}], fullCoverage()), []), '');

// The card is specific, visually structured, and explains the strict AND rule and limits.
const oneCard = render(selection([row(7, 'رشتهٔ نمونه', 0.82, 0.91)], fullCoverage()), []);
assert(oneCard.includes('class="dh-alt-card"'), 'renders a standalone card when an eligible alternative exists');
assert(oneCard.includes('گزینه‌های جایگزین برای کاوش'), 'frames alternatives as exploration');
assert(oneCard.includes('جزو پیشنهادهای اصلی همین صفحه نیستند'), 'distinguishes these from primary recommendations');
assert(oneCard.includes('۲۵ موقعیت «آینه»'), 'explains the thinking-style response source');
assert(oneCard.includes('۱۵ «دوراهی»'), 'explains the core-values response source');
assert(oneCard.includes('هر دو محور باید جداگانه از ۷۰ درصد بیشتر باشند'), 'states a separate strict threshold per axis');
assert(oneCard.includes('جرقه‌ها در انتخاب این گزینه‌ها نقشی ندارند'), 'does not attribute the list to sparks');
assert(oneCard.includes('سبک فکری') && oneCard.includes('ارزش‌های بنیادی'), 'labels both scored axes');
assert(oneCard.includes('۸۲٫۰۰٪') && oneCard.includes('۹۱٫۰۰٪'), 'shows both actual axis scores');
assert(oneCard.includes('بررسی داده‌ها کامل بود') && oneCard.includes('۲۳۰ رشته‌ای') && oneCard.includes('۲۲۹'),
  'makes a full-coverage catalog statement only when response coverage supports it');
assert(oneCard.includes('نه احتمال موفقیت‌اند و نه تضمین تناسب'), 'does not imply a guaranteed or validated fit');
assert(oneCard.includes('برای کاوش، نه تصمیم قطعی'), 'frames each result as a prompt to explore');
const lowDiscrimination = render(selection([{
  ...row(8, 'گزینهٔ کم‌تمایز'),
  evidence: { uniform_strategy_rows: 1, equal_value_pairs: 0 }
}]), []);
assert(lowDiscrimination.includes('امتیاز بالا به‌تنهایی شاهد تمایز قوی نیست'),
  'the card preserves the model-weight discrimination caveat');
const escaped = render(selection([row(9, '<img src=x>')]), []);
assert(escaped.includes('&lt;img src=x&gt;') && !escaped.includes('<img src=x>'), 'major names remain escaped');

// Filter every displayed result and deduplicate across per-result top-three lists before limiting to three.
const shown = [{ major_id: 1, name: 'M1' }, { major_id: 2, name: 'M2' }];
const merged = render([
  selection([row(1, 'M1'), row(2, 'M2'), row(3, 'M3', 0.99, 0.99)]),
  selection([row(3, 'M3', 0.99, 0.99), row(4, 'M4', 0.96, 0.97), row(5, 'M5', 0.94, 0.95)]),
  selection([row(6, 'M6', 0.90, 0.91)])
], shown);
assert(!merged.includes('>M1<') && !merged.includes('>M2<'), 'all on-page results are excluded');
assert(merged.includes('>M3<') && merged.includes('>M4<') && merged.includes('>M5<'),
  'valid alternatives from all available lists survive before the UI cap');
assert(!merged.includes('>M6<'), 'the UI limit is applied after filtering and deduplication');
assert.strictEqual((merged.match(/class="dh-alt-item"/g) || []).length, 3, 'at most three rows are shown');

// ID matching and normalized-name matching prevent repeats even when labels vary slightly.
const byId = render(selection([row(7, 'نام متفاوت')]), [{ major_id: '7', name: 'نام صفحه' }]);
assert.strictEqual(byId, '', 'a displayed major is excluded by ID');
const byName = render(selection([row(null, 'رشته‌تکراری')]), [{ name: 'رشته تکراری' }]);
assert.strictEqual(byName, '', 'a displayed major is excluded by normalized name');
const duplicateNames = render(selection([
  row(10, 'نام یکسان'), row(11, 'نام یکسان')
]), []);
assert.strictEqual((duplicateNames.match(/class="dh-alt-item"/g) || []).length, 1, 'duplicate names render only once');

// Incomplete or absent coverage is disclosed; neither case claims a full 230-major evaluation.
const incomplete = {
  catalog_count: 230,
  excluded_current_major_id: 99,
  both_dimensions_evaluated: 220,
  one_dimension_evaluated: 4,
  neither_dimension_evaluated: 5,
  incomplete: true
};
const partialCard = render(selection([row(12, 'گزینهٔ قابل‌بررسی')], incomplete), []);
assert(partialCard.includes('کاتالوگِ ۲۳۰ رشته دارد') && partialCard.includes('داده برای بررسی همهٔ آن‌ها کامل نیست'),
  'incomplete catalog coverage is explicitly disclosed');
assert(!partialCard.includes('بررسی داده‌ها کامل بود'), 'incomplete coverage never gets the complete-coverage claim');
const unknownCoverage = render(selection([row(13, 'بدون گزارش پوشش')], null), []);
assert(unknownCoverage.includes('پوشش ارزیابی کاتالوگ در دادهٔ دریافتی مشخص نیست'), 'unknown coverage is not presented as complete');

// Results card is rendered once, only for majors, and only from the available per-result selections.
assert(app.includes('renderStrategyValueAlternativesHTML(svSelections, shownMajors)'),
  'the UI merges all per-result selections');
assert.strictEqual((app.match(/renderStrategyValueAlternativesHTML\(/g) || []).length, 2,
  'one renderer definition and exactly one call site');
assert(app.includes("if (!isBranch && matched.length > 0) {"), 'card is restricted to major results');
assert(!app.includes('renderStrategyValueAlternativesHTML(svSource.strategy_value_alternatives'),
  'the first source alone is not used');
assert(!app.includes('class="dh-alt-empty"'), 'the empty-state card is removed');
assert(css.includes('#app .dh-alt-card') && css.includes('#app .dh-alt-thresholds'), 'card visual styles are present');
assert(css.includes('@media (max-width: 560px)'), 'method panel adapts to narrow screens');
assert(index.includes('genz_results_layer.css?v=ux-v8'), 'the redesigned card CSS has a fresh cache key');
assert(index.includes('&result-alt=1'), 'the alternatives renderer has a fresh cache key');
assert(index.includes('&result-sparks=1'), 'result spark wrapping has a fresh cache key');
assert(index.includes('journey_experience.css?v=4'), 'the removed story action CSS has a fresh cache key');
console.log('PASS S/V results: hide-on-empty, strict dual thresholds, filtering before cap, coverage disclosure, responsive card');
