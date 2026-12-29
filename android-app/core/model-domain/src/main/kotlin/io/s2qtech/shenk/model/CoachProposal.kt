package io.s2qtech.shenk.model

import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import kotlin.math.ceil
import kotlinx.serialization.json.*

val coachQuestions = mapOf(
    "target" to "想调整哪项目标？请写出期望的数值和周期。",
    "duration" to "你希望每次训练能留出多长时间？",
    "movement" to "想调整哪个动作？哪些动作希望保留？",
    "constraint" to "这次有哪些时间、器械或身体方面的限制？",
)

private val explanations = mapOf(
    "request" to "按你提出的要求调整。",
    "recovery" to "这次调整侧重恢复，减少额外负担。",
    "continuity" to "这次调整侧重保持训练节奏。",
    "availability" to "这次调整侧重适应可用的时间和器械。",
)

sealed interface CoachResult {
    data object OutOfScope : CoachResult
    data object ChooseRoutine : CoachResult
    data class Advice(val text: String, val movementIds: List<String> = emptyList(),
        val note: CoachNote? = null, val previous: CoachMemory? = null, val coachModel: String? = null,
        val lookupLabel: String? = null,
        val outlook: OutlookPreview? = null, val spokenOn: LocalDate? = null) : CoachResult
    data class Clarify(val code: String) : CoachResult
    data class Draft(
        val context: CoachContext,
        val patch: JsonObject,
        val explanation: String,
        val before: List<String>,
        val after: List<String>,
        val removed: List<String>,
        val demonstrations: List<List<String>> = emptyList(),
        val weekChanges: List<String> = emptyList(),
        val lead: String? = null,
        val coachModel: String? = null,
        val lookupLabel: String? = null,
        val outlook: OutlookPreview? = null,
        val note: CoachNote? = null,
        val previous: CoachMemory? = null,
    ) : CoachResult
}

private fun JsonObject.label(key: String, limit: Int): String {
    val value = getValue(key).jsonPrimitive
    val checked = if (key == "target") value.content.replace(Regex("[，。！？、,!?]"), " ") else value.content
    require(value.isString && checked.isNotBlank() && checked.length <= limit &&
        Regex("""[\p{L}\p{N} %％°·/_.+()（）\-×]+""").matches(checked))
    return value.content.trim()
}

private fun JsonObject.targetValue(): JsonPrimitive = getValue("target").jsonPrimitive.also {
    if (it.isString) label("target", 48) else require(it.double in -1_000_000.0..1_000_000.0)
}

private fun JsonElement.index(): Int {
    val number = jsonPrimitive
    require(!number.isString)
    return number.int - 1
}

fun goalDescription(goal: JsonObject): String {
    val name = goal.text("metric") ?: goal.text("title") ?: goal.text("name") ?: "目标"
    return "$name  ${goal.text("target").orEmpty()}${goal.text("unit").orEmpty()}"
}

private fun describe(item: JsonObject, goals: Boolean): String {
    if (goals) return goalDescription(item)
    val unit = if (item.bilateral()) "每侧 " else ""
    val dose = item.text("dose")?.takeIf { it.isNotBlank() }?.let { " · $it" }.orEmpty()
    return "${item.text("name") ?: "未命名动作"}  $unit${item.stepSeconds()} 秒$dose"
}

private fun editStep(original: JsonObject?, row: JsonObject, stepId: String): JsonObject {
    val dose = if ("reps" in row || "sets" in row) {
        val reps = row.getValue("reps").jsonPrimitive
        require(!reps.isString && reps.int in 1..999)
        val sets = row["sets"]?.jsonPrimitive
        require(sets == null || (!sets.isString && sets.int in 1..99))
        if (sets == null) "${reps.int} 次" else "${sets.int} 组 × ${reps.int} 次"
    } else null
    val base = if (original != null && dose != null) JsonObject(original + ("dose" to JsonPrimitive(dose))) else original
    if (base != null && "seconds" !in row) return base
    val value = row.getValue("seconds").jsonPrimitive
    val seconds = value.int
    require(!value.isString && seconds in 1..21600)
    if (base == null) return buildJsonObject {
        put("stepId", stepId)
        put("name", row.label("name", 36))
        if (dose != null) put("dose", dose)
        put("durationSeconds", seconds)
        put("execution", buildJsonObject { put("mode", "simple") })
    }
    if (seconds == base.stepSeconds()) return base
    return buildJsonObject {
        base.forEach(::put)
        if (dose == null && base.text("dose")?.matches(Regex("(每侧\\s*)?\\d+\\s*(秒|分钟)")) == true) {
            put("dose", (if (base.bilateral()) "每侧 " else "") + "$seconds 秒")
        }
        if (base.bilateral()) {
            require(seconds <= 10800)
            put("durationSeconds", seconds * 2)
            put("execution", buildJsonObject {
                base.getValue("execution").jsonObject.forEach(::put)
                put("sideSeconds", seconds)
            })
        } else put("durationSeconds", seconds)
    }
}

