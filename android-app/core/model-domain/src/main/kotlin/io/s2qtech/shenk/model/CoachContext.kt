package io.s2qtech.shenk.model

import java.security.MessageDigest
import java.time.LocalDate
import kotlinx.serialization.json.*

/** Rebuilt for each request. No transcript, prior model output, credentials or free-form record notes. */
data class CoachRequest(
    val request: String,
    val routineId: String? = null,
    val question: String? = null,
    val answer: String? = null,
)

data class CoachContext(
    val request: CoachRequest,
    val date: LocalDate,
    val source: SharedRecord?,
    val snapshot: JsonObject,
    val baseline: String,
) {
    val goals get() = request.routineId == null
    val items get() = snapshot.getValue(if (goals) "goals" else "steps").jsonArray

    fun jobKey(provider: String, model: String, endpoint: String): String =
        coachDigest(listOf("coach-v1", provider, model, endpoint, baseline).joinToString("\n"))
}

fun coachDigest(value: String): String = MessageDigest.getInstance("SHA-256")
    .digest(value.toByteArray()).joinToString("") { "%02x".format(it) }

fun activePolicy(records: List<SharedRecord>, entity: String, today: LocalDate): SharedRecord? =
    records.filter { record ->
        record.entity == entity && record.deletedAt == null && record.data.text("lifecycle") == "published" &&
            record.data.text("effectiveFrom")?.let { it <= today.toString() } == true &&
            record.data.text("effectiveTo")?.let { it >= today.toString() } != false
    }.maxWithOrNull(compareBy({ it.data.text("effectiveFrom") }, { it.updatedAt }, { it.id }))

private fun JsonObject.scalars(keys: Collection<String>) = JsonObject(filter { (key, v) ->
    key in keys && v is JsonPrimitive && v !is JsonNull && v.content.isNotBlank() && v.content.length <= 120
})

internal fun JsonObject.bilateral() =
    (get("execution") as? JsonObject)?.text("mode") in setOf("bilateral_hold", "bilateral_reps")

internal fun JsonObject.stepSeconds(): Int {
    val duration = getValue("durationSeconds").jsonPrimitive.double.toInt()
    return if (bilateral()) getValue("execution").jsonObject["sideSeconds"]?.jsonPrimitive?.intOrNull
        ?: maxOf(1, duration / 2) else duration
}

fun buildCoachContext(all: List<SharedRecord>, request: CoachRequest, today: LocalDate): CoachContext {
    require(request.request.isNotBlank() && request.request.length <= 300)
    require((request.question == null && request.answer == null) ||
        (request.question in coachQuestions && !request.answer.isNullOrBlank() && request.answer.length <= 160))
    val active = all.filter { it.deletedAt == null }
    val goal = activePolicy(active, "goal_sets", today)
    val strategy = activePolicy(active, "coach_strategies", today)
    val routine = request.routineId?.let { id ->
        active.single { it.entity == "routine_templates" && it.id == id }.also {
            require(decodeRoutineTemplate(it).routine?.executable == true)
        }
    }
    val goals = (goal?.data?.get("goals") as? JsonArray).orEmpty().map { value ->
        val item = value.jsonObject
        val metric = requireNotNull(item.text("metric") ?: item.text("title") ?: item.text("name"))
        require(metric.length in 1..80 && item["target"] is JsonPrimitive && item["target"] !is JsonNull)
        buildJsonObject {
            put("metric", metric)
            put("target", item.getValue("target"))
            item.text("unit")?.takeIf { it.isNotBlank() }?.let { put("unit", it) }
        }
    }
    val steps = (routine?.data?.get("steps") as? JsonArray).orEmpty().map { value ->
        val step = value.jsonObject
        buildJsonObject {
            put("name", step.text("name") ?: "未命名动作")
            put("seconds", step.stepSeconds())
            (step["execution"] as? JsonObject)?.text("mode")?.let { put("mode", it) }
            step.text("dose")?.takeIf { it.isNotBlank() }?.let { put("dose", it.take(120)) }
        }
    }
    require(goals.size <= 24 && steps.size <= 60)
    fun recent(entity: String, days: Long) = active.filter {
        it.entity == entity && it.data.text("date")?.let { date ->
            date in today.minusDays(days - 1).toString()..today.toString()
        } == true
    }.sortedWith(compareBy({ it.data.text("date") }, { it.data.text("observedAt") }, { it.id }))

    val training = recent("training_logs", 14).takeLast(28).map {
        it.data.scalars(listOf("date", "type", "trainingType", "status", "durationSec", "intensity", "rpe"))
    }
    val checkins = recent("status_checkins", 14).takeLast(28).map {
        val data = it.data
        buildJsonObject {
            data.scalars(listOf("date", "kind", "energy", "fatigue", "sleepDurationMinutes", "sleepQuality")).forEach(::put)
            (data["pain"] as? JsonArray)?.let { pain ->
                val summary = pain.mapNotNull { entry ->
                    val p = entry as? JsonObject ?: return@mapNotNull null
                    listOfNotNull(p.text("region"), p.text("side"), p.text("severity")).joinToString(" ")
                }.joinToString("、")
                if (pain.isEmpty()) put("pain", "无不适") else if (summary.isNotBlank()) put("pain", summary.take(120))
            }
        }
    }
    val metrics = recent("body_metrics", 30)
    val snapshot = buildJsonObject {
        put("schema", "coach_context/v1")
        put("date", today.toString())
        put("task", if (routine == null) "goals" else "routine")
        put("request", request.request.trim())
        request.question?.let { put("question", it) }
        request.answer?.let { put("answer", it.trim()) }
        put("goals", JsonArray(goals))
        if (routine != null) put("routine", buildJsonObject {
            put("scene", routine.data.getValue("scene"))
            put("role", routine.data.getValue("role"))
        })
        put("steps", JsonArray(steps))
        put("context", buildJsonObject {
            put("training", JsonArray(training))
            put("checkins", JsonArray(checkins))
            put("trend", buildJsonObject {
                for (key in listOf("weightKg", "bodyFatPct", "waistCm", "muscleKg")) {
                    val values = metrics.mapNotNull { (it.data[key] as? JsonPrimitive)?.doubleOrNull?.takeIf(Double::isFinite) }
                    if (values.isNotEmpty()) put(key, buildJsonArray {
                        add(values.first())
                        if (values.size > 1) add(values.last())
                    })
                }
            })
            val boundaries = (strategy?.data?.get("boundaries") as? JsonObject) ?: JsonObject(emptyMap())
            val limits = boundaries.scalars(boundaries.keys.filterNot {
                Regex("note|token|secret|key|prompt|chat|history|备注|对话", RegexOption.IGNORE_CASE).containsMatchIn(it)
            })
            require(limits.size == boundaries.size) { "unsupported_coach_boundaries" }
            put("boundaries", limits)
        })
    }
    require(snapshot.toString().toByteArray().size <= 16384) { "coach_context_too_large" }
    // Bind confirmation to full selected data, including unknown fields kept off the wire.
    // A retry after an undo needs a fresh ID. Never resurrect a tombstoned version.
    val lastChange = active.filter {
        it.entity == "plan_import_batches" && it.data.text("generatedBy") == "shenk_coach_v1"
    }.maxWithOrNull(compareBy({ it.data.text("appliedAt") }, { it.id }))
    val fingerprint = listOf(snapshot, goal?.data, routine?.data, strategy?.data,
        lastChange?.id, lastChange?.data?.text("status")).joinToString("\n")
    return CoachContext(request, today, routine ?: goal, snapshot, coachDigest(fingerprint))
}
