package io.s2qtech.shenk.model

import java.security.MessageDigest
import java.time.LocalDate
import kotlinx.serialization.json.*

/** Rebuilt for each request. Only a bounded in-memory conversation accompanies a dialog. */
data class CoachRequest(
    val request: String,
    val routineId: String? = null,
    val question: String? = null,
    val answer: String? = null,
    val dialog: Boolean = false,
    val topic: String? = null,
    val tone: String = "steady",
    val detail: String = "short",
    val focusDate: LocalDate? = null,
    val thread: List<CoachTurn> = emptyList(),
    val autoRoute: Boolean = false,
    val solHigh: Boolean = false,
    val pending: Set<String> = emptySet(),
    val astraHigh: Boolean = false,
)

data class CoachContext(
    val request: CoachRequest,
    val date: LocalDate,
    val source: SharedRecord?,
    val snapshot: JsonObject,
    val baseline: String,
    val calendar: Map<String, SharedRecord> = emptyMap(),
    val goalRef: String? = null,
    val outlookBasis: String? = null,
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
    val secret = Regex("""(?:\bsk-|Bearer\s+)[\w.-]{10,}""", RegexOption.IGNORE_CASE)
    require(listOfNotNull(request.request, request.answer, request.topic).none(secret::containsMatchIn)) { "coach_secret" }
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

    val training = recent("training_logs", 14).filter { !request.astraHigh || !request.dialog || it.data.isCoachLog() }.takeLast(28).map {
        val facts = it.data.scalars(listOf("date", "type", "trainingType", "status", "durationSec", "intensity", "rpe"))
        if (request.astraHigh && request.dialog && it.data.isCoachSession()) {
            val values = it.data.scalars(listOf("distanceKm", "perceivedEffort")).filterValues { v ->
                !v.jsonPrimitive.isString && v.jsonPrimitive.doubleOrNull?.let { n -> n.isFinite() && n >= 0 } == true
            }
            JsonObject(facts + values)
        } else facts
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
    val metricWindow = recent("body_metrics", 56)
    val metrics = metricWindow.filter { it.data.text("date")!! >= today.minusDays(29).toString() }
    val metricKeys = listOf("weightKg", "bodyFatPct", "waistCm", "muscleKg")
    val calendar = if (request.dialog) coachCalendar(active, today) else emptyMap()
    var snapshot = buildJsonObject {
        put("schema", "coach_context/v1")
        put("date", today.toString())
        put("task", if (request.dialog) "dialog" else if (routine == null) "goals" else "routine")
        if (request.dialog) {
            put("catalogVersion", 1)
            val learning = learningContext(active, today, request, goal?.data?.text("effectiveFrom")?.takeIf { goals.isNotEmpty() })
            val measurements = buildJsonObject {
                for (key in metricKeys) {
                    val points = metricWindow.mapNotNull { row ->
                        val value = (row.data[key] as? JsonPrimitive)?.takeUnless { it.isString }
                            ?.doubleOrNull?.takeIf(Double::isFinite) ?: return@mapNotNull null
                        buildJsonObject {
                            put("date", row.data.getValue("date"))
                            put("value", value)
                        }
                    }
                    if (points.isNotEmpty()) put(key, buildJsonObject {
                        put("count", points.size)
                        put("samples", JsonArray(if (points.size > 8) points.take(1) + points.takeLast(7) else points))
                    })
                }
            }
            put("coaching", if (measurements.isEmpty()) learning else JsonObject(learning + ("measurements" to measurements)))
            require(request.tone in setOf("steady", "warm", "direct") && request.detail in setOf("short", "explain"))
            put("tone", request.tone)
            put("detail", request.detail)
            request.focusDate?.let { put("focusDate", it.toString()) }
            request.topic?.let { require(it.isNotBlank() && it.length <= 300); put("topic", it) }
            put("agenda", buildJsonArray {
                calendar.forEach { (day, record) ->
                    val plan = record.effectiveDay()
                    add(buildJsonObject {
                        put("date", day)
                        put("locked", record.entity == "training_logs")
                        if (record.entity != "training_logs") {
                            plan.text("trainingType")?.let { put("trainingType", it) }
                            val ids = MovementLibrary.savedIds(plan)
                            if (ids.isNotEmpty() && plan.text("trainingType") != "rest") {
                                put("movements", JsonArray(ids.map { JsonPrimitive(MovementLibrary.byId.getValue(it).title) }))
                            }
                            (plan["estimatedMinutes"] as? JsonPrimitive)?.doubleOrNull?.let { put("minutes", it) }
                            (plan["intensity"] as? JsonPrimitive)?.intOrNull?.let { put("intensity", it) }
                        }
                    })
                }
            })
        }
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
                for (key in metricKeys) {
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
    while (request.dialog && snapshot.toString().toByteArray().size > 16384) {
        val learning = snapshot.getValue("coaching").jsonObject
        val review = learning["weeklyReview"]?.jsonArray
        val cycle = learning["cycle"]?.jsonObject
        val thread = learning.getValue("thread").jsonArray
        if (cycle != null && ("measurements" in learning || thread.size > 1)) {
            val next = if ("measurements" in learning) learning - "measurements" else learning + ("thread" to JsonArray(thread.drop(1)))
            snapshot = JsonObject(snapshot + ("coaching" to JsonObject(next)))
            continue
        }
        if (!review.isNullOrEmpty()) {
            val next = learning.toMutableMap()
            next["weeklyReview"] = JsonArray(review.drop(1))
            if (cycle != null) {
                val pairs = cycle.getValue("pairs").jsonArray.filterNot { it.jsonObject["monday"] == review.first().jsonObject["monday"] }
                next["cycle"] = JsonObject(cycle + ("pairs" to JsonArray(pairs)))
            }
            snapshot = JsonObject(snapshot + ("coaching" to JsonObject(next)))
            continue
        }
        if (learning.getValue("thread").jsonArray.isEmpty() && "measurements" in learning) {
            snapshot = JsonObject(snapshot + ("coaching" to JsonObject(learning - "measurements")))
            continue
        }
        val key = if (learning.getValue("thread").jsonArray.isNotEmpty()) "thread" else "milestones"
        val rows = learning[key]?.jsonArray?.takeIf { it.isNotEmpty() } ?: break
        snapshot = JsonObject(snapshot + ("coaching" to JsonObject(learning + (key to JsonArray(rows.drop(1))))))
    }
    require(snapshot.toString().toByteArray().size <= 16384) { "coach_context_too_large" }
    // Bind confirmation to full selected data, including unknown fields kept off the wire.
    // A retry after an undo needs a fresh ID. Never resurrect a tombstoned version.
    val lastChange = active.filter {
        it.entity == "plan_import_batches" && it.data.text("generatedBy") == "shenk_coach_v1"
    }.maxWithOrNull(compareBy({ it.data.text("appliedAt") }, { it.id }))
    val fingerprint = listOf(snapshot, goal?.data, routine?.data, strategy?.data,
        lastChange?.id, lastChange?.data?.text("status")).joinToString("\n")
    val version = if (request.dialog) fingerprint + calendar.values.joinToString { it.id + it.data.toString() } else fingerprint
    val history = if (request.dialog && (request.astraHigh || request.solHigh)) {
        // Hash locally. Identity and revision information never enters the prompt.
        all.sortedWith(compareBy({ it.entity }, { it.id })).joinToString("\n") {
            listOf(it.entity, it.id, it.revision, it.updatedAt, it.deletedAt).joinToString("\t")
        }
    } else ""
    val ref = goal?.id?.takeIf { request.astraHigh && request.dialog && goals.isNotEmpty() }
    return CoachContext(request, today, routine ?: goal, snapshot, coachDigest(version + history), calendar,
        ref, ref?.let { outlookBaseline(active,today) })
}

fun SharedRecord.effectiveDay(): JsonObject = (data["toSnapshot"] as? JsonObject) ?: data

fun coachCalendar(records: List<SharedRecord>, start: LocalDate, end: LocalDate = start.plusDays(27)): Map<String, SharedRecord> {
    val rank = mapOf("daily_plan_items" to 1, "plan_adjustments" to 2, "training_logs" to 3)
    val order = compareBy<SharedRecord>({ rank.getValue(it.entity) },
        { it.data.text("adjustedAt") ?: it.updatedAt.orEmpty() }, { it.id })
    return records.asSequence().filter {
        it.deletedAt == null && it.entity in rank &&
            (it.entity != "training_logs" || it.data.text("status") !in setOf("cancelled", "deleted", "planned")) &&
            it.data.text("date")?.let { d -> d in start.toString()..end.toString() } == true
    }.groupBy { it.data.text("date")!! }.mapValues { it.value.maxWith(order) }.toSortedMap()
}
