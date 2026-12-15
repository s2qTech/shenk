package io.s2qtech.shenk.model

import java.time.Instant
import java.time.LocalDate
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class CoachProposalTest {
    private val date = LocalDate.parse("2099-01-01")
    private fun record(entity: String, id: String, data: String) =
        SharedRecord.create(entity, id, Json.parseToJsonElement(data).jsonObject)
    private val routine = record("routine_templates", "r1", """
        {"id":"r1","title":"恢复拉伸 · 调整版","version":"1","lifecycle":"published",
        "trainingType":"recovery","scene":"recovery","role":"recovery","timerVisible":true,
        "calendarVisible":true,"countsTowardTraining":true,"steps":[
        {"stepId":"calf","name":"小腿拉伸","durationSeconds":60,"futureField":"preserve",
        "execution":{"mode":"bilateral_hold","prepareSeconds":8,"sideSeconds":30,"switchSeconds":6}},
        {"stepId":"walk","name":"走动","durationSeconds":50,"execution":{"mode":"simple"}}]}
    """)
    private val request = CoachRequest("先走动，再拉伸，每侧二十秒", "r1")
    private fun reply(ctx: CoachContext, items: String, omit: String = "[]"): CoachResult.Draft {
        val response = Json.parseToJsonElement("""{"kind":"proposal","reason":"request","items":$items,"omit":$omit}""")
        return coachResult(ctx, response.jsonObject, "coach_" + ctx.jobKey("a","b","c"), Instant.EPOCH) as CoachResult.Draft
    }

    @Test fun reorderPreservesExecutionAndDoesNotModifyAnExistingRoutine() {
        val ctx = buildCoachContext(listOf(routine), request, date)
        assertFalse("preserve" in ctx.snapshot.toString())
        val draft = reply(ctx, """[{"source":2},{"source":1,"seconds":20},{"name":"原地踏步","seconds":16}]""")
        val result = draft.patch.getValue("routineTemplates").jsonArray.single().jsonObject
        assertNotEquals("r1", result.text("id"))
        assertEquals("恢复拉伸 · 调整版", result.text("title"))
        assertEquals("recovery", result.text("scene"))
        assertEquals("recovery", result.text("role"))
        assertEquals("2", result.text("estimatedMinutes"))
        val steps = result.getValue("steps").jsonArray
        assertEquals("walk", steps.first().jsonObject.text("stepId"))
        assertEquals("simple", steps.last().jsonObject.getValue("execution").jsonObject.text("mode"))
        val changed = steps[1].jsonObject
        assertEquals("preserve", changed.text("futureField"))
        assertEquals(20, changed.stepSeconds())
        assertEquals("40", changed.text("durationSeconds"))
        assertEquals("6", changed.getValue("execution").jsonObject.text("switchSeconds"))
        assertEquals(30, routine.data.getValue("steps").jsonArray.first().jsonObject.stepSeconds())
    }

    @Test fun omissionsMustBeExplicitAndCannotChangeRoleOrSilentlyDuplicateSteps() {
        val ctx = buildCoachContext(listOf(routine), request, date)
        for (invalid in listOf(
            """[{"source":1}]""", """[{"source":1},{"source":1},{"source":2}]""",
            """[{"source":2,"role":"main"},{"source":1}]""", """[{"source":2},{"source":1,"seconds":0}]""",
            """[{"source":1},{"source":2}]""", """[{"source":3},{"source":1}]"""
        )) assertTrue(runCatching { reply(ctx, invalid) }.isFailure)
        assertTrue(reply(ctx, """[{"source":1}]""", "[2]").removed.single().contains("走动"))
    }

    @Test fun changeSetsAndRepsWithoutChangingTimerOrScene() {
        val ctx = buildCoachContext(listOf(routine), CoachRequest("把第一个动作的提示改成两组八次", "r1"), date)
        assertEquals("recovery", ctx.snapshot.getValue("routine").jsonObject.text("scene"))
        val draft = reply(ctx, """[{"source":1,"sets":2,"reps":8},{"source":2}]""")
        assertTrue("2 组 × 8 次" in draft.after.first())
        assertTrue("每侧 30 秒" in draft.after.first())
        assertTrue("总时长仍为" in draft.explanation)
        assertTrue(runCatching { reply(ctx, """[{"source":1,"sets":2},{"source":2}]""") }.isFailure)
    }

    @Test fun contextDoesNotIncludeNotesHistoryOrAssumeAMissingPainReportIsNormal() {
        val entries = listOf(
            record("status_checkins", "a", """{"date":"2098-12-31","notes":"private"}"""),
            record("status_checkins", "b", """{"date":"2099-01-01","pain":[]}"""),
            record("daily_reviews", "c", """{"date":"2099-01-01","conclusion":"private"}"""),
            record("training_logs", "d", """{"date":"2098-12-01","status":"private"}""")
        )
        val ctx = buildCoachContext(entries, CoachRequest("每周步行三次"), date)
        assertFalse("private" in ctx.snapshot.toString())
        val rows = ctx.snapshot.getValue("context").jsonObject.getValue("checkins").jsonArray
        assertFalse("pain" in rows.first().jsonObject)
        assertEquals("无不适", rows.last().jsonObject.text("pain"))
        assertNotEquals(ctx.jobKey("a","b","c"), ctx.jobKey("a","b","other"))
        assertTrue(runCatching { buildCoachContext(entries, CoachRequest("a".repeat(301)), date) }.isFailure)
    }

    @Test fun anUndoInvalidatesOldDraftAndAllowsFreshIdForTheSameRequest() {
        val req = CoachRequest("每周步行三次")
        val old = buildCoachContext(emptyList(), req, date)
        val change = record("plan_import_batches", "b", """{"id":"b","generatedBy":"shenk_coach_v1","status":"undone"}""")
        val fresh = buildCoachContext(listOf(change), req, date)
        assertEquals(old.snapshot, fresh.snapshot)
        val items = """[{"metric":"每周步行","target":3,"unit":"次"}]"""
        val patch = reply(old, items).patch
        assertNotEquals(patch.text("patchId"), reply(fresh, items).patch.text("patchId"))
        val bad = patch.toString().replace("\"target\":3", "\"target\":false")
        assertFalse(CoachPlanPatchEngine.preview(bad, emptyList()).valid)
    }
}
