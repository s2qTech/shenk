package io.s2qtech.shenk.model

import java.time.Instant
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
    data class Clarify(val code: String) : CoachResult
    data class Draft(
        val context: CoachContext,
        val patch: JsonObject,
        val explanation: String,
        val before: List<String>,
        val after: List<String>,
        val removed: List<String>,
    ) : CoachResult
}

private fun JsonObject.label(key: String, limit: Int): String {
    val value = getValue(key).jsonPrimitive
    require(value.isString && value.content.isNotBlank() && value.content.length <= limit &&
        Regex("""[\p{L}\p{N} %％°·/_.+()（）\-×]+""").matches(value.content))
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
fun coachResult(context: CoachContext, reply: JsonObject, jobId: String, now: Instant): CoachResult {
    require(jobId.matches(Regex("coach_[a-f0-9]{64}")))
    when (reply.text("kind")) {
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
            editStep(previous, row, "step_${jobId.takeLast(12)}_$position")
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
        items.map { describe(it, goals) }, removed)
}