private fun routineSeconds(step: JsonObject): Int {
    val execution = step["execution"] as? JsonObject
    val prepare = if (execution?.text("mode") in setOf(null, "simple")) 0 else execution?.get("prepareSeconds")?.jsonPrimitive?.intOrNull ?: 0
    return if (step.bilateral()) prepare + step.stepSeconds() * 2 + (execution?.get("switchSeconds")?.jsonPrimitive?.intOrNull ?: 0)
        else prepare + step.stepSeconds()
}

/** Model-provided IDs, role, scene, permissions, envelopes and arbitrary text never become a patch. */
fun previewLifeGoal(all: List<SharedRecord>, summary: String, today: LocalDate, now: Instant): CoachResult.Draft {
    CoachNote("goal", summary)
    val context = buildCoachContext(all, CoachRequest("将生活目标设为「$summary」"), today)
    val indices = context.items.indices.filter { context.items[it].jsonObject.text("metric") == "生活目标" }
    require(indices.size <= 1 && (indices.isNotEmpty() || context.items.size < 24)) { "coach_goal_count" }
    val reply = buildJsonObject {
        put("kind", "proposal")
        put("reason", "request")
        put("omit", JsonArray(emptyList()))
        put("items", buildJsonArray {
            context.items.indices.forEach { i ->
                add(buildJsonObject {
                    put("source", i + 1)
                    if (i in indices) put("target", summary)
                })
            }
            if (indices.isEmpty()) add(buildJsonObject { put("metric", "生活目标"); put("target", summary) })
        })
    }
    return coachResult(context, reply, "coach_" + coachDigest(UUID.randomUUID().toString()), now) as CoachResult.Draft
}

fun coachResult(context: CoachContext, reply: JsonObject, jobId: String, now: Instant): CoachResult {
    require(jobId.matches(Regex("coach_[a-f0-9]{64}")))
    if (reply.text("kind") == "schedule" && "note" in reply) {
        require(context.request.astraHigh && context.request.dialog)
        val obj = reply.getValue("note").jsonObject
        require(obj.keys.all { it in setOf("slot","summary","reviewOn") })
        val note = CoachNote.read(obj).also { it.confirmed(context.date) }
        val previous = context.snapshot.getValue("coaching").jsonObject.getValue("memory").jsonArray
            .firstOrNull { it.jsonObject.text("slot") == note.slot }?.let { CoachMemory.read(it.jsonObject) }
        val draft = coachResult(context, JsonObject(reply - "note"), jobId, now)
        require(draft is CoachResult.Draft)
        return draft.copy(note = note, previous = previous)
    }
    if ("outlook" in reply) {
        val obj = reply.getValue("outlook").jsonObject
        require(obj.keys.all { it in setOf("summary","condition","reviewOn","earliest","latest") })
        val summary = obj.getValue("summary").jsonPrimitive
        require(summary.isString && context.request.astraHigh && context.request.dialog)
        val preview = OutlookPreview(summary.content,
            GoalOutlook.read(obj, requireNotNull(context.goalRef), context.date), requireNotNull(context.outlookBasis))
        return when (val result = coachResult(context, JsonObject(reply - "outlook"), jobId, now)) {
            is CoachResult.Advice -> result.copy(outlook = preview)
            is CoachResult.Draft -> {
                require(reply.text("kind") == "schedule")
                result.copy(outlook = preview)
            }
            else -> error("invalid_coach_outlook")
        }
    }
    if ("lead" in reply) {
        require(context.snapshot["coaching"]?.jsonObject?.get("explainDraft") == JsonPrimitive(true))
        require(reply.text("kind") in setOf("proposal", "schedule"))
        val lead = reply.getValue("lead").jsonPrimitive
        require(lead.isString && lead.content.isNotBlank() && lead.content.length <= (if (context.request.astraHigh) 600 else 120) &&
            (context.request.astraHigh || !Regex("""[\r\n]""").containsMatchIn(lead.content)) &&
            !Regex("""[\x00-\x09\x0b\x0c\x0e-\x1f<>]|https?:|(?:sk-|Bearer\s)[\w.-]{8,}""", RegexOption.IGNORE_CASE).containsMatchIn(lead.content))
        // Build and validate exactly the same patch as a draft without commentary.
        val result = parseCoachResult(context, JsonObject(reply - "lead"), jobId, now)
        require(result is CoachResult.Draft)
        return result.copy(lead = lead.content)
    }
    return parseCoachResult(context, reply, jobId, now)
}

