package io.s2qtech.shenk

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.unit.dp
import androidx.activity.compose.setContent
import androidx.test.ext.junit.runners.AndroidJUnit4
import io.s2qtech.shenk.model.RoutineScene
import io.s2qtech.shenk.model.CheckinKind
import io.s2qtech.shenk.model.EffectiveStatusResolver
import io.s2qtech.shenk.model.GuidanceSource
import io.s2qtech.shenk.model.SharedEntityOwner
import io.s2qtech.shenk.model.SharedRecord
import io.s2qtech.shenk.model.StatusCheckin
import io.s2qtech.shenk.model.TodayGuidance
import io.s2qtech.shenk.model.decodeRoutineTemplate
import io.s2qtech.shenk.sync.DailyReview
import io.s2qtech.shenk.sync.DailyReviewState
import io.s2qtech.shenk.sync.RoutineLibrary
import io.s2qtech.shenk.sync.TodayRecords
import io.s2qtech.shenk.timer.TimerEngineState
import io.s2qtech.shenk.timer.RuntimePart
import io.s2qtech.shenk.timer.RuntimeStep
import io.s2qtech.shenk.timer.TimerSnapshot
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import org.junit.Rule
import org.junit.Test
import org.junit.Assert.assertTrue
import org.junit.Assert.assertEquals
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MainActivityTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    @Test
    fun completedCoachReviewWithShortConclusionRendersWithoutInvalidPadding() {
        val review = DailyReview(
            id = "review-test",
            date = "2026-08-28",
            version = 1,
            status = "completed",
            conclusion = "今天恢复良好。",
            assessment = "训练执行稳定。",
            actions = listOf("保持当前节奏"),
            evidence = listOf("晨起状态完整"),
            cautions = emptyList(),
            localSuggestion = null,
            inputDigest = "test",
            provider = "deepseek",
            model = "deepseek-v4-flash",
            generatedAt = "2026-08-28T12:00:00Z",
        )

        composeRule.activity.setContent {
            ShenkTheme {
                CoachReviewSection(
                    state = DailyReviewState(review = review),
                    hasConfirmedDayRecord = true,
                    onOpen = {},
                )
            }
        }

        composeRule.onNodeWithText("今天恢复良好。").assertIsDisplayed()
        composeRule.onNodeWithText("查看完整简评").assertIsDisplayed()
    }

    @Test
    fun confirmedDayOffersReviewWithoutWaitingForAnotherRecord() {
        var opened = false
        composeRule.activity.setContent {
            ShenkTheme {
                CoachReviewSection(
                    state = DailyReviewState(),
                    hasConfirmedDayRecord = true,
                    onOpen = { opened = true },
                )
            }
        }

        composeRule.onNodeWithText("今天的记录已就绪").assertIsDisplayed()
        composeRule.onAllNodesWithText("等待今天的记录").assertCountEquals(0)
        composeRule.onNodeWithText("生成今日简评").assertIsDisplayed().performClick()
        composeRule.runOnIdle { assertTrue(opened) }
    }

    @Test
    fun emptyDayDoesNotOfferDailyReviewGeneration() {
        composeRule.activity.setContent {
            ShenkTheme {
                CoachReviewSection(
                    state = DailyReviewState(),
                    hasConfirmedDayRecord = false,
                    onOpen = {},
                )
            }
        }

        composeRule.onNodeWithText("等待今天的记录").assertIsDisplayed()
        composeRule.onAllNodesWithText("今天的记录已就绪").assertCountEquals(0)
        composeRule.onNodeWithText("请先确认今天的训练、休息或跳过情况，再生成简评。身体状态或测量不能代替今日情况。")
            .assertIsDisplayed()
        composeRule.onAllNodesWithText("生成今日简评").assertCountEquals(0)
    }

    @Test
    fun todayOpensOfflineAndMorningWorkspaceIsReachable() {
        composeRule.onNodeWithTag("today-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("cloud-setup-prompt").assertIsDisplayed()
        composeRule.onNodeWithText("身体状态").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithTag("body-status-card").assertIsDisplayed()
        composeRule.onNodeWithTag("morning-status-values").assertIsDisplayed()
        composeRule.onNodeWithTag("morning-action").performClick()
        composeRule.onNodeWithText("今天身体怎么样？").assertIsDisplayed()
        composeRule.onNodeWithText("保存晨起状态").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun firstVisitOffersTheCoachBeforeThereIsARoutine() {
        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithTag("today-coach-plan").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("today-coach-plan").assertIsDisplayed().performClick()
        composeRule.onNodeWithTag("coach-input").assertIsDisplayed()
        composeRule.onNodeWithTag("coach-generate").assertIsNotEnabled()
    }

    @Test
    fun fallbackSuggestionWithoutRoutineOpensDirectRecordInsteadOfTimer() {
        composeRule.onNodeWithTag("today-screen").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithTag("today-open-training").fetchSemanticsNodes().isEmpty())
        composeRule.onNodeWithTag("today-record-day").assertIsDisplayed().performClick()
        composeRule.onNodeWithText("记录今日情况").assertIsDisplayed()
    }

    @Test
    fun calendarIsReachableByGestureAndTodayAnchorAppearsOnlyWhenNeeded() {
        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeRight() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("calendar-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-month").assertIsDisplayed()
        composeRule.onNodeWithTag("month-day-${java.time.LocalDate.now()}").assertIsSelected()
        composeRule.onNodeWithTag("calendar-switch").performClick()
        composeRule.onNodeWithTag("calendar-agenda").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithTag("calendar-return-today").fetchSemanticsNodes().isEmpty())

        composeRule.onNodeWithTag("calendar-agenda").performScrollToIndex(0)
        val firstMonth = java.time.YearMonth.now().minusMonths(6)
        composeRule.onNodeWithText("${firstMonth.year}年${firstMonth.monthValue}月").assertIsDisplayed()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithTag("calendar-return-today").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("calendar-return-today").assertIsDisplayed().performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithTag("calendar-return-today").fetchSemanticsNodes().isEmpty()
        }

        composeRule.activityRule.scenario.onActivity { activity ->
            activity.onBackPressedDispatcher.onBackPressed()
        }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("today-screen").assertIsDisplayed()
    }

    @Test
    fun systemBackCollapsesCalendarToToday() {
        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeRight() }
        composeRule.onNodeWithTag("calendar-screen").assertIsDisplayed()

        composeRule.activityRule.scenario.onActivity { activity ->
            activity.onBackPressedDispatcher.onBackPressed()
        }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("today-screen").assertIsDisplayed()
    }

    @Test
    fun systemBackCollapsesTrainingToToday() {
        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeLeft() }
        composeRule.onNodeWithTag("training-screen").assertIsDisplayed()

        composeRule.activityRule.scenario.onActivity { activity ->
            activity.onBackPressedDispatcher.onBackPressed()
        }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("today-screen").assertIsDisplayed()
    }

    @Test
    fun completedDayKeepsBodyFactsVisibleWithoutEditActions() {
        val morning = StatusCheckin(
            id = "morning-test",
            date = "2026-09-10",
            kind = CheckinKind.MORNING,
            observedAt = "2026-09-10T07:00:00+08:00",
            sleepDurationMinutes = 326,
            energy = 3,
            fatigue = 3,
            pain = emptyList(),
        )
        val preWorkout = StatusCheckin(
            id = "pre-workout-test",
            date = "2026-09-10",
            kind = CheckinKind.PRE_WORKOUT,
            observedAt = "2026-09-10T20:00:00+08:00",
            baseCheckinId = morning.id,
            energy = 4,
        )
        val records = TodayRecords(
            date = morning.date,
            morning = morning,
            preWorkout = preWorkout,
            metric = null,
            latestMetric = null,
            effectiveStatus = EffectiveStatusResolver.resolve(morning, preWorkout),
            guidance = TodayGuidance(
                source = GuidanceSource.ACTUAL,
                title = "室内有氧",
                trainingType = "indoor_aerobic",
            ),
        )

        composeRule.activity.setContent {
            ShenkTheme {
                MorningStatusSection(records = records, onMorning = {}, onPreWorkout = {})
            }
        }

        composeRule.onNodeWithTag("body-status-card").assertIsDisplayed()
        composeRule.onNodeWithText("训练前状态").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithTag("morning-action").fetchSemanticsNodes().isEmpty())
        assertTrue(composeRule.onAllNodesWithTag("pre-workout-action").fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun fastSceneReturnSettlesAtHomeBeforeASeparateGestureReturnsToToday() {
        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeLeft() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("training-screen").assertIsDisplayed()

        composeRule.onNodeWithTag("scene-walk").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("scene-walk").assertIsSelected()

        composeRule.onNodeWithTag("training-scene-pager").performTouchInput { swipeRight() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("training-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("scene-home").assertIsSelected()

        composeRule.onNodeWithTag("training-scene-pager").performTouchInput { swipeRight() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("today-screen").assertIsDisplayed()
    }

    @Test
    fun trainingScenesSwipeWithTabsAndHomeBoundaryReturnsToToday() {
        val library = RoutineLibrary(
            byScene = RoutineScene.entries.associateWith { scene ->
                listOf(testRoutine("scene-${scene.name.lowercase()}", "${scene.displayName}方案", scene))
            },
            rejectedCount = 0,
        )
        var returnedToToday = false
        composeRule.activity.setContent {
            ShenkTheme {
                RoutineLibraryScreen(
                    library = library,
                    pending = emptyList(),
                    preferredScene = RoutineScene.HOME,
                    notice = null,
                    onSelect = {},
                    onPending = {},
                    onIgnorePending = {},
                    onDeleteRoutine = {},
                    onReturnToToday = { returnedToToday = true },
                )
            }
        }

        composeRule.onNodeWithTag("scene-home").assertIsSelected()
        composeRule.onNodeWithTag("routine-scene-home").assertIsDisplayed()
        composeRule.onNodeWithTag("training-scene-pager").performTouchInput { swipeLeft() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("scene-walk").assertIsSelected()
        composeRule.onNodeWithTag("routine-scene-walk").assertIsDisplayed()

        composeRule.onNodeWithTag("training-scene-pager").performTouchInput { swipeRight() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("scene-home").assertIsSelected()
        composeRule.onNodeWithTag("training-scene-pager").performTouchInput { swipeRight() }
        composeRule.waitForIdle()
        composeRule.runOnIdle { assertTrue(returnedToToday) }
    }

    @Test
    fun allPrimaryPagesStayComposedAtBothPagerEdgesAfterWarmup() {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithTag("calendar-screen").fetchSemanticsNodes().isNotEmpty() &&
                composeRule.onAllNodesWithTag("training-screen").fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeLeft() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("training-screen").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithTag("calendar-screen").fetchSemanticsNodes().isNotEmpty())

        // The library opens its first nonempty scene, which can be recovery in offline fixtures.
        composeRule.onNodeWithTag("scene-home").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("scene-home").assertIsSelected()
        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeRight() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("today-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeRight() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("calendar-screen").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithTag("training-screen").fetchSemanticsNodes().isNotEmpty())
    }

    @Test
    fun allPrimaryPageSlotsExistWhenStartupGateOpens() {
        assertTrue(composeRule.onAllNodesWithTag("primary-page-slot-0").fetchSemanticsNodes().isNotEmpty())
        assertTrue(composeRule.onAllNodesWithTag("primary-page-slot-1").fetchSemanticsNodes().isNotEmpty())
        assertTrue(composeRule.onAllNodesWithTag("primary-page-slot-2").fetchSemanticsNodes().isNotEmpty())
    }

    @Test
    fun trainingSceneSwitcherStaysInLowerThumbZone() {
        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeLeft() }
        composeRule.onNodeWithTag("training-screen").assertIsDisplayed()
        val screenBounds = composeRule.onNodeWithTag("training-screen").getUnclippedBoundsInRoot()
        val dockBounds = composeRule.onNodeWithTag("training-scene-dock").getUnclippedBoundsInRoot()

        assertTrue((dockBounds.top + dockBounds.bottom) > (screenBounds.top + screenBounds.bottom))
        RoutineScene.entries.forEach { scene ->
            composeRule.onNodeWithTag("scene-${scene.name.lowercase()}").assertIsDisplayed()
        }
        val sceneHeights = RoutineScene.entries.map { scene ->
            val bounds = composeRule.onNodeWithTag("scene-${scene.name.lowercase()}")
                .getUnclippedBoundsInRoot()
            bounds.bottom - bounds.top
        }
        sceneHeights.forEach { height ->
            assertEquals(sceneHeights.first().value, height.value, 0.5f)
            assertTrue(height.value >= 48f)
        }
    }

    @Test
    fun todaySecondaryDestinationsUseTheSameLowerThumbZone() {
        val screenBounds = composeRule.onNodeWithTag("today-screen").getUnclippedBoundsInRoot()
        val dockBounds = composeRule.onNodeWithTag("today-destination-bar").getUnclippedBoundsInRoot()

        assertTrue((dockBounds.top + dockBounds.bottom) > (screenBounds.top + screenBounds.bottom))
        val dataBounds = composeRule.onNodeWithTag("today-open-data").getUnclippedBoundsInRoot()
        val planningBounds = composeRule.onNodeWithTag("today-open-planning").getUnclippedBoundsInRoot()
        val dataHeight = dataBounds.bottom - dataBounds.top
        val planningHeight = planningBounds.bottom - planningBounds.top
        assertEquals(dataHeight.value, planningHeight.value, 0.5f)
        assertTrue(dataHeight.value >= 48f)
        assertTrue(planningHeight.value >= 48f)
    }

    @Test
    fun cloudConnectionIsDiscoverableFromToday() {
        composeRule.onNodeWithTag("cloud-setup-prompt").assertIsDisplayed()
        composeRule.onNodeWithTag("cloud-connect-action").performClick()
        composeRule.onNodeWithTag("migration-code-input").assertIsDisplayed()
        composeRule.onNodeWithTag("connect-cloud-data").assertIsDisplayed()
        composeRule.onNodeWithTag("migration-code-input").performTextInput("invalid migration code!")
        composeRule.onNodeWithTag("connect-cloud-data").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithTag("cloud-connection-error").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("cloud-connection-error").assertIsDisplayed()
        composeRule.onNodeWithTag("today-screen").assertIsDisplayed()
    }

    @Test
    fun planCollaborationIsReachableFromToday() {
        composeRule.onNodeWithTag("today-destination-bar").assertIsDisplayed()
        // The modal has a separate Compose root. Measure the activity before opening it.
        val rootBounds = composeRule.onRoot().getUnclippedBoundsInRoot()
        composeRule.onNodeWithTag("today-open-planning").assertIsDisplayed().performClick()
        val sheetBounds = composeRule.onNodeWithTag("shenk-sheet-content").getUnclippedBoundsInRoot()
        val rootHeight = rootBounds.bottom - rootBounds.top
        val sheetHeight = sheetBounds.bottom - sheetBounds.top
        assertTrue(sheetHeight <= rootHeight * (2f / 3f) + 1.dp)
        composeRule.onNodeWithTag("planning-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("coach-input").assertIsDisplayed()
        composeRule.onNodeWithTag("coach-generate").assertIsNotEnabled()
        composeRule.onNodeWithTag("open-plan-feedback").assertDoesNotExist()
        composeRule.onNodeWithTag("open-plan-import").assertDoesNotExist()
        composeRule.onNodeWithTag("plan-patch-input").assertDoesNotExist()
        composeRule.onNodeWithTag("coach-input").performTextInput("帮我安排明天的训练")
        composeRule.onNodeWithTag("coach-generate").assertIsEnabled()
        composeRule.onNodeWithText("教练设置").assertIsDisplayed().performClick()
        composeRule.waitUntil(5000) { composeRule.onAllNodesWithText("鼓励").fetchSemanticsNodes().isNotEmpty() }
        composeRule.onNodeWithText("鼓励").performClick()
        composeRule.onNodeWithText("详细讲解").performClick()
        composeRule.onNodeWithText("返回对话").performClick()
        composeRule.onNodeWithText("帮我安排明天的训练").assertExists()
    }

    @Test
    fun progressShortcutOpensTheEditorAndWaitsForConfirmation() {
        composeRule.onNodeWithTag("today-open-data").performClick()
        composeRule.onNodeWithText("记录一次进展").performScrollTo().performClick()
        composeRule.onNodeWithTag("coach-progress-confirm").assertIsNotEnabled()
        composeRule.onNodeWithTag("coach-progress-text").performTextInput("今天上到三楼只歇了一次")
        composeRule.onNodeWithTag("coach-progress-confirm").assertIsEnabled()
        composeRule.onNodeWithText("取消").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("coach-progress-text").assertDoesNotExist()
        composeRule.onNodeWithText("今天上到三楼只歇了一次").assertDoesNotExist()
    }

    @Test
    fun dataHasOneFixedNativeEntryOnToday() {
        composeRule.onNodeWithTag("today-destination-bar").assertIsDisplayed()
        composeRule.onNodeWithTag("today-open-data").assertIsDisplayed().performClick()
        composeRule.onNodeWithTag("data-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("shenk-sheet-drag-handle", useUnmergedTree = true).assertIsDisplayed()
        composeRule.onNodeWithTag("week-chart").assertIsDisplayed()
        composeRule.onNodeWithTag("open-body-trends").assertIsDisplayed().performClick()
        composeRule.onNodeWithTag("data-metric-weight").assertIsDisplayed()
        composeRule.onNodeWithTag("data-metric-body_fat").assertIsDisplayed().performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("data-metric-body_fat").assertIsSelected()
        composeRule.onNodeWithTag("data-metric-pager").performTouchInput { swipeLeft() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("data-metric-muscle").assertIsSelected()
        composeRule.onNodeWithTag("data-screen").assertIsDisplayed()
        composeRule.onNodeWithTag("body-metric-chart-muscle").assertIsDisplayed()
        val screenBottom = composeRule.onNodeWithTag("shenk-sheet-content").getUnclippedBoundsInRoot().bottom
        val chartBottom = composeRule.onNodeWithTag("body-metric-chart-muscle").getUnclippedBoundsInRoot().bottom
        assertTrue(chartBottom <= screenBottom)
        composeRule.onNodeWithTag("data-metric-pager").performTouchInput { swipeDown() }
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithTag("data-screen").fetchSemanticsNodes().isEmpty()
        }
    }

    @Test
    fun settingsAndPlanningUseTheSameSecondaryActionAnatomy() {
        composeRule.onNodeWithTag("today-open-settings").assertIsDisplayed().performClick()
        composeRule.onNodeWithTag("settings-reminders").assertIsDisplayed()
        composeRule.onNodeWithTag("settings-ai").assertIsDisplayed()
        composeRule.onNodeWithTag("settings-backup").assertIsDisplayed()
    }

    @Test
    fun landscapeTimerKeepsUpcomingActionWithTheLeftTaskColumn() {
        val snapshot = TimerSnapshot(
            state = TimerEngineState.RUNNING,
            steps = listOf(
                RuntimeStep(
                    runtimeIndex = 0,
                    logicalIndex = 0,
                    sourceStepId = "current",
                    name = "原地慢走",
                    phase = null,
                    seconds = 120,
                    part = RuntimePart.ACTION,
                    speechText = "原地慢走",
                    cues = listOf("小步轻落地，手臂自然摆。", "身体慢慢热起来，不追出汗。"),
                    warnings = listOf("不要高抬腿。", "小腿不适时更要轻。"),
                    breath = "自然呼吸，能轻松说话。",
                ),
                RuntimeStep(
                    runtimeIndex = 1,
                    logicalIndex = 1,
                    sourceStepId = "next",
                    name = "肩膀绕圈",
                    phase = null,
                    seconds = 50,
                    part = RuntimePart.ACTION,
                    speechText = "肩膀绕圈",
                    cues = emptyList(),
                    warnings = emptyList(),
                    breath = null,
                ),
            ),
            currentStepRemainingMillis = 95_000,
        )
        composeRule.activity.setContent {
            ShenkTheme {
                LandscapeActiveTimerScreen(
                    snapshot = snapshot,
                    progress = 0.2f,
                    step = snapshot.currentStep,
                    nextLogicalStep = snapshot.nextLogicalStep(),
                    voiceNotice = null,
                    onPause = {},
                    onPrevious = {},
                    onNext = {},
                    onStop = {},
                    onFinish = {},
                )
            }
        }
        val hero = composeRule.onNodeWithTag("timer-hero").getUnclippedBoundsInRoot()
        val upcoming = composeRule.onNodeWithTag("timer-next-action").getUnclippedBoundsInRoot()
        val details = composeRule.onNodeWithTag("timer-details").getUnclippedBoundsInRoot()
        assertTrue(upcoming.left < details.left)
        assertTrue(upcoming.right <= details.left)
        assertEquals(hero.left.value, upcoming.left.value, 1f)
    }

    @Test
    fun cloudCoachPatchDoesNotEnterPhaseOneClipboardInbox() {
        val app = composeRule.activity.application as ShenkApplication
        runBlocking {
            app.localFirstRepository.persistAndEnqueue(
                SharedRecord.create(
                    entity = "coach_plan_patches",
                    id = "synthetic-pending-patch",
                    data = buildJsonObject {
                        put("id", JsonPrimitive("synthetic-pending-patch"))
                        put("runId", JsonPrimitive("synthetic-run"))
                        put("status", JsonPrimitive("pending"))
                        put("receivedAt", JsonPrimitive("2100-01-01T00:00:00Z"))
                        put("snapshotDigest", JsonPrimitive("synthetic-digest"))
                        put("patch", Json.parseToJsonElement(validPendingPatch()))
                    },
                    contractVersion = "2.0",
                ),
                SharedEntityOwner.PLANNING_EXCHANGE,
            )
        }

        composeRule.onNodeWithTag("today-open-planning").performClick()
        composeRule.onNodeWithTag("coach-input").assertIsDisplayed()
        composeRule.onNodeWithTag("plan-patch-input").assertDoesNotExist()
        assertTrue(
            composeRule.onAllNodesWithTag("pending-plan-synthetic-pending-patch")
                .fetchSemanticsNodes()
                .isEmpty(),
        )
        assertTrue(runBlocking { app.localFirstRepository.get("daily_plan_items", "synthetic-plan") } == null)
    }

    @Test
    fun cachedRoutineOpensNativePreviewWithoutNetwork() {
        val app = composeRule.activity.application as ShenkApplication
        runBlocking {
            app.localFirstRepository.persistAndEnqueue(
                SharedRecord.create(
                    entity = "routine_templates",
                    id = "synthetic-native-timer",
                    data = buildJsonObject {
                        put("id", JsonPrimitive("synthetic-native-timer"))
                        put("title", JsonPrimitive("离线恢复流程"))
                        put("version", JsonPrimitive("1"))
                        put("trainingType", JsonPrimitive("recovery"))
                        put("scene", JsonPrimitive("recovery"))
                        put("role", JsonPrimitive("recovery"))
                        put("lifecycle", JsonPrimitive("published"))
                        put("timerVisible", JsonPrimitive(true))
                        put("calendarVisible", JsonPrimitive(true))
                        put("countsTowardTraining", JsonPrimitive(true))
                        put("steps", buildJsonArray {
                            add(buildJsonObject {
                                put("stepId", JsonPrimitive("slow-march"))
                                put("name", JsonPrimitive("原地慢走"))
                                put("durationSeconds", JsonPrimitive(60))
                            })
                        })
                    },
                    contractVersion = "2.0",
                ),
                SharedEntityOwner.PLANNING,
            )
        }

        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeLeft() }
        composeRule.onNodeWithTag("training-screen").assertIsDisplayed()
        composeRule.waitUntil(timeoutMillis = 10_000) {
            composeRule.onAllNodesWithTag("routine-synthetic-native-timer")
                .fetchSemanticsNodes()
                .isNotEmpty()
        }
        val routineActions = composeRule.onNodeWithTag("routine-synthetic-native-timer")
            .fetchSemanticsNode()
            .config[SemanticsActions.CustomActions]
        assertTrue(routineActions.any { it.label == "删除离线恢复流程" })
        composeRule.onNodeWithTag("routine-synthetic-native-timer")
            .performTouchInput { longClick() }
        composeRule.onNodeWithText("删除“离线恢复流程”？").assertIsDisplayed()
        composeRule.onNodeWithText("取消").performClick()
        val routine = runBlocking {
            app.routineLibraryRepository.observeLibrary().first().routines
                .single { it.id == "synthetic-native-timer" }
        }
        composeRule.runOnIdle {
            app.nativeTimerCoordinator.select(routine)
        }
        composeRule.waitUntil(timeoutMillis = 5_000) {
            app.nativeTimerCoordinator.snapshot.value.state == TimerEngineState.PREVIEW
        }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("timer-preview-back").assertIsDisplayed()
        composeRule.onNodeWithTag("timer-start").assertIsDisplayed()
        composeRule.onNodeWithText("原地慢走").assertExists()
        composeRule.onNodeWithText("返回训练").assertDoesNotExist()

        composeRule.onNodeWithTag("primary-pager").performTouchInput { swipeRight() }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("timer-start").assertIsDisplayed()

        composeRule.activityRule.scenario.onActivity { activity ->
            activity.onBackPressedDispatcher.onBackPressed()
        }
        composeRule.waitUntil(timeoutMillis = 5_000) {
            app.nativeTimerCoordinator.snapshot.value.state == TimerEngineState.IDLE
        }
        composeRule.onNodeWithTag("training-screen").assertIsDisplayed()

        composeRule.activityRule.scenario.onActivity { activity ->
            activity.onBackPressedDispatcher.onBackPressed()
        }
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("today-screen").assertIsDisplayed()
    }

    private fun validPendingPatch() = """
        {
          "schema":"coach_plan_patch",
          "contractVersion":"2.0",
          "effectiveFrom":"2100-01-01",
          "reason":"云端待确认测试",
          "dailyPlanItems":[{
            "id":"synthetic-plan",
            "date":"2100-01-01",
            "title":"普通走",
            "trainingType":"easy_walk",
            "estimatedMinutes":35,
            "status":"planned"
          }]
        }
    """.trimIndent()

    private fun testRoutine(id: String, title: String, scene: RoutineScene) = decodeRoutineTemplate(
        SharedRecord.create(
            entity = "routine_templates",
            id = id,
            data = buildJsonObject {
                put("id", JsonPrimitive(id))
                put("title", JsonPrimitive(title))
                put("version", JsonPrimitive("1"))
                put("trainingType", JsonPrimitive("strength"))
                put("scene", JsonPrimitive(scene.name.lowercase()))
                put("role", JsonPrimitive("main"))
                put("lifecycle", JsonPrimitive("published"))
                put("estimatedMinutes", JsonPrimitive(12))
                put("timerVisible", JsonPrimitive(true))
                put("calendarVisible", JsonPrimitive(true))
                put("countsTowardTraining", JsonPrimitive(true))
                put("steps", buildJsonArray {
                    add(buildJsonObject {
                        put("stepId", JsonPrimitive("$id-step"))
                        put("name", JsonPrimitive("测试动作"))
                        put("durationSeconds", JsonPrimitive(60))
                    })
                })
            },
            contractVersion = "2.0",
        ),
    ).routine ?: error("测试方案必须有效")
}
