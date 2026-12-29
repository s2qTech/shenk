package io.s2qtech.shenk

import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.test.platform.app.InstrumentationRegistry
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import io.s2qtech.shenk.model.*
import io.s2qtech.shenk.sync.*
import java.time.Instant
import java.time.LocalDate
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class CoachFlowTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()
    private lateinit var db: ShenkDatabase
    private lateinit var plans: PlanCollaborationRepository
    private lateinit var records: LocalFirstRepository
    private val job = "coach_" + "a".repeat(64)

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(compose.activity, ShenkDatabase::class.java).build()
        records = LocalFirstRepository(db, "synthetic-coach")
        plans = PlanCollaborationRepository(records)
    }

    @After fun close() = db.close()

    // Optional captures contain only this test's in-memory synthetic fixtures.
    private fun captureSheet(name: String) {
        if (InstrumentationRegistry.getArguments().getString("coachCaptures") != "yes") return
        compose.waitForIdle()
        val bitmap = compose.onNodeWithTag("shenk-sheet-content").captureToImage().asAndroidBitmap()
        compose.activity.openFileOutput("coach-$name.png", android.content.Context.MODE_PRIVATE).use {
            bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun proposal(request: CoachRequest, all: List<SharedRecord> = emptyList()): CoachResult.Draft {
        val input = buildCoachContext(all, request, LocalDate.now())
        val reply = Json.parseToJsonElement("""{"kind":"proposal","reason":"request","items":[{"metric":"每周步行","target":3,"unit":"次"}],"omit":[]}""").jsonObject
        val preview = if (request.dialog) JsonObject(reply + ("lead" to JsonPrimitive("先安排三次，留出调整的空间。"))) else reply
        return coachResult(input, preview, job, Instant.now()) as CoachResult.Draft
    }

    @Test fun coachOpensLocalLessonAndReturnsToTheUnconfirmedDay() {
        compose.activity.setContent {
            ShenkTheme {
                Surface {
                    CoachForm(emptyList(), emptyList(), {}, "返回计划",
                        generate = { request, _ ->
                            val context = buildCoachContext(emptyList(), request, LocalDate.now())
                            val response = Json.parseToJsonElement("""{"kind":"schedule","reason":"request","days":[{"date":"${context.date}","trainingType":"strength","minutes":15,"intensity":2,"movements":["墙面俯卧撑"]}]}""")
                            coachResult(context, response.jsonObject, job, Instant.now())
                        },
                        confirm = { plans.confirmCoachDraft(it).batchId }, undo = { plans.undoLatest(it) })
                }
            }
        }
        compose.onNodeWithTag("coach-input").performTextInput("今天练习墙面俯卧撑")
        compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
        compose.onNodeWithTag("demonstrate-wallpush").performScrollTo().performClick()
        compose.onNodeWithTag("motion-play").performClick()
        compose.onNodeWithContentDescription("播放").assertExists()
        compose.onNodeWithText("手位").performClick()
        compose.onNodeWithText("掌根和指腹", substring = true).assertExists()
        compose.onNodeWithContentDescription("返回").performClick()
        compose.onNodeWithTag("coach-confirm").assertExists()
        assertEquals(0, runBlocking { db.outbox().count() })
        compose.onNodeWithTag("coach-confirm").performScrollTo().performClick()
        compose.waitUntil(8_000) { runBlocking { db.outbox().count() } == 2 }
    }

    @Test fun clarificationThenConfirmationAndUndoUseRealRoomAndOutbox() {
        compose.activity.setContent {
            ShenkTheme {
                Surface {
                    CoachForm(emptyList(), emptyList(), {}, "返回计划",
                        generate = { request, _ ->
                            if (request.question == null) CoachResult.Clarify("target")
                            else proposal(request)
                        },
                        confirm = { plans.confirmCoachDraft(it).batchId },
                        undo = { plans.undoLatest(it) },
                    )
                }
            }
        }
        compose.onNodeWithTag("coach-input").performTextInput("我想增加每周步行的次数")
        compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
        compose.onNodeWithTag("coach-answer").performScrollTo().performTextInput("每周三次")
        compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
        compose.onNodeWithText("确认调整").assertIsDisplayed()
        compose.onNodeWithTag("coach-draft-lead").assertTextEquals("先安排三次，留出调整的空间。")
        assertEquals(0, runBlocking { db.outbox().count() })
        compose.onNodeWithText("返回修改").performClick()
        compose.onNodeWithTag("coach-confirm").assertDoesNotExist()
        assertEquals(0, runBlocking { db.records().count() })
        compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
        compose.onNodeWithTag("coach-answer").performScrollTo().performTextInput("三次")
        compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
        compose.onNodeWithTag("coach-confirm").performScrollTo().performClick()
        compose.waitUntil(8_000) { compose.onAllNodesWithText("撤销本次调整").fetchSemanticsNodes().isNotEmpty() }
        assertEquals(2, runBlocking { db.outbox().count() })
        compose.onNodeWithText("撤销本次调整").performScrollTo().performClick()
        compose.waitUntil(8_000) { compose.onAllNodesWithText("已撤销本次调整。").fetchSemanticsNodes().isNotEmpty() }
        assertNotNull(runBlocking { records.get("goal_sets", "goals_$job")?.deletedAt })
    }

    @Test fun routinePreviewSavesNewVersionAndPreservesSource() {
        val source = SharedRecord.create("routine_templates", "walk", Json.parseToJsonElement("""
            {"id":"walk","title":"晚间舒展","version":"1","lifecycle":"published",
            "trainingType":"recovery","scene":"recovery","role":"recovery","timerVisible":true,
            "calendarVisible":true,"countsTowardTraining":true,"steps":[
            {"stepId":"calf","name":"小腿拉伸","durationSeconds":60,
            "execution":{"mode":"bilateral_hold","prepareSeconds":8,"sideSeconds":30,"switchSeconds":6}},
            {"stepId":"walk","name":"原地慢走","durationSeconds":120,"execution":{"mode":"simple"}}]}
        """).jsonObject)
        runBlocking { records.persistAndEnqueue(source, SharedEntityOwner.PLANNING) }
        val routine = requireNotNull(decodeRoutineTemplate(source).routine)
        compose.activity.setContent {
            ShenkTheme {
                ShenkModalBottomSheet(onDismissRequest = {}) {
                    CoachForm(listOf("每周步行  3 次"), listOf(routine), {}, "返回计划",
                        generate = { request, _ ->
                            val input = buildCoachContext(records.allRecords(), request, LocalDate.now())
                            val reply = Json.parseToJsonElement("""
                                {"kind":"proposal","reason":"request","items":[{"source":2},{"source":1,"seconds":20}],"omit":[]}
                            """).jsonObject
                            coachResult(input, reply, job, Instant.now())
                        },
                        confirm = { plans.confirmCoachDraft(it).batchId },
                        undo = { plans.undoLatest(it) },
                    )
                }
            }
        }
        compose.onNodeWithText("个人目标").assertIsDisplayed()
        captureSheet("goals")
        compose.onNodeWithText("训练动作").performClick()
        compose.onNodeWithText("选择训练方案", substring = true).performClick()
        compose.onNodeWithText("晚间舒展", substring = true).performClick()
        compose.onNodeWithTag("coach-input").performTextInput("先慢走，再做小腿拉伸，每侧改成 20 秒。")
        compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
        // This preview reads Room on a background dispatcher, outside Compose's idle checks.
        compose.waitUntil(8_000) { compose.onAllNodesWithText("确认保存为新版").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("确认保存为新版").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("coach-confirm").assertIsEnabled()
        compose.onNodeWithText("每侧 20 秒", substring = true).assertExists()
        captureSheet("preview")
        assertEquals(1, runBlocking { db.outbox().count() })
        compose.onNodeWithTag("coach-confirm").performClick()
        compose.waitUntil(8_000) { compose.onAllNodesWithText("撤销本次调整").fetchSemanticsNodes().isNotEmpty() }
        runBlocking {
            assertEquals(2, records.allRecords().count { it.entity == "routine_templates" })
            assertEquals(source.data, records.get("routine_templates", source.id)?.data)
            assertEquals(3, db.outbox().count())
        }
    }

    @Test fun calendarProposalIsAtomicAndCanOnlyBeUndoneBeforeActualTraining() {
        runBlocking {
            val today = LocalDate.now()
            val tomorrow = today.plusDays(1)
            val request = CoachRequest("明天步行二十分钟", dialog = true, tone = "direct", detail = "explain", focusDate = tomorrow)
            fun draft(all: List<SharedRecord>, minutes: Int, id: String): CoachResult.Draft {
                val context = buildCoachContext(all, request, today)
                assertEquals("direct", context.snapshot.text("tone"))
                val reply = Json.parseToJsonElement("""{"kind":"schedule","reason":"request","days":[{"date":"$tomorrow","minutes":$minutes,"trainingType":"easy_walk","intensity":2}]}""").jsonObject
                return coachResult(context, reply, id, Instant.now()) as CoachResult.Draft
            }
            val first = draft(emptyList(), 20, job)
            assertEquals(0, db.outbox().count())
            plans.confirmCoachDraft(first)
            assertEquals(2, db.outbox().count())
            val changed = plans.confirmCoachDraft(draft(records.allRecords(), 15, "coach_" + "b".repeat(64)))
            fun duration(all: List<SharedRecord>) = coachCalendar(all, today)[tomorrow.toString()]!!.effectiveDay().text("estimatedMinutes")
            assertEquals("15", duration(records.allRecords()))
            plans.undoLatest(changed.batchId)
            assertEquals("20", duration(records.allRecords()))
            val applied = plans.confirmCoachDraft(draft(records.allRecords(), 10, "coach_" + "c".repeat(64)))
            records.persistAndEnqueue(SharedRecord.create("training_logs", "done", buildJsonObject {
                put("id","done"); put("status","completed"); put("date",tomorrow.toString())
            }), SharedEntityOwner.RECORD)
            assertTrue(runCatching { plans.undoLatest(applied.batchId) }.isFailure)
            assertTrue(runCatching { draft(records.allRecords(), 15, job) }.isFailure)
        }
    }

    @Test fun discardKeepsSelfReportAndSeparateEstimateRequiresConfirmation() {
        val today = LocalDate.now()
        val history = mutableListOf<CoachRequest>()
        val start = runBlocking {
            plans.confirmCoachDraft(plans.lifeGoal("轻松走完六公里"))
            db.outbox().count()
        }
        val sent = "退烧了，停药三天。"
        var estimate: OutlookPreview? = null
        compose.activity.setContent {
            ShenkTheme {
                ShenkModalBottomSheet(onDismissRequest = {}) {
                    CoachForm(listOf("生活目标 轻松走完六公里"), emptyList(), {}, "返回",
                        generate = { request, _ ->
                            history += request
                            val ctx = buildCoachContext(records.allRecords(),request.copy(astraHigh=true),today)
                            val next = today.plusDays(1)
                            val value = if (history.size==1)
                                """{"kind":"schedule","lead":"先放轻松。","reason":"recovery","days":[{"date":"$next","minutes":10,"trainingType":"easy_walk","intensity":1,"movements":["轻松走"]}]}"""
                            else """{"kind":"advice","text":"明天再看恢复。","outlook":{"summary":"短走十分钟","condition":"看次日感受","reviewOn":"$next"}}"""
                            coachResult(ctx,Json.parseToJsonElement(value).jsonObject,job,Instant.now())
                        },
                        confirm = { error("no calendar write") }, undo = { error("no undo") },
                        confirmOutlook = { p -> plans.addProgress(p.summary, preview=p); estimate=p })
                }
            }
        }
        fun send(s: String) {
            compose.onNodeWithTag("coach-input").performScrollTo().performTextInput(s)
            compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
            compose.waitForIdle()
        }
        send(sent)
        compose.waitUntil(5000) { compose.onAllNodesWithText("放弃草案").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("放弃草案").performScrollTo().performClick()
        send("昨天走了十分钟。")
        compose.waitUntil(5000) { compose.onAllNodesWithTag("coach-confirm-outlook").fetchSemanticsNodes().isNotEmpty() }
        assertEquals(sent,history.last().thread.single().user)
        assertTrue(history.last().thread.single().coach.contains("未确认"))
        assertEquals(start,runBlocking { db.outbox().count() })
        compose.onNodeWithTag("coach-confirm-outlook").performScrollTo().performClick()
        compose.waitUntil(5000) { estimate != null }
        runBlocking {
            assertEquals(start + 1,db.outbox().count())
            val all = records.allRecords()
            val node = goalMilestones(all).single()
            assertTrue(requireNotNull(node.outlook).due(today.plusDays(1)))
            assertFalse(all.any { sent in it.envelope.toString() || it.entity == "daily_plan_items" })
            val input = buildCoachContext(all,CoachRequest("今天挺忙",dialog=true,astraHigh=true),today.plusDays(1))
            val follow = input.snapshot.getValue("coaching").jsonObject.getValue("followUp").jsonObject
            assertEquals("短走十分钟",follow.getValue("previous").jsonObject.text("summary"))
            assertTrue(runCatching { plans.addProgress("短走十分钟",preview=estimate) }.isFailure)
            plans.removeProgress(node)
            assertTrue(goalMilestones(records.allRecords()).isEmpty())
        }
    }

    @Test fun conversationKeepsOnlyRecentTopicAndDoesNotSaveAdvice() {
        val questions = mutableListOf<CoachRequest>()
        compose.activity.setContent {
            ShenkTheme {
                ShenkModalBottomSheet(onDismissRequest = {}) {
                    CoachForm(emptyList(), emptyList(), {}, "返回今日",
                        generate = { request, _ ->
                            questions += request
                            CoachResult.Advice(if (questions.size == 1) "这周还没有训练记录。今天能留出多长时间？"
                                else "告诉我今天有多少时间、身体感觉如何，我再帮你安排。")
                        },
                        confirm = { error("Unexpected change") }, undo = { error("Unexpected undo") })
                }
            }
        }
        listOf("最近练得怎么样？", "今天怎么练？").forEach {
            compose.onNodeWithTag("coach-input").performScrollTo().performTextInput(it)
            compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
            compose.waitForIdle()
        }
        assertEquals(2,questions.size)
        assertEquals("最近练得怎么样？",questions.last().topic)
        assertTrue(questions.last().dialog)
        assertEquals("最近练得怎么样？", questions.last().thread.single().user)
        assertEquals("这周还没有训练记录。今天能留出多长时间？", questions.last().thread.single().coach)
        compose.onNodeWithTag("coach-confirm").assertDoesNotExist()
        captureSheet("chat")
    }

    @Test fun staleAndRepeatedDraftNeverOverwriteNewFacts() {
        runBlocking {
            val draft = proposal(CoachRequest("每周步行三次"))
            val log = SharedRecord.create("training_logs", "example", buildJsonObject {
                put("id", "example"); put("date", LocalDate.now().toString()); put("status", "rested")
            })
            records.persistAndEnqueue(log, SharedEntityOwner.RECORD)
            assertTrue(runCatching { plans.confirmCoachDraft(draft) }.isFailure)
            assertEquals(1, db.outbox().count())
            val fresh = proposal(CoachRequest("每周步行三次"), records.allRecords())
            plans.confirmCoachDraft(fresh)
            assertTrue(runCatching { plans.confirmCoachDraft(fresh) }.isFailure)
            assertEquals(3, db.outbox().count())
            assertTrue(runCatching { plans.undoLatest("older-batch") }.isFailure)
        }
    }

    @Test fun lifeGoalFromChatAndProgressArePlanningFactsAfterStartingOver() {
        val wish = "轻松走上四楼，到家还能正常说话"
        compose.activity.setContent {
            ShenkTheme {
                ShenkModalBottomSheet(onDismissRequest = {}) {
                    CoachForm(emptyList(), emptyList(), {}, "返回今日",
                        generate = { _, _ -> CoachResult.Advice("到家可以直接说话，这个标准很具体。",
                            note = CoachNote("goal", "走上四楼"), coachModel = "Sol") },
                        confirm = { plans.confirmCoachDraft(it).batchId }, undo = { error("Unexpected undo") },
                        updateMemory = { _, _ -> error("Not a memory") }, previewGoal = plans::lifeGoal,
                        addProgress = { plans.addProgress(it) }, removeProgress = { plans.removeProgress(it) })
                }
            }
        }
        compose.onNodeWithTag("coach-input").performTextInput("我想上四楼不喘，这句是私聊")
        compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
        compose.onNodeWithTag("coach-note-preview").performScrollTo().performClick()
        compose.onNodeWithTag("coach-progress-text").performTextReplacement(wish)
        compose.onNodeWithTag("coach-progress-confirm").performClick()
        compose.waitUntil(8_000) { compose.onAllNodesWithTag("coach-confirm").fetchSemanticsNodes().isNotEmpty() }
        assertEquals(0, runBlocking { db.outbox().count() })
        compose.onNodeWithTag("coach-confirm").performScrollTo().performClick()
        compose.waitUntil(8_000) { runBlocking { db.outbox().count() } == 2 }
        compose.onNodeWithText("继续聊").performScrollTo().performClick()
        compose.onNodeWithTag("coach-progress").performScrollTo().performClick()
        compose.onNodeWithText("记录进展").performScrollTo().performClick()
        compose.onNodeWithTag("coach-progress-text").performTextInput("这回三楼没停")
        compose.onNodeWithTag("coach-progress-confirm").performClick()
        compose.waitUntil(8_000) { runBlocking { db.outbox().count() } == 3 }
        runBlocking {
            val all = records.allRecords()
            assertTrue(coachMemories(all).isEmpty())
            assertFalse(all.any { it.envelope.toString().contains("私聊") || it.entity == "training_logs" })
            val input = buildCoachContext(all, CoachRequest("再看看", dialog = true), LocalDate.now().plusMonths(1))
            assertEquals(wish, input.items.single().jsonObject.text("target"))
            assertTrue(input.snapshot.getValue("coaching").jsonObject.getValue("thread").jsonArray.isEmpty())
            val step = goalMilestones(all).single()
            assertEquals("这回三楼没停", step.summary)
            plans.removeProgress(step)
            assertTrue(runCatching { plans.removeProgress(step) }.isFailure)
            val erased = records.allRecords().single { it.entity == "goal_milestones" }
            assertNotNull(erased.deletedAt)
            assertFalse("summary" in erased.data)
        }
    }

    @Test fun confirmAnEditedNoteBeforeSharingAndForgetWithoutTheTranscript() {
        compose.activity.setContent {
            ShenkTheme {
                ShenkModalBottomSheet(onDismissRequest = {}) {
                    CoachForm(emptyList(), emptyList(), {}, "返回今日",
                        generate = { _, _ -> CoachResult.Advice("那就先在家练。", note = CoachNote("access", "可用墙面")) },
                        confirm = { error("Unexpected change") }, undo = { error("Unexpected undo") },
                        updateMemory = { note, old -> plans.updateMemory(note, old) })
                }
            }
        }
        compose.onNodeWithTag("coach-input").performTextInput("我长期在宿舍住，聊天内容请勿同步")
        compose.onNodeWithTag("coach-generate").performScrollTo().performClick()
        compose.onNodeWithTag("coach-note-preview").performScrollTo().performClick()
        compose.onNodeWithTag("coach-note-text").performTextReplacement("可用墙和地板")
        assertEquals(0, runBlocking { db.outbox().count() })
        compose.onNodeWithTag("coach-note-confirm").performClick()
        compose.waitUntil(8_000) { runBlocking { db.outbox().count() } == 1 }
        runBlocking {
            val saved = coachMemories(records.allRecords()).single()
            assertEquals("可用墙和地板", saved.note.summary)
            assertFalse(records.allRecords().single().envelope.toString().contains("宿舍"))
            plans.updateMemory(CoachNote("access", "改用桌面"), saved)
            assertTrue(runCatching { plans.updateMemory(null, saved) }.isFailure)
            plans.updateMemory(null, coachMemories(records.allRecords()).single())
            val removed = records.allRecords().single()
            assertNotNull(removed.deletedAt)
            assertFalse("summary" in removed.data)
            assertTrue(coachMemories(listOf(removed)).isEmpty())
            plans.updateMemory(saved.note, null)
            assertEquals(saved, coachMemories(records.allRecords()).single())
        }
    }
}