private fun parseCoachResult(context: CoachContext, reply: JsonObject, jobId: String, now: Instant): CoachResult {
    when (reply.text("kind")) {
        "advice" -> {
            require(context.request.dialog && reply.keys.all { it in setOf("kind","text","movements","note") })
            val message = reply.getValue("text").jsonPrimitive
            require(message.isString && message.content.isNotBlank() && message.content.length <= 600)
            val note = reply["note"]?.jsonObject?.let { obj ->
                require(obj.keys.all { it in setOf("slot", "summary", "reviewOn") })
                CoachNote.read(obj).also { it.confirmed(context.date) }
            }
            val previous = note?.let { n ->
                context.snapshot.getValue("coaching").jsonObject.getValue("memory").jsonArray
                    .firstOrNull { it.jsonObject.text("slot") == n.slot }?.let { CoachMemory.read(it.jsonObject) }
            }
            return CoachResult.Advice(message.content, MovementLibrary.proposalIds(reply),
                note?.takeUnless { it == previous?.note && it.slot !in setOf("goal", "milestone") }, previous)
        }
        "choose_routine" -> {
            require(context.request.dialog && context.goals && reply.size == 1)
            return CoachResult.ChooseRoutine
        }
        "schedule" -> return calendarDraft(context, reply, jobId, now)
        "out_of_scope" -> {
            require(reply.size == 1)
            return CoachResult.OutOfScope
        }
        "clarify" -> {
            val key = requireNotNull(reply.text("question"))
            require(reply.size == 2 && key in coachQuestions && context.request.question == null)
            return CoachResult.Clarify(key)
        }
        "proposal" -> require(reply.keys == setOf("kind", "reason", "items", "omit"))
        else -> error("invalid_coach_result")
    }
    val explanation = requireNotNull(explanations[reply.text("reason")])
    val goals = context.goals
    val original = context.source?.data
    val array = if (goals) "goals" else "steps"
    val originalItems = (original?.get(array) as? JsonArray).orEmpty().map { it.jsonObject }
    val unused = originalItems.indices.toMutableSet()
    val rows = reply.getValue("items").jsonArray
    require(rows.size in 1..(if (goals) 24 else 60))
    val version = "${context.date}-${jobId.takeLast(8)}"
    val items = rows.mapIndexed { position, element ->
        val row = element.jsonObject
        val source = row["source"]?.index()?.also { require(unused.remove(it)) }
        val previous = source?.let { originalItems[it] }
        if (goals) {
            if (previous == null) {
                require(row.keys.all { it in setOf("metric", "target", "unit") })
                buildJsonObject {
                    put("metric", row.label("metric", 36))
                    put("target", row.targetValue())
                    if ("unit" in row) put("unit", row.label("unit", 12))
                }
            } else {
                require(row.keys.all { it in setOf("source", "target") })
                if ("target" in row) JsonObject(previous + ("target" to row.targetValue())) else previous
            }
        } else {
            if (previous == null) require(row.keys.all { it in setOf("name", "seconds", "reps", "sets") })
            else require(row.keys.all { it in setOf("source", "seconds", "reps", "sets") })
            val step = editStep(previous, row, "step_${jobId.takeLast(12)}_$position")
            if (previous != null || !context.request.dialog) step else
                JsonObject(step + ("movementId" to JsonPrimitive(MovementLibrary.titleId(row.label("name", 36)))))
        }
    }
    val removed = reply.getValue("omit").jsonArray.map {
        val i = it.index()
        require(unused.remove(i))
        describe(originalItems[i], goals)
    }
    require(unused.isEmpty() && items != originalItems)
    val newId = if (goals) "goals_$jobId" else "routine_$jobId"
    val updated = buildJsonObject {
        original?.forEach { (key, value) ->
            if (key !in setOf("operation", "deletedAt", "publishedAt", "published_at", "rationale")) put(key, value)
        }
        put("id", newId)
        put("version", version)
        put("lifecycle", "published")
        put(array, JsonArray(items))
        if (goals) {
            put("effectiveFrom", context.date.toString())
            put("rationale", explanation)
        } else {
            require(items.map { it.text("stepId") }.distinct().size == items.size)
            val duration = items.sumOf(::routineSeconds)
            require(duration in 1..86400)
            put("estimatedMinutes", ceil(duration / 60.0).toInt())
            put("publishedAt", now.toString())
            put("immutable", true)
            put("title", requireNotNull(original).text("title")!!.removeSuffix(" · 调整版").take(150) + " · 调整版")
        }
    }
    val patch = buildJsonObject {
        put("schema", "coach_plan_patch")
        put("contractVersion", "2.0")
        put("patchId", jobId)
        put("generatedBy", "shenk_coach_v1")
        put("effectiveFrom", context.date.toString())
        put("reason", explanation)
        put(if (goals) "goalSets" else "routineTemplates", JsonArray(listOf(updated)))
    }
    require(CoachPlanPatchEngine.preview(patch.toString(), emptyList()).valid)
    if (!goals) require(decodeRoutineTemplate(SharedRecord.create("routine_templates", newId, updated)).routine?.executable == true)
    val summary = if (goals) {
        val changed = items.count { it !in originalItems }
        if (changed == 0) "请核对保留的目标和顺序。" else "有 $changed 项目标新增或调整，请核对数值和单位。"
    } else {
        fun duration(total: Int) = listOfNotNull(
            (total / 60).takeIf { it > 0 }?.let { "$it 分" },
            (total % 60).takeIf { it > 0 }?.let { "$it 秒" },
        ).joinToString(" ")
        val oldTime = originalItems.sumOf(::routineSeconds)
        val newTime = items.sumOf(::routineSeconds)
        if (oldTime == newTime) "总时长仍为 ${duration(newTime)}，请核对动作和顺序。"
        else "总时长从 ${duration(oldTime)} 调整为 ${duration(newTime)}。"
    }
    return CoachResult.Draft(context, patch, if (reply.text("reason") == "request") summary else explanation + summary, originalItems.map { describe(it, goals) },
        items.map { describe(it, goals) }, removed,
        if (goals) emptyList() else items.map { listOfNotNull(MovementLibrary.step(it)?.id) })
}

