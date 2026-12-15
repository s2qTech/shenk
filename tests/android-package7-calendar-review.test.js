const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('calendar observes and opens the review for the selected date', () => {
  const calendar = read('android-app/app/src/main/java/io/s2qtech/shenk/CalendarScreen.kt');

  assert.match(calendar, /dailyReviewRepository\.observe\(date\)/);
  assert.match(calendar, /DailyReviewSheet\(\s*date = date,/);
  assert.match(calendar, /canReview = !date\.isAfter\(today\) && details\?\.actualLogs\?\.isNotEmpty\(\) == true/);
});

test('daily review entry requires a confirmed day record on Today and Calendar', () => {
  const calendar = read('android-app/app/src/main/java/io/s2qtech/shenk/CalendarScreen.kt');
  const today = read('android-app/app/src/main/java/io/s2qtech/shenk/TodayScreen.kt');
  const sheet = read('android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewSheet.kt');

  assert.match(calendar, /details\?\.actualLogs\?\.isNotEmpty\(\) == true/);
  assert.match(today, /hasConfirmedDayRecord = records\?\.guidance\?\.source == GuidanceSource\.ACTUAL/);
  assert.match(today, /if \(hasConfirmedDayRecord\) \{[\s\S]{0,220}label = "生成今日简评"/);
  assert.match(sheet, /else if \(!hasConfirmedDayRecord\)/);
  assert.match(sheet, /确认当天的训练、休息或跳过后，才能生成简评/);
});

test('calendar day overview gives guidance, body metrics, and review separate semantic cards', () => {
  const calendar = read('android-app/app/src/main/java/io/s2qtech/shenk/CalendarScreen.kt');
  const repository = read('android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CalendarRecordRepository.kt');

  assert.match(calendar, /GuidanceSummary\(/);
  assert.match(calendar, /details\.bodyMetrics\.forEach \{ metric -> DailyMetricValue\(metric\) \}/);
  assert.match(repository, /records\.observeActive\("body_metrics"\)/);
  assert.match(repository, /val bodyMetrics: List<DailyMetric>/);
  assert.doesNotMatch(calendar, /details\.actualLogs\.forEachIndexed/);
  assert.match(calendar, /if \(canEdit && details\.actualLogs\.isEmpty\(\)\)/);
  assert.match(calendar, /CalendarReviewSummary\(/);
  assert.match(calendar, /private fun DayDetailCard/);
  assert.match(calendar, /if \(details\.bodyMetrics\.isNotEmpty\(\)\) \{[\s\S]{0,120}DayDetailCard/);
  assert.match(calendar, /Text\(\s*review\.conclusion,/);
  assert.doesNotMatch(calendar, /review\.actions\.take\(1\)/);
  assert.doesNotMatch(calendar, /review\.conclusion,[\s\S]{0,200}maxLines/);
});

test('daily review sheet is date aware and supports returning to date details', () => {
  const sheet = read('android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewSheet.kt');

  assert.match(sheet, /val isToday = date == LocalDate\.now\(\)/);
  assert.match(sheet, /val reviewLabel = if \(isToday\) "今日简评" else "当日简评"/);
  assert.match(sheet, /onBack: \(\(\) -> Unit\)\? = null/);
  assert.match(sheet, /Text\("返回日期详情"\)/);
  assert.match(sheet, /Text\(reviewLabel, style = MaterialTheme\.typography\.headlineLarge/);
  assert.match(sheet, /ReviewTextSection\(title = "复盘分析"/);
  assert.match(sheet, /title = "接下来怎么做"/);
  assert.match(sheet, /title = "需要留意"/);
  assert.match(sheet, /title = "判断依据"/);
  assert.match(sheet, /humanizeDailyReviewEvidence\(it\)/);
  assert.match(sheet, /复盘当天执行，指出问题并给出后续修正/);
});

test('a completed daily review keeps replacement progress and retry available', () => {
  const sheet = read('android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewSheet.kt');
  const today = read('android-app/app/src/main/java/io/s2qtech/shenk/TodayScreen.kt');
  const store = read('android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/LocalStore.kt');

  assert.match(sheet, /if \(generating\)/);
  assert.match(sheet, /"PENDING", "RUNNING", "AWAITING_SERVER"/);
  assert.match(today, /"PENDING", "RUNNING", "AWAITING_SERVER"/);
  assert.match(store, /state IN \('PENDING', 'RETRY', 'AWAITING_SERVER'\)/);
  assert.match(sheet, /else if \(state\.jobState == "RETRY"\)/);
  assert.match(sheet, /else if \(state\.jobState == "FAILED"\)/);
  assert.match(sheet, /dailyReviewAllowsManualRetry\(jobState: String\?\): Boolean = jobState == "FAILED"/);
  assert.match(sheet, /else if \(!providerReady\)/);
  assert.match(sheet, /重新生成简评/);
  assert.match(sheet, /daily-review-day-unrecorded/);
});

test('package 7 contract documents historical review behavior', () => {
  const packageDoc = read('docs/android-package7-daily-review.md');

  assert.match(packageDoc, /Historical generation always uses the normalized 14-day snapshot ending on the selected date/);
  assert.match(packageDoc, /future dates cannot generate reviews/);
  assert.match(packageDoc, /independent of the training-log correction window/);
  assert.match(packageDoc, /complete conclusion/);
  assert.match(packageDoc, /must not phrase an already completed day as pre-training guidance/);
});

test('daily review snapshots version retrospective review policy', () => {
  const repository = read('android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DailyReviewRepository.kt');

  assert.match(repository, /put\("reviewPolicyVersion", JsonPrimitive\(3\)\)/);
});

test('ECS routes daily reviews and coach proposals through the encrypted queue and its executor', () => {
  const main = read('server/src/main.ts');
  const queue = read('server/src/review-queue.ts');
  const executor = read('server/src/executor.ts');

  assert.match(main, /queueEnabled \? queueHandler\(worker, new ReviewQueue\(/);
  assert.match(queue, /path === "\/api\/ai\/daily-review"/);
  assert.match(queue, /path === "\/api\/ai\/coach-proposals"/);
  assert.match(queue, /queue\.boundary\.assertAiReviewRole/);
  assert.match(queue, /sealDailyReviewPayload\(this\.env, id, body\)/);
  assert.match(executor, /await queue\.processOne\(\)/);
});

test('daily review generation is long-running, idempotent, and bounds transport and retries the same job after uncertain failure', () => {
  const repository = read('android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DailyReviewRepository.kt');
  const androidWorker = read('android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewWork.kt');
  const application = read('android-app/app/src/main/java/io/s2qtech/shenk/ShenkApplication.kt');
  // Only the legacy Worker binding uses this template. ECS has no Wrangler configuration.
  const wrangler = read('wrangler.toml.example');
  const worker = read('cloudflare/worker.js');
  const sheet = read('android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewSheet.kt');
  const today = read('android-app/app/src/main/java/io/s2qtech/shenk/TodayScreen.kt');

  assert.match(repository, /\.readTimeout\(30, TimeUnit\.SECONDS\)/);
  assert.match(repository, /"AWAITING_SERVER"/);
  assert.match(androidWorker, /ExistingWorkPolicy\.APPEND_OR_REPLACE/);
  assert.match(application, /policy = ExistingWorkPolicy\.KEEP/);
  assert.match(worker, /42_066/);
  assert.match(worker, /reasoningEffort: "high"/);
  assert.match(worker, /8192/);
  assert.match(worker, /DAILY_REVIEW_GENERATION_TIMEOUT_MS = 5 \* 60 \* 1000/);
  assert.match(worker, /remainingDailyReviewTime\(deadline\)/);
  assert.match(worker, /class DailyReviewWorkflow extends WorkflowEntrypoint/);
  assert.match(worker, /sealDailyReviewPayload/);
  assert.match(worker, /AI_JOB_ENCRYPTION_KEY/);
  assert.match(worker, /DAILY_REVIEW_WORKFLOW\.create/);
  assert.match(wrangler, /binding = "DAILY_REVIEW_WORKFLOW"/);
  assert.match(worker, /ai_daily_review_jobs/);
  assert.match(worker, /isRepairableDailyReviewError/);
  assert.match(worker, /"ai_provider_timeout"/);
  assert.match(sheet, /"generation_timeout", "ai_provider_timeout"/);
  assert.match(sheet, /"ai_provider_job_expired", "ai_provider_job_abandoned"/);
  assert.match(today, /dailyReviewFailureMessage\(/);
});
