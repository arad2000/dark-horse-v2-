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

/* The heading promises "except the majors on this page" — so the filter must
   remove EVERY major shown on the page, not only the first one. */
const threeRows=[1,2,3].map(i=>({major_id:i,major_name:'M'+i,basis:'both',strategy:dim(.82,true),value:dim(.91,true),evidence:{}}));
const onPage=[{major_id:1,name:'M1'},{major_id:2,name:'M2'}];
const filtered=render({...base,items:threeRows}, onPage);
assert(filtered.includes('به‌جز رشته‌های همین صفحه'), 'heading states the exclusion');
assert(/<h4>[^<]*به‌جز رشته‌های همین صفحه<\/h4>/.test(filtered), 'the exclusion is in the heading itself, not only the basis');
assert(filtered.includes('رشته‌هایی که پیش‌تر در همین صفحه آمده‌اند اینجا تکرار نمی‌شوند'), 'the basis repeats the rule');
assert(!filtered.includes('>M1<'), 'the first displayed major is not repeated');
assert(!filtered.includes('>M2<'), 'the second displayed major is not repeated either');
assert(filtered.includes('>M3<'), 'the next major that is not on the page is shown');
assert(/\d رشته از این فهرست کنار گذاشته شد/.test(filtered), 'the card says how many were dropped');

/* ID matching must work on its own: a row whose name differs from the display
   name (renamed catalog entry) is still the same major on the page. */
const byIdOnly=render({...base,items:[{major_id:7,major_name:'نام دیگر',basis:'both',strategy:dim(.8,true),value:dim(.8,true),evidence:{}}]},[{major_id:7,name:'نام صفحه'}]);
assert(!byIdOnly.includes('>نام دیگر<'), 'a major on the page is filtered by id even when the names differ');
assert(byIdOnly.includes('رشتهٔ دیگری بالاتر از ۷۰٪ پیدا نشد'), 'and the card says so');

// Name is a backstop for records that carry no id.
const byName=render({...base,items:[{major_name:'عکاسی',basis:'both',strategy:dim(.8,true),value:dim(.8,true),evidence:{}}]},[{name:'عکاسی'}]);
assert(!byName.includes('>عکاسی<'), 'matches by name too');
assert(byName.includes('رشتهٔ دیگری بالاتر از ۷۰٪ پیدا نشد'), 'empty after filtering says so in those words');

// Cap stays at three even when more are available.
const seven=[...Array(7)].map((_,i)=>({major_id:100+i,major_name:'K'+i,basis:'both',strategy:dim(.8,true),value:dim(.8,true),evidence:{}}));
const capped=render({...base,items:seven},[{major_id:1,name:'X'}]);
assert.strictEqual((capped.match(/class="dh-alt-item"/g)||[]).length,3,'at most three rows');
assert(capped.includes('K2')&&!capped.includes('K3'),'the three are the next ones in order');

// Escaping still holds, and no "except" clause is invented when nothing is passed.
const escaped=render({...base,items:[{major_name:'<img src=x>',basis:'both',strategy:dim(.8,true),value:dim(.8,true),evidence:{}}]});
assert(escaped.includes('&lt;img src=x&gt;') && !escaped.includes('<img src=x>'), 'row names are escaped');
assert(app.includes('renderStrategyValueAlternativesHTML(svSource.strategy_value_alternatives, shownMajors)'),
  'the page passes every displayed major, not just the first');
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
assert(fs.readFileSync('docs/index.html','utf8').includes('&r=289&next-step='));
console.log('PASS S/V results: reasons, scores, unknown/empty/legacy, escaping, coverage, branch isolation');