private fun calendarDraft(context: CoachContext, reply: JsonObject, jobId: String, now: Instant): CoachResult.Draft {
    require(context.request.dialog && reply.keys == setOf("kind","days","reason"))
    val explanation = requireNotNull(explanations[reply.text("reason")])
    val days = reply.getValue("days").jsonArray
    require(days.size in 1..14)
    val types = setOf("easy_walk","quality_walk","strength","indoor_cardio","travel_strength","recovery",
        "stretch","warmup","cooldown","seat_recovery","rest")
    val used = mutableSetOf<String>()
    val additions = mutableListOf<JsonObject>()
    val adjustments = mutableListOf<JsonObject>()
    val before = mutableListOf<String>()
    val after = mutableListOf<String>()
    val demonstrations = mutableListOf<List<String>>()
    fun description(data: JsonObject) = listOfNotNull(
        data.text("title"),
        data.text("estimatedMinutes")?.takeIf { it != "0" }?.let { "$it 分钟" },
        data.text("intensity")?.takeUnless { data.text("trainingType") == "rest" }?.let { "强度 $it/5" }
    ).joinToString(" · ")
    for (entry in days.sortedBy { it.jsonObject.text("date") }) {
        val d = entry.jsonObject
        require(d.keys - "movements" == setOf("date","trainingType","minutes","intensity"))
        val date = requireNotNull(d.text("date"))
        val day = java.time.LocalDate.parse(date)
        val old = context.calendar[date]
        require(day in context.date..context.date.plusDays(27) && used.add(date) && old?.entity != "training_logs")
        val type = requireNotNull(d.text("trainingType"))
        val minutes = d.getValue("minutes").jsonPrimitive.also { require(!it.isString) }.int
        val intensity = d.getValue("intensity").jsonPrimitive.also { require(!it.isString) }.int
        require(type in types && intensity in 1..5 && if (type == "rest") minutes == 0 && intensity == 1 else minutes in 1..180)
        val id = "day_${jobId}_$date"
        val ids = MovementLibrary.proposalIds(d)
        require(type != "rest" || ids.isEmpty())
        demonstrations.add(ids)
        val next = buildJsonObject {
            if (ids.isNotEmpty()) put("movementIds", JsonArray(ids.map(::JsonPrimitive)))
            put("date", date)
            put("trainingType", type)
            put("title", trainingTypeTitle(type))
            put("estimatedMinutes", minutes)
            put("intensity", intensity)
            put("status", "planned")
            put("needsTimer", false)
        }
        if (old == null) {
            additions += JsonObject(next + ("id" to JsonPrimitive(id)))
            before += "$date  未安排"
        } else {
            val previous = old.effectiveDay()
            before += "$date  " + description(previous) + if (previous.text("routineId") != null) "（调整后不再关联原计时方案）" else ""
            adjustments += buildJsonObject {
                put("id", id)
                put("date", date)
                put("reason", explanation)
                put("adjustedAt", now.toString())
                put("adjustedBy", "coach")
                val target = old.data.text("targetDailyPlanItemId") ?: old.id.takeIf { old.entity == "daily_plan_items" }
                target?.let { put("targetDailyPlanItemId", it) }
                put("fromSnapshot", JsonObject(previous.filterKeys { it in setOf("date","trainingType","title","estimatedMinutes","intensity","routineId","movementIds") }))
                put("toSnapshot", next)
            }
        }
        after += "$date  " + description(next)
    }
    val patch = buildJsonObject {
        put("schema","coach_plan_patch")
        put("contractVersion","2.0")
        put("patchId", jobId)
        put("generatedBy","shenk_coach_v1")
        put("reason", explanation)
        put("effectiveFrom", used.min())
        if (additions.isNotEmpty()) put("dailyPlanItems", JsonArray(additions))
        if (adjustments.isNotEmpty()) put("planAdjustments", JsonArray(adjustments))
    }
    require(CoachPlanPatchEngine.preview(patch.toString(), emptyList()).valid)
    return CoachResult.Draft(context, patch, explanation, before, after, emptyList(), demonstrations,
        weekChanges = scheduleWeeks(context,days))
}

private fun scheduleWeeks(context: CoachContext, changes: JsonArray): List<String> {
    if (changes.size < 2) return emptyList()
    val before = context.calendar.filterValues { it.entity != "training_logs" }.mapValues { it.value.effectiveDay() }
    val changed = changes.associate { item ->
        val d = item.jsonObject
        requireNotNull(d.text("date")) to JsonObject(d + ("estimatedMinutes" to d.getValue("minutes")))
    }
    val after = before + changed
    fun monday(date: String) = LocalDate.parse(date).let { it.minusDays(it.dayOfWeek.value - 1L) }
    return changed.keys.map(::monday).distinct().sorted().map { start ->
        fun label(plan: Map<String,JsonObject>): String {
            val work = plan.filter { (date,d) ->
                monday(date) == start && d.text("trainingType")?.let { it.isNotBlank() && it != "rest" } == true
            }
            val minutes = work.values.mapNotNull { it.text("estimatedMinutes")?.toDoubleOrNull() }
            val total = if (work.isNotEmpty() && minutes.size == work.size)
                " ${minutes.sum().toString().removeSuffix(".0")} 分钟" else ""
            return "${work.size} 天$total"
        }
        "$start 当周待练 · ${label(before)} → ${label(after)}"
    }
}
