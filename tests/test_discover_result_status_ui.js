'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const appSource = fs.readFileSync(path.join(root, 'docs/app.js'), 'utf8');

function extractBetween(source, startText, endText) {
  const start = source.indexOf(startText);
  if (start < 0) throw new Error('Start marker not found: ' + startText);
  const end = source.indexOf(endText, start);
  if (end < 0) throw new Error('End marker not found: ' + endText);
  return source.slice(start, end).trim();
}

async function run() {
  const errorHelper = extractBetween(
    appSource,
    'function journeyAnalysisErrorHTML(',
    '\nfunction classifyDiscoverResponse('
  );
  const assessmentHelpers = extractBetween(
    appSource,
    'function classifyDiscoverResponse(',
    '\n// ==================== توابع تحلیل (جدید/تغییر نام)'
  );
  const retryHelper = extractBetween(
    appSource,
    'async function fetchWithRetry(',
    '\n// ==================== DISPLAY RESULTS'
  );

  const sandbox = {
    progressHTML: () => '<progress></progress>',
    AbortController,
    setTimeout,
    clearTimeout,
    Promise,
    fetch: async () => ({ ok: true, status: 200 })
  };
  vm.createContext(sandbox);
  vm.runInContext([errorHelper, assessmentHelpers, retryHelper].join('\n\n'), sandbox);

  const noMatches = { discovery_result: {
    assessment_status: 'ok_no_matches', recommendations: []
  } };
  assert.equal(sandbox.classifyDiscoverResponse(noMatches, 200), 'ok_no_matches');
  assert.equal(sandbox.isDiscoverOutcomeDisplayable('ok_no_matches'), true);
  const validEmptyMessage = sandbox.discoverEmptyResultMessage('ok_no_matches');
  assert.match(validEmptyMessage, /پیشنهاد مشخصی/);
  assert.doesNotMatch(validEmptyMessage, /استعداد|ضعف|به آستانه|هیچ رشته/);

  const partial = { discovery_result: {
    assessment_status: 'partial_engine_failure', recommendations: [{ major_id: 7 }]
  } };
  assert.equal(sandbox.classifyDiscoverResponse(partial, 200), 'processing_failure',
    'assessment_status must take precedence over an inconsistent HTTP 200');
  assert.equal(sandbox.classifyDiscoverResponse({ discovery_result: { recommendations: [] } }, 500),
    'processing_failure', 'an HTTP 500 without structured status must remain an error');
  const processingHtml = sandbox.journeyAnalysisErrorHTML(
    sandbox.discoverResponseError('processing_failure', 500), 'majors'
  );
  assert.match(processingHtml, /اختلال در پردازش نتیجه/);
  assert.match(processingHtml, /تقصیر شما نیست/);
  assert.match(processingHtml, /تلاش دوباره/);
  assert.doesNotMatch(processingHtml, /هیچ رشته|به آستانه|بدون پیشنهاد/);

  const incompleteInput = { discovery_result: {
    assessment_status: 'incomplete_input', recommendations: []
  } };
  assert.equal(sandbox.classifyDiscoverResponse(incompleteInput, 200), 'incomplete_input');
  assert.equal(sandbox.classifyDiscoverResponse({ discovery_result: {} }, 422), 'incomplete_input');
  const inputHtml = sandbox.journeyAnalysisErrorHTML(
    sandbox.discoverResponseError('incomplete_input', 200), 'majors'
  );
  assert.match(inputHtml, /پاسخ‌ها نیاز به بررسی دارند/);
  assert.match(inputHtml, /بررسی و تکمیل/);
  assert.doesNotMatch(inputHtml, /هیچ رشته|به آستانه|بدون پیشنهاد/);

  const matches = { discovery_result: {
    assessment_status: 'ok_with_matches', recommendations: [{ major_id: 2, fit_score: 43.2 }]
  } };
  assert.equal(sandbox.classifyDiscoverResponse(matches, 200), 'ok_with_matches');
  assert.equal(sandbox.isDiscoverOutcomeDisplayable('ok_with_matches'), true);
  assert.match(appSource, /displayResults\(data, 'majors', res\.status\)/);
  assert.match(appSource, /items = data\.discovery_result\.recommendations/);

  const legacyIncomplete = { discovery_result: {
    assessment_status: 'incomplete', recommendations: [{ major_id: 2, fit_score: 43.2 }]
  } };
  assert.equal(sandbox.classifyDiscoverResponse(legacyIncomplete, 200), 'incomplete_with_matches');
  assert.equal(sandbox.isDiscoverOutcomeDisplayable('incomplete_with_matches'), true);
  assert.match(appSource, /assessmentStatus === 'incomplete' && matched\.length > 0/);
  assert.match(appSource, /پیشنهادهای زیر از ارزیابی‌های قابل‌نمایش هستند/);

  const incompleteEmpty = { discovery_result: {
    assessment_status: 'incomplete', recommendations: []
  } };
  assert.equal(sandbox.classifyDiscoverResponse(incompleteEmpty, 200), 'incomplete_no_matches');
  assert.doesNotMatch(sandbox.discoverEmptyResultMessage('incomplete_no_matches'), /به آستانه|هیچ رشته/);

  const legacyNoMatches = { discovery_result: { recommendations: [] } };
  assert.equal(sandbox.classifyDiscoverResponse(legacyNoMatches, 200), 'ok_no_matches');
  assert.equal(sandbox.isDiscoverOutcomeDisplayable('ok_no_matches'), true);
  assert.match(sandbox.discoverEmptyResultMessage('ok_no_matches'), /با پاسخ‌های فعلی، پیشنهاد مشخصی/);

  const legacyMatches = { discovery_result: { recommendations: [{ major_id: 9 }] } };
  assert.equal(sandbox.classifyDiscoverResponse(legacyMatches, 200), 'ok_with_matches');
  assert.equal(sandbox.isDiscoverOutcomeDisplayable('ok_with_matches'), true);

  const genuinelyUnknown = { discovery_result: {} };
  assert.equal(sandbox.classifyDiscoverResponse(genuinelyUnknown, 200), 'assessment_missing');
  assert.equal(sandbox.isDiscoverOutcomeDisplayable('assessment_missing'), false);
  const missingHtml = sandbox.journeyAnalysisErrorHTML(
    sandbox.discoverResponseError('assessment_missing', 200), 'majors'
  );
  assert.match(missingHtml, /وضعیت نتیجه مشخص نیست/);
  assert.doesNotMatch(missingHtml, /با پاسخ‌های فعلی، پیشنهاد مشخصی/);

  // The discover caller captures the structured body on non-2xx responses;
  // the branch caller retains the old three-argument behavior.
  assert.match(appSource, /buildJourneyAnalysisRequest\(payload\), 3, true/);
  assert.match(appSource, /fetchWithRetry\(API_BASE \+ '\/api\/v2\/darkhorse\/branch-discovery', buildJourneyAnalysisRequest\(payload\)\)/);
  let thrown;
  sandbox.fetch = async () => ({
    ok: false,
    status: 422,
    json: async () => incompleteInput
  });
  try {
    await sandbox.fetchWithRetry('/api/v2/darkhorse/discover', {}, 1, true);
  } catch (error) { thrown = error; }
  assert.equal(thrown && thrown.status, 422);
  assert.equal(thrown && thrown.responseData.discovery_result.assessment_status, 'incomplete_input');

  console.log('Discover assessment-status UI contract: PASS');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
