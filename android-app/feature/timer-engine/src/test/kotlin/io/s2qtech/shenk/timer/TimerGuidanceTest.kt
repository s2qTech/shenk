package io.s2qtech.shenk.timer

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TimerGuidanceTest {
    private val action = RuntimeStep(0, 0, "one", "靠墙静蹲", "力量", 60, RuntimePart.ACTION,
        speechText = "靠墙静蹲", cues = listOf("仅作文字"), warnings = emptyList(), breath = null, movementId = "wallsit")
    private val next = action.copy(runtimeIndex = 1, logicalIndex = 1, name = "臀桥", movementId = "bridge")
    private val start = TimerSnapshot(state = TimerEngineState.RUNNING, steps = listOf(action, next), currentStepRemainingMillis = 60000)
    private val idle = TimerSnapshot()
    private fun cue(before: TimerSnapshot, after: TimerSnapshot, mode: GuidanceMode = GuidanceMode.COACH) =
        timerGuidance(before, after, mode)?.key

    @Test fun speaksOnlyAtRealTransitions() {
        val keys = mutableListOf<String>()
        var old = idle
        for (ms in 60000L downTo 0L step 250L) {
            val now = start.copy(currentStepRemainingMillis = ms)
            cue(old, now)?.let(keys::add)
            old = now
        }
        assertEquals(listOf("guide_wallsit", "half", "next_bridge"), keys)
        assertEquals("finish", cue(old, old.copy(state = TimerEngineState.COMPLETED)))
        assertNull(cue(start, start.copy(state = TimerEngineState.STOPPED)))
    }

    @Test fun pausesAndDelayedTicksDoNotPlayStaleReminders() {
        val paused = start.copy(state = TimerEngineState.PAUSED, currentStepRemainingMillis = 16000L)
        assertNull(cue(start, paused))
        assertEquals("resume", cue(paused, paused.copy(state = TimerEngineState.RUNNING)))
        assertNull(cue(start, start.copy(currentStepRemainingMillis = 1500L)))
        assertNull(cue(start, start))
        assertNull(cue(idle, start, GuidanceMode.OFF))
        assertEquals("name_wallsit", cue(idle, start, GuidanceMode.SHORT))
        assertNull(cue(start, start.copy(currentStepRemainingMillis = 6000L), GuidanceMode.SHORT))
    }

    @Test fun shortAndBilateralCuesFitTheirOwnStage() {
        val stages = listOf(
            action.copy(part = RuntimePart.PREPARE, seconds = 4),
            action.copy(part = RuntimePart.SIDE, side = "左侧", seconds = 20),
            action.copy(part = RuntimePart.SWITCH, side = "右侧", seconds = 2),
            action.copy(part = RuntimePart.SIDE, side = "右侧", seconds = 20),
            next.copy(phase = "休息", seconds = 4),
        )
        val keys = stages.indices.map { i ->
            cue(idle, start.copy(steps = stages, currentStepIndex = i, currentStepRemainingMillis = stages[i].seconds * 1000L))
        }
        assertEquals(listOf("next_wallsit", "left", "change", "right", "rest"), keys)
        assertEquals("go", cue(idle, start.copy(currentStepRemainingMillis = 1600)))
        assertNull(cue(idle, start.copy(currentStepRemainingMillis = 400)))
    }

    @Test fun unknownStepOnlyUsesLocalTitle() {
        val custom = start.copy(steps = listOf(action.copy(movementId = null, name = "自定义练习")))
        assertEquals(SpokenCue("", "自定义练习"), timerGuidance(idle, custom, GuidanceMode.COACH))
    }
}
