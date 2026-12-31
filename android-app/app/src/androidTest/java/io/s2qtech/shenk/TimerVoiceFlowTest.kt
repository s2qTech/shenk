package io.s2qtech.shenk

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import io.s2qtech.shenk.model.SharedEntityOwner
import io.s2qtech.shenk.model.SharedRecord
import io.s2qtech.shenk.timer.GuidanceMode
import io.s2qtech.shenk.timer.TimerEngineState
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TimerVoiceFlowTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test
    fun previewListenPauseAndFinish() {
        val app = compose.activity.application as ShenkApplication
        val routine = Json.parseToJsonElement("""
            {"id":"fixture-guided","title":"核心与力量","version":"1","trainingType":"strength","scene":"home","role":"main",
             "lifecycle":"published","timerVisible":true,"calendarVisible":true,"countsTowardTraining":true,
             "steps":[{"stepId":"first","movementId":"wallpush","name":"墙面俯卧撑","durationSeconds":60,"cues":["双手贴墙，屈肘慢慢靠近。"]},
                      {"stepId":"second","movementId":"wallsit","name":"靠墙静蹲","durationSeconds":60}]}
        """).jsonObject
        runBlocking {
            app.localFirstRepository.persistAndEnqueue(
                SharedRecord.create(entity = "routine_templates", id = "fixture-guided", data = routine, contractVersion = "2.0"),
                SharedEntityOwner.PLANNING,
            )
        }
        val timer = app.nativeTimerCoordinator
        compose.onNodeWithTag("primary-pager").performTouchInput { swipeLeft() }
        compose.onNodeWithTag("scene-home").performClick()
        compose.waitUntil(10000) { compose.onAllNodesWithTag("routine-fixture-guided").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("routine-fixture-guided").performClick()
        compose.onNodeWithTag("voice-COACH").performClick()
        compose.onNodeWithTag("timer-voice-preview").performClick()
        compose.onNodeWithTag("voice-SHORT").performClick()
        assertEquals(GuidanceMode.SHORT, app.timerVoice.mode.value)
        compose.onNodeWithTag("timer-start").performClick()
        compose.waitUntil(10000) { timer.snapshot.value.state == TimerEngineState.RUNNING }
        val id = timer.snapshot.value.request?.sessionId
        compose.onNodeWithTag("timer-figure-wallpush").assertIsDisplayed()
        compose.onNodeWithTag("demonstrate-wallpush").performClick()
        compose.waitUntil(5000) { timer.snapshot.value.state == TimerEngineState.PAUSED }
        compose.onNodeWithTag("motion-stage-1").performScrollTo().performClick()
        compose.onNodeWithContentDescription("播放").assertExists()
        compose.onNodeWithContentDescription("返回").performClick()
        assertEquals(TimerEngineState.PAUSED, timer.snapshot.value.state)
        compose.onNodeWithText("继续").performClick()
        compose.onNodeWithTag("timer-sound").performClick()
        assertEquals(GuidanceMode.OFF, app.timerVoice.mode.value)
        compose.onNodeWithText("暂停").performClick()
        compose.onNodeWithContentDescription("下一个动作").performClick()
        compose.onNodeWithTag("timer-figure-wallsit").assertIsDisplayed()
        compose.onNodeWithTag("timer-figure-wallpush").assertDoesNotExist()
        assertEquals(TimerEngineState.PAUSED, timer.snapshot.value.state)
        compose.onNodeWithText("继续").performClick()
        compose.onNodeWithTag("timer-sound").performClick()
        assertEquals(GuidanceMode.SHORT, app.timerVoice.mode.value)
        compose.onNodeWithContentDescription("结束训练").performClick()
        compose.onNodeWithText("保持暂停").performClick()
        compose.onNodeWithText("继续").assertIsDisplayed()
        compose.onNodeWithContentDescription("结束训练").performClick()
        compose.onNodeWithText("结束并查看").performClick()
        compose.waitUntil(10000) { compose.onAllNodesWithTag("post-workout-save").fetchSemanticsNodes().isNotEmpty() }
        assertEquals(id, timer.terminalFact()?.id)
        assertEquals("stopped", timer.terminalFact()?.completion)
        assertTrue(app.assets.openFd("timer-voice/guide_wallpush.mp3").use { it.length } > 1024)
        compose.onNodeWithText("总用时").assertIsDisplayed()
        compose.onNodeWithText("完成动作").assertDoesNotExist()
        compose.onNodeWithTag("post-workout-save").assertIsDisplayed()
        compose.onNodeWithText("稍后补充").assertIsDisplayed().performClick()
        compose.waitUntil(8000) { timer.snapshot.value.state == TimerEngineState.IDLE }
        compose.runOnIdle { app.timerVoice.change(GuidanceMode.COACH) }
    }
}
