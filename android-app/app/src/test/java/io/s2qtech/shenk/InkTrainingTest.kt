package io.s2qtech.shenk

import io.s2qtech.shenk.model.*
import io.s2qtech.shenk.timer.expandRoutine
import java.time.LocalDate
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class InkTrainingTest {
    private val date = LocalDate.of(2026, 12, 29)
    private fun step(id: String, phase: String?, seconds: Int, execution: StepExecution = StepExecution()) =
        RoutineStep(id, id, phase, seconds, null, emptyList(), emptyList(), null, null, execution,
            buildJsonObject { put("movementId", id) })

    private fun routine(vararg steps: RoutineStep) = RoutineTemplate("test", "训练安排", "1", "strength",
        RoutineScene.HOME, RoutineRole.MAIN, RoutineLifecycle.PUBLISHED, 90, true, true, true,
        steps.toList(), JsonObject(emptyMap()))

    @Test fun phaseTimesUseTheClockAndRetainLogicalSteps() {
        val plan = routine(step("march", "warm-up", 60), step("squat", "main", 40),
            step("calf", "work", 40, StepExecution(ExecutionMode.BILATERAL_HOLD, 10, 20, 10)),
            step("stretch", "cooldown", 20))
        val phases = plan.inkOverview()
        assertEquals("3 个阶段", phases.scopeLabel())
        assertEquals(listOf("热身", "主练", "放松"), phases.map { it.title })
        assertEquals(listOf(60, 100, 20), phases.map { it.seconds })
        assertEquals(listOf("march", "squat", "stretch"), phases.map { it.symbol })
        assertEquals(4, phases.sumOf { it.steps.size })
        assertEquals(expandRoutine(plan).sumOf { it.seconds }, phases.sumOf { it.seconds })
        assertEquals("3 分钟", inkDuration(phases.sumOf { it.seconds }))
    }

    @Test fun customStepsAndNonconsecutivePhasesStayDistinct() {
        val plan = routine(step("a", null, 5), step("b", null, 18), step("c", "main", 30),
            step("d", "rest", 15), step("e", "main", 21))
        val phases = plan.inkOverview()
        assertEquals("5 个环节", phases.scopeLabel())
        assertEquals(listOf("a", "b", "主练", "休息", "主练"), phases.map { it.title })
        assertNull(phases.first().symbol)
        assertNull(typeSymbol("未分类"))
        assertEquals("全身协调", inkPhaseLabel("全身协调"))
        assertEquals("有氧", inkPhaseLabel("indoor-cardio"))
    }

    @Test fun onlyOnePhaseShowsIndividualActionsIncludingTheSideChange() {
        val plan = routine(step("a", "main", 31, StepExecution(ExecutionMode.BILATERAL_REPS, switchSeconds = 4)),
            step("b", "main", 40, StepExecution(ExecutionMode.ALTERNATING, prepareSeconds = 8)))
        assertEquals(1, plan.inkPhases().size)
        assertEquals("2 个环节", plan.inkPhases().scopeLabel())
        assertEquals(listOf(34, 48), plan.inkOverview().map { it.seconds })
        assertEquals("1 分 22 秒", inkDuration(plan.inkPhases().first().seconds))
    }

    @Test fun actualFeedbackKeepsMissingValuesMissing() {
        val log = TrainingLog("a", date.toString(), "strength", "completed", "manual", durationSec = 375)
        assertEquals("已记到今天的日历", log.feedbackLabel())
        assertEquals("合适", log.copy(subjectiveResult = "合适").feedbackLabel())
        assertEquals("体感强度 6/10", log.copy(perceivedEffort = 6).feedbackLabel())
        assertEquals("吃力 · 体感强度 8/10", log.copy(subjectiveResult = "吃力", perceivedEffort = 8).feedbackLabel())
        assertEquals("6 分 15 秒", inkDuration(requireNotNull(log.durationSec)))
    }

    @Test fun weeklyTotalsCountConfirmedWorkoutsAndDistinguishMissingTime() {
        val log = TrainingLog("a", date.toString(), "strength", "completed", "manual", durationSec = 900)
        val day = InkDayTotal(date, listOf(log, log.copy(id = "b", durationSec = null),
            log.copy(id = "c", durationSec = 0, status = "modified_by_user"),
            log.copy(id = "d", type = "rest", status = "rested"),
            log.copy(id = "e", status = "skipped"), log.copy(id = "f", calendarVisible = false),
            log.copy(id = "g", countsTowardTraining = false)))
        assertEquals(3, day.count)
        assertEquals(2, day.timed)
        assertEquals(900L, day.seconds)
        assertEquals("15", day.caption)
        assertEquals("1 次", InkDayTotal(date, listOf(log.copy(durationSec = null))).caption)
        assertEquals("<0.1", InkDayTotal(date, listOf(log.copy(durationSec = 2))).caption)
        assertEquals("", InkDayTotal(date, emptyList()).caption)
    }

    @Test fun newGoalsNeverInheritEarlierEstimates() {
        val estimate = GoalOutlook("current", "按原频率训练", date.plusDays(7))
        fun mark(i: Int, ago: Long, outlook: GoalOutlook?) = GoalMilestone(
            "milestone_" + i.toString().padStart(32, '0'), "这次练完有余力", date.minusDays(ago), null, outlook)
        val marks = listOf(mark(1, 8, null), mark(2, 6, estimate), mark(3, 1, null),
            mark(4, 0, estimate.copy(goalRef = "earlier")), mark(5, -1, estimate))
        val start = date.minusDays(7).toString()
        assertEquals(listOf(marks[1], marks[2]), marks.forCurrentGoal("current", start, date))
        assertEquals(emptyList<GoalMilestone>(), marks.forCurrentGoal(null, null, date))
    }
}
