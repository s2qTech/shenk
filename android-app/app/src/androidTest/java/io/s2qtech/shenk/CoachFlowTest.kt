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
        return coachResult(input, reply, job, Instant.now()) as CoachResult.Draft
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
}
