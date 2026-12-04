'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const app=fs.readFileSync('docs/app.js','utf8');
const start=app.indexOf('function renderStrategyValueAlternativesHTML(');
const end=app.indexOf('// ==================== توضیح مشاوره‌ای',start);
const ctx={escapeHtml:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),dhFaNum:String};
vm.createContext(ctx);vm.runInContext(app.slice(start,end),ctx);
const render=ctx.renderStrategyValueAlternativesHTML;
assert(render(null).includes('محاسبهٔ تازه لازم است'));
assert(!render({method:'old',items:[{major_name:'OLD_NUMERIC'}]}).includes('OLD_NUMERIC'));
const base={method:'user_strategy_and_value_gt70_v1',status:'ready',coverage:{incomplete:true}};
// A result computed under the retired OR rule must not be shown as if it met the AND rule.
assert(render({...base,method:'user_strategy_or_value_gt70_v1',items:[{major_name:'OR_RULE_ROW',basis:'value'}]})
  .includes('محاسبهٔ تازه لازم است'));
const dim=(score,qualifies)=>({status:'evaluated',score,qualifies});
// Under the AND rule every candidate has basis 'both'.
assert(render({...base,items:[{major_name:'X',basis:'both',strategy:dim(.82,true),value:dim(.91,true),evidence:{}}]})
  .includes('هم‌راستا با پاسخ‌های راهبردی و ارزشی'));
for(const basis of ['strategy','value','both']){
 const html=render({...base,items:[{major_name:'<img src=x>',basis,strategy:dim(.82,basis!=='value'),value:basis==='strategy'?{status:'unknown',score:null}:dim(.91,true),evidence:{uniform_strategy_rows:1}}]});
 assert(html.includes('&lt;img'));assert(!html.includes('<img'));
 assert(html.includes('۸۲')||html.includes('82'));
 assert(html.includes('پوشش داده‌ها'));assert(html.includes('تمایز قوی نیست'));
 if(basis==='strategy')assert(html.includes('اطلاعات کافی برای بررسی موجود نیست'));
}
assert(render({...base,status:'insufficient_data',items:[]}).includes('اطلاعات کافی برای بررسی سازگاری'));
assert(render({...base,status:'no_matches_in_evaluated_dimensions',items:[]}).includes('پیدا نشد'));

/* It is a card of its own, and it says its basis in one short paragraph. */
const explained=render({...base,items:[{major_name:'X',basis:'both',strategy:dim(.82,true),value:dim(.91,true),evidence:{}}]});
assert(explained.includes('class="dh-alt-card"'), 'rendered as a standalone card');
assert(explained.includes('رشته‌های هم‌راستا با پاسخ‌های ارزشی و سبک فکری شما'), 'header names both axes');

/* The heading must match the data: the first result is excluded, so say so. */
const withExcluded=render({...base,items:[{major_name:'X',basis:'both',strategy:dim(.82,true),value:dim(.91,true),evidence:{}}]}, 'عکاسی');
assert(withExcluded.includes('به‌جز «عکاسی»'), 'the heading names the excluded major');
assert(withExcluded.includes('در بالای همین صفحه آمده'), 'it says where that major is instead');
assert(withExcluded.includes('از این فهرست کنار گذاشته شده'), 'the basis explains the exclusion');
const escaped=render({...base,items:[]}, '<img src=x>');
assert(escaped.includes('&lt;img src=x&gt;') && !escaped.includes('<img src=x>'), 'the excluded name is escaped');
const noName=render({...base,items:[]});
assert(!noName.includes('به‌جز'), 'no exclusion clause when no name is passed');
assert(app.includes('svSource.name'), 'the page passes the first result name');
assert(explained.includes('فقط بر پایهٔ ۴۰ پاسخ شما'), 'the card says how many answers it used');
assert(explained.includes('۲۵ موقعیت «آینه» (سبک فکری) و ۱۵ «دوراهی» (ارزش بنیادی)'), 'it names the 25 + 15 split');
assert(explained.includes('جرقه‌ها در این فهرست نقشی ندارند'), 'the exclusion is stated');
assert(explained.includes('با جرقه‌هایت فیلتر نشده‌اند'), 'it says the list is not filtered by sparks');
assert(explained.includes('نمایش امتیازها'), 'scores are one tap away, not in the way');
assert(/<details class="dh-alt-score">/.test(explained), 'scores live in a collapsed details');

/* It appears once per results page, outside the per-result loop. */
const callSites=(app.match(/renderStrategyValueAlternativesHTML\(/g)||[]).length;
assert.strictEqual(callSites,2,'one definition and exactly one call site');
assert(!/matched\.forEach\(\(r, ri\)[\s\S]{0,4000}?renderStrategyValueAlternativesHTML/.test(app),
  'the card is not rendered inside the per-result loop');
assert(app.includes("if (!isBranch && matched.length > 0) {"), 'the card is gated to majors, once');
assert(!app.includes('renderStrategyValueAlternativesHTML(r.strategy_value_alternatives)'),
  'no per-card S/V block remains');

/* and the empty state does not invent rows. */
const emptyBasis=render({...base,status:'no_matches_in_evaluated_dimensions',items:[]});
assert(emptyBasis.includes('dh-alt-card'), 'the card still renders when empty');
assert(!emptyBasis.includes('dh-alt-item'), 'no rows when there is nothing to show');
// The old per-card wiring is gone on purpose; branches keep their own field.
assert(!app.includes('renderStrategyValueAlternativesHTML(r.strategy_value_alternatives)'));
assert(app.includes('alternative_paths: isBranch ?'));
assert(fs.readFileSync('docs/index.html','utf8').includes('&r=288&next-step='));
console.log('PASS S/V results: reasons, scores, unknown/empty/legacy, escaping, coverage, branch isolation');
