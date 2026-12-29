package io.s2qtech.shenk.model

import java.time.Instant
import java.time.LocalDate
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class CoachProposalTest {
    private val date = LocalDate.parse("2099-01-01")

    @Test fun solHighAndDatedMeasurementsKeepWindowAndExcludePrivateFields() {
        val rows = (0..9).map { n ->
            record("body_metrics", "m$n", """{"id":"m$n","date":"${date.minusDays(n.toLong())}","waistCm":${80+n},"note":"private"}""")
        } + listOf(-1L, 56L).map { d ->
            record("body_metrics", "outside$d", """{"id":"outside$d","date":"${date.minusDays(d)}","waistCm":100}""")
        }
        val request = CoachRequest("这段时间怎么样？", dialog = true, solHigh = true)
        val input = buildCoachContext(rows, request, date).snapshot
        val facts = input.getValue("coaching").jsonObject
        assertEquals(JsonPrimitive(true), facts["solHigh"])
        assertEquals(JsonArray(emptyList()), facts.getValue("archive").jsonObject["pending"])
        val outdated = buildCoachContext(rows.dropLast(1), request, date)
        assertEquals(input, outdated.snapshot)
        assertNotEquals(buildCoachContext(rows, request, date).baseline, outdated.baseline)
        val pending = buildCoachContext(rows, request.copy(pending = setOf("body_metrics")), date)
        assertEquals(JsonArray(listOf(JsonPrimitive("body_metrics"))),
            pending.snapshot.getValue("coaching").jsonObject.getValue("archive").jsonObject["pending"])
        assertFalse("autoRoute" in facts || "private" in input.toString())
        val astra = request.copy(solHigh = false, astraHigh = true)
        val current = buildCoachContext(rows, astra, date).snapshot.getValue("coaching").jsonObject
        assertEquals(JsonPrimitive(true), current["astraHigh"])
        assertEquals(facts["archive"], current["archive"])
        assertFalse("solHigh" in current || "autoRoute" in current)
        assertTrue(runCatching { buildCoachContext(rows, astra.copy(solHigh = true), date) }.isFailure)
        val trend = facts.getValue("measurements").jsonObject.getValue("waistCm").jsonObject
        assertEquals(10, trend.getValue("count").jsonPrimitive.int)
        val samples = trend.getValue("samples").jsonArray
        assertEquals(listOf(89,86,85,84,83,82,81,80), samples.map { it.jsonObject.getValue("value").jsonPrimitive.double.toInt() })
        assertEquals(date.toString(), samples.last().jsonObject.text("date"))
        assertTrue(runCatching { buildCoachContext(rows, request.copy(autoRoute = true), date) }.isFailure)
    }

    @Test fun confirmedGoalAndMilestonesSurviveAnEmptyThreadAndAnotherMonth() {
        val wish = "不喘粗气地爬四层楼，进门就能说话"
        val existing = record("goal_sets", "g", """{"id":"g","lifecycle":"published","effectiveFrom":"2098-12-01",
            "version":"v1","goals":[{"metric":"每周步行","target":3,"unit":"次","extra":"retained"}]}""")
        val now = Instant.parse("2099-01-01T10:00:00Z")
        val draft = previewLifeGoal(listOf(existing), wish, date, now)
        val data = draft.patch.getValue("goalSets").jsonArray.single().jsonObject
        assertEquals("retained", data.getValue("goals").jsonArray[0].jsonObject.text("extra"))
        val saved = SharedRecord.create("goal_sets", data.text("id")!!, data, contractVersion = "2.0")
        val nodes = (1..7).map { i ->
            val id = "milestone_" + i.toString().padStart(32, '0')
            record("goal_milestones", id, """{"id":"$id","summary":"第${i}次走到三楼","confirmedOn":"2099-01-0$i"}""")
        }
        val later = date.plusMonths(1)
        val all = listOf(existing, saved) + nodes.reversed()
        val request = CoachRequest("还差什么？", dialog = true, autoRoute = true)
        val input = buildCoachContext(all, request, later).snapshot
        val facts = input.getValue("coaching").jsonObject
        assertEquals(wish, input.getValue("goals").jsonArray.last().jsonObject.text("target"))
        assertEquals(date.toString(), facts.text("goalSince"))
        assertEquals(JsonPrimitive(true), facts["autoRoute"])
        assertTrue(facts.getValue("thread").jsonArray.isEmpty() && facts.getValue("memory").jsonArray.isEmpty())
        assertEquals(listOf(1,5,6,7).map { "第${it}次走到三楼" }, facts.getValue("milestones").jsonArray.map { it.jsonObject.text("summary") })
        assertEquals(7, goalMilestones(all).size)
        assertFalse(input.toString().contains("milestone_"))
        assertFalse(buildCoachContext(all, request.copy(autoRoute = false), later).snapshot.toString().contains("autoRoute"))
        val next = previewLifeGoal(all, "一口气上五楼", later, now)
        assertEquals(2, next.patch.getValue("goalSets").jsonArray.single().jsonObject.getValue("goals").jsonArray.size)
        assertTrue(runCatching { previewLifeGoal(all, "密钥不应该被保留", date, now) }.isFailure)
        assertTrue(runCatching { previewLifeGoal(all, "跑".repeat(49), date, now) }.isFailure)
    }
    @Test fun forecastSurvivesNewSessionAndNeverBecomesAnAchievementOrAPlan() {
        val id = "milestone_" + "b".repeat(32)
        val g = record("goal_sets","walk_v1","""{"goals":[{"metric":"生活目标","target":"走完六公里"}],"lifecycle":"published","effectiveFrom":"2098-12-01"}""")
        val fact = record("goal_milestones",id,"""{"summary":"连续走完三公里","confirmedOn":"2098-12-27",
            "outlook":{"goalRef":"walk_v1","reviewOn":"2099-01-01","condition":"次日恢复良好","earliest":"2099-02-01","latest":"2099-02-20"}}""")
        val recent = record("training_logs","walk","""{"date":"2098-12-31","status":"completed","distanceKm":3.75,"perceivedEffort":4,"private":"不发送"}""")
        val req = CoachRequest("昨天没停", dialog = true, astraHigh = true)
        val ctx = buildCoachContext(listOf(g,fact,recent),req,date)
        val learning = ctx.snapshot.getValue("coaching").jsonObject
        val prior = learning.getValue("followUp").jsonObject.getValue("previous").jsonObject
        assertEquals("2099-02-01",prior.text("earliest"))
        assertFalse("walk_v1" in learning.toString())
        assertFalse("不发送" in ctx.snapshot.toString())
        assertFalse("outlook" in learning.getValue("milestones").toString())
        assertTrue("3.75" in ctx.snapshot.toString())
        val next = buildCoachContext(listOf(fact,recent),req,date)
        assertFalse("previous" in next.snapshot.getValue("coaching").jsonObject.getValue("followUp").jsonObject)
        val legacy = buildCoachContext(listOf(g,fact,recent),req.copy(astraHigh=false),date)
        assertFalse("followUp" in legacy.snapshot.toString())
        assertFalse("distanceKm" in legacy.snapshot.toString())
        val o = """{"summary":"走了3.75公里","condition":"下次核实恢复","reviewOn":"2099-01-08"}"""
        fun parse(c: CoachContext, estimate: String) = coachResult(c, Json.parseToJsonElement(
            """{"kind":"advice","text":"昨天走完感觉怎么样？","outlook":$estimate}""").jsonObject, "coach_"+"1".repeat(64),Instant.EPOCH) as CoachResult.Advice
        val candidate = requireNotNull(parse(ctx,o).outlook)
        assertEquals("walk_v1",candidate.outlook.goalRef)
        assertNull(candidate.outlook.earliest)
        assertTrue(runCatching { parse(legacy,o) }.isFailure)
        assertTrue(runCatching { parse(ctx,o.replace("2099-01-08","2098-01-08")) }.isFailure)
        assertTrue(runCatching { parse(ctx,o.replace("}", ""","latest":"2099-02-01"}""")) }.isFailure)
    }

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

    @Test fun localCatalogConnectsAdviceNewStepsAndCalendarWithoutGuessingVariants() {
        assertEquals(63, MovementLibrary.all.distinctBy { it.id }.size)
        assertEquals(40, MovementLibrary.all.count { it.animated })
        assertTrue(MovementLibrary.renderer.contains("createRenderer"))
        assertNull(MovementLibrary.resolve("上斜俯卧撑"))
        assertNull(MovementLibrary.resolve("俯卧撑", "unknown"))
        assertEquals("wallpush", MovementLibrary.resolve("贴墙俯卧撑")?.id)
        val selected = buildCoachContext(listOf(routine), request.copy(dialog = true), date)
        val draft = reply(selected, """[{"source":1},{"source":2},{"name":"墙面俯卧撑","seconds":20}]""")
        assertEquals(listOf("wallpush"), draft.demonstrations.last())
        assertTrue(draft.patch.toString().contains("\"movementId\":\"wallpush\""))
        val ctx = buildCoachContext(emptyList(), CoachRequest("调整安排", dialog = true), date)
        fun parse(s: String) = coachResult(ctx, Json.parseToJsonElement(s).jsonObject, "coach_" + ctx.jobKey("a","b","c"), Instant.EPOCH)
        val advice = parse("""{"kind":"advice","text":"看一看靠墙静蹲","movements":["靠墙静蹲"]}""") as CoachResult.Advice
        assertEquals(listOf("wallsit"), advice.movementIds)
        val calendar = parse("""{"kind":"schedule","reason":"request","days":[{"date":"$date","trainingType":"strength","minutes":12,"intensity":2,"movements":["靠墙静蹲"]}]}""") as CoachResult.Draft
        assertEquals(listOf("wallsit"), MovementLibrary.savedIds(calendar.patch.getValue("dailyPlanItems").jsonArray.single().jsonObject))
        assertTrue(runCatching { parse("""{"kind":"advice","text":"测试","movements":["任意动作"]}""") }.isFailure)
    }

    @Test fun draftLeadIsTransientAndNegotiatedOnlyForConversation() {
        val ctx = buildCoachContext(emptyList(), CoachRequest("每周散步两次", dialog = true), date)
        assertEquals(JsonPrimitive(true), ctx.snapshot.getValue("coaching").jsonObject["explainDraft"])
        val lead = "先给周末留出空档，工作日挑两天。"
        val job = "coach_" + ctx.jobKey("a","b","c")
        for (raw in listOf(
            """{"kind":"proposal","reason":"request","items":[{"metric":"每周散步","target":2,"unit":"次"}],"omit":[]}""",
            """{"kind":"schedule","reason":"request","days":[{"date":"$date","trainingType":"rest","minutes":0,"intensity":1}]}"""
        )) {
            val reply = Json.parseToJsonElement(raw).jsonObject
            fun parse(value: JsonElement) = coachResult(ctx, JsonObject(reply + ("lead" to value)), job, Instant.EPOCH)
            val old = coachResult(ctx, reply, job, Instant.EPOCH) as CoachResult.Draft
            val draft = parse(JsonPrimitive(lead)) as CoachResult.Draft
            assertEquals(lead, draft.lead)
            assertEquals(old.patch, draft.patch)
            assertEquals(old.explanation, draft.explanation)
            assertFalse(draft.patch.toString().contains(lead))
            listOf(JsonNull, JsonPrimitive(1), JsonPrimitive(" "), JsonPrimitive("<img>"), JsonPrimitive("a".repeat(121)))
                .forEach { assertTrue(runCatching { parse(it) }.isFailure) }
        }
        val advice = Json.parseToJsonElement("""{"kind":"advice","text":"可以","lead":"无关内容"}""").jsonObject
        assertTrue(runCatching { coachResult(ctx, advice, job, Instant.EPOCH) }.isFailure)
    }

    @Test fun learningUsesEightWindowsAndTrimsConversationsWithoutInventingFacts() {
        fun entry(day: Long, state: String, seconds: String = "null") =
            record("training_logs", "entry$day", """{"date":"${date.minusDays(day)}","status":"$state","durationSec":$seconds,"notes":"private"}""")
        val all = listOf(entry(55,"modified_by_user","500"), entry(56,"completed","1000"), entry(7,"skipped"),
            entry(3,"short_version"), entry(1,"rested"), entry(0,"completed","600"))
        val turns = (0..4).map { CoachTurn("轮次$it", "a".repeat(300)) }
        val request = CoachRequest("换一种试试", dialog = true, thread = turns)
        val ctx = buildCoachContext(all, request, date)
        val learning = ctx.snapshot.getValue("coaching").jsonObject
        assertFalse(learning.toString().contains("private"))
        val weeks = learning.getValue("weeks").jsonArray
        assertEquals(3, weeks.size)
        assertEquals("500", weeks.first().jsonObject.text("seconds"))
        assertEquals("1", weeks[1].jsonObject.text("skipped"))
        assertEquals("0", weeks[1].jsonObject.text("sessions"))
        assertEquals("2", weeks.last().jsonObject.text("sessions"))
        assertEquals("1", weeks.last().jsonObject.text("timed"))
        assertEquals("1", weeks.last().jsonObject.text("short"))
        val thread = learning.getValue("thread").jsonArray
        assertEquals(3, thread.size)
        assertEquals("轮次2", thread.first().jsonObject.text("user"))
        assertEquals(220, thread.last().jsonObject.text("coach")!!.length)
        assertTrue(buildCoachContext(all, request.copy(thread = emptyList()), date)
            .snapshot.getValue("coaching").jsonObject.getValue("thread").jsonArray.isEmpty())
    }

    @Test fun suggestedMemoryStaysIndependentOfTheCurrentPlanAndRejectsUnrecognizedFields() {
        val previous = CoachNote("access", "家里可以用墙")
        val saved = SharedRecord.create("coach_memories", "memory_access", previous.confirmed(date))
        val ctx = buildCoachContext(listOf(saved), CoachRequest("以后还有椅子", dialog = true), date)
        fun parse(note: String) = coachResult(ctx,
            Json.parseToJsonElement("""{"kind":"advice","text":"可以用稳固的椅子。","note":$note}""").jsonObject,
            "coach_" + "c".repeat(64), Instant.EPOCH) as CoachResult.Advice
        val answer = parse("""{"slot":"access","summary":"家里有墙和椅子"}""")
        assertEquals(previous, answer.previous?.note)
        assertEquals("家里有墙和椅子", answer.note?.summary)
        assertFalse(ctx.snapshot.toString().contains("家里有墙和椅子"))
        assertThrows(IllegalArgumentException::class.java) { parse("""{"slot":"access","summary":"更改","token":"unsafe"}""") }
        assertThrows(IllegalArgumentException::class.java) { parse("""{"slot":"log","summary":"已完成"}""") }
        assertThrows(IllegalArgumentException::class.java) { parse("""{"slot":"rhythm","summary":"每周六","reviewOn":"2098-10-10"}""") }
    }

    @Test fun compareCurrentPlanAndExecutionEvenWhenCalendarShowsActualInsteadOfThePlan() {
        val monday = date.minusDays(date.dayOfWeek.value + 6L)
        fun d(i: Int) = monday.plusDays(i.toLong())
        fun log(i: Int, id: String, status: String, extra: String = "") = record("training_logs", id,
            """{"date":"${d(i)}","type":"easy_walk","status":"$status"$extra}""")
        val items = (0..3).map { i -> record("daily_plan_items","plan_$i",
            """{"date":"${d(i)}","trainingType":"strength","estimatedMinutes":20}""") }
        val facts = items + listOf(
            record("plan_adjustments","shift","""{"date":"$monday","targetDailyPlanItemId":"plan_0",
                "toSnapshot":{"trainingType":"easy_walk","estimatedMinutes":10}}"""),
            log(0,"short","short_version",""","durationSec":300,"perceivedEffort":3,"distanceKm":0.47"""),
            log(0,"second","completed",""","durationSec":600,"perceivedEffort":5"""),
            log(1,"other","modified_by_user"),log(2,"off","skipped",""","durationSec":5800"""),
            log(4,"more","completed",""","durationSec":60"""),
            record("timer_sessions","watch","""{"date":"${d(3)}","actualSeconds":2040,"completion":"completed"}"""),
            log(3,"extra","completed",""","countsTowardTraining":false,"durationSec":9000"""),
            log(15,"future","completed"),log(-60,"too-old","completed")
        )
        val req = CoachRequest("上周忙得团团转。",dialog=true,astraHigh=true)
        val snapshot = buildCoachContext(facts,req,date).snapshot.getValue("coaching").jsonObject
        assertEquals(JsonPrimitive(2),snapshot["dialogueVersion"])
        assertFalse(buildCoachContext(facts,req,date).snapshot.toString().contains("9000"))
        val week = snapshot.getValue("weeklyReview").jsonArray.single().jsonObject
        assertEquals(Json.parseToJsonElement("""{"monday":"$monday","planned":4,"budgeted":4,"planMinutes":70,
            "matched":1,"other":1,"off":1,"unknown":1,"sessions":4,"timed":3,"seconds":960,"measured":1,
            "meters":470,"rated":2,"effortSum":8,"short":1,"modified":1}"""),week)
        val fewer = coachCalendarWeeks(facts.filterNot { it.id == "second" },date).single().jsonObject
        assertEquals(JsonPrimitive(360),fewer["seconds"])
        assertEquals(JsonPrimitive(1),fewer["matched"])
        assertFalse("weeklyReview" in buildCoachContext(facts,req.copy(astraHigh=false),date).snapshot.toString())
    }

    @Test fun activityChangeIsIndependentlyConfirmedAndNeverCopiedToTheCalendarPatch() {
        val old = CoachNote("activity","只做坐姿上肢活动")
        val saved = SharedRecord.create("coach_memories","memory_activity",old.confirmed(date.minusDays(5)))
        val request = CoachRequest("已经允许逐步恢复活动了。",dialog=true,astraHigh=true)
        val ctx = buildCoachContext(listOf(saved),request,date)
        val lead = "先看看今天的状态。".repeat(18)
        val candidate = "获准逐步恢复活动"
        val reply = Json.parseToJsonElement("""{"kind":"schedule","reason":"recovery","lead":"$lead",
            "note":{"slot":"activity","summary":"$candidate"},
            "days":[{"date":"$date","trainingType":"rest","minutes":0,"intensity":1}]}""").jsonObject
        val result = coachResult(ctx,reply,"coach_" + ctx.jobKey("a","b","c"),Instant.EPOCH) as CoachResult.Draft
        assertEquals(candidate,result.note?.summary)
        assertEquals(old,result.previous?.note)
        assertEquals(lead,result.lead)
        assertFalse(result.patch.toString().contains(candidate))
        assertFalse(result.patch.toString().contains(lead))
        assertEquals(old,coachMemories(listOf(saved)).single().note)
    }

    @Test fun cyclePairsAndRemainingWeekReflectOnlyConfirmedComparableWork() {
        val start = date.minusDays(date.dayOfWeek.value + 6L)
        val next = start.plusDays(14)
        fun plan(day: LocalDate, minutes: Int) = record("daily_plan_items","p_$day",
            """{"date":"$day","title":"步行","trainingType":"easy_walk","estimatedMinutes":$minutes}""")
        fun log(id: String, day: LocalDate) = record("training_logs",id,
            """{"date":"$day","type":"easy_walk","status":"short_version","durationSec":480,"perceivedEffort":5}""")
        fun estimate(c: String, day: LocalDate, ref: String) = record("goal_milestones","milestone_"+c.repeat(32),
            """{"confirmedOn":"$day","summary":"能走八分钟","outlook":{"goalRef":"$ref","condition":"看次日反应","reviewOn":"$date"}}""")
        val facts = listOf(record("goal_sets","g",
            """{"lifecycle":"published","effectiveFrom":"2098-11-01","goals":[{"metric":"生活目标","target":"走半小时"}]}"""),
            plan(start,20), log("one",start), plan(start.plusDays(1),30), log("two",start.plusDays(1)),
            log("three",start.plusDays(1)), log("extra",start.plusDays(3)), plan(next,13), plan(next.plusDays(2),18),
            estimate("a",start,"g"), estimate("b",start.plusDays(1),"old"), estimate("c",start.plusDays(2),"g"))
        val ctx = buildCoachContext(facts, CoachRequest("这阵子下班很晚。",dialog=true,astraHigh=true,
            thread=listOf(CoachTurn("今天有空","好",start))),date)
        assertEquals(start.toString(),ctx.snapshot.getValue("coaching").jsonObject.getValue("thread").jsonArray.single().jsonObject.text("on"))
        val cycle = ctx.snapshot.getValue("coaching").jsonObject.getValue("cycle").jsonObject
        assertEquals(Json.parseToJsonElement("""[{"monday":"$start","days":1,"planMinutes":20,"seconds":480,
            "short":1,"rated":1,"effortSum":5}]"""), cycle["pairs"])
        assertEquals(Json.parseToJsonElement("""[{"confirmedOn":"$start","reviewOn":"$date"}]"""),cycle["earlier"])
        assertTrue(coachCycleLines(facts,date).any { "可比 1 天 · 计划 20 分钟，实练 8 分钟" in it })
        val reply = Json.parseToJsonElement("""{"kind":"schedule","reason":"continuity","days":[
            {"date":"$next","trainingType":"rest","minutes":0,"intensity":1},
            {"date":"${next.plusDays(1)}","trainingType":"easy_walk","minutes":10,"intensity":1,"movements":["轻松走"]}]}""").jsonObject
        val draft = coachResult(ctx,reply,"coach_" + ctx.jobKey("a","b","c"),Instant.EPOCH) as CoachResult.Draft
        assertEquals("$next 当周待练 · 2 天 31 分钟 → 2 天 28 分钟",draft.weekChanges.single())
    }
}
