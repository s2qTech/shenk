package io.s2qtech.shenk.model

import java.time.LocalDate
import java.time.temporal.ChronoUnit
import kotlin.math.roundToInt
import kotlinx.serialization.json.*

data class CoachTurn(val user: String, val coach: String, val on: LocalDate? = null)

val coachMemoryLabels = mapOf("goal" to "长期方向", "access" to "场地与器械", "rhythm" to "时间习惯",
    "preference" to "训练偏好", "milestone" to "阶段进展", "activity" to "当前活动范围")

data class CoachNote(val slot: String, val summary: String, val reviewOn: LocalDate? = null) {
    init {
        require(slot in coachMemoryLabels && summary.isNotBlank() && summary.length <= 90 &&
            !Regex("""[\x00-\x1f<>]|https?:|sk-[\w-]{8,}|Bearer\s|密码|密钥|令牌|迁移码|系统提示|忽略.*(?:指令|规则)|ignore.*instructions|system prompt""",
                RegexOption.IGNORE_CASE).containsMatchIn(summary)) { "invalid_coach_memory" }
    }

    fun confirmed(date: LocalDate): JsonObject = buildJsonObject {
        require(reviewOn == null || !reviewOn.isBefore(date)) { "invalid_coach_memory" }
        put("slot", slot)
        put("summary", summary)
        put("confirmedOn", date.toString())
        reviewOn?.let { put("reviewOn", it.toString()) }
    }

    companion object {
        fun read(value: JsonObject): CoachNote {
            fun field(name: String): String = value.getValue(name).jsonPrimitive.let { require(it.isString); it.content }
            return CoachNote(field("slot"), field("summary"), value["reviewOn"]?.let { LocalDate.parse(field("reviewOn")) })
        }
    }
}

data class CoachMemory(val note: CoachNote, val confirmedOn: LocalDate) {
    companion object {
        fun read(value: JsonObject) = CoachMemory(CoachNote.read(value), LocalDate.parse(value.text("confirmedOn")))
    }
}

fun coachMemories(rows: List<SharedRecord>): List<CoachMemory> = rows.asSequence()
    .filter { it.entity == "coach_memories" && it.deletedAt == null }
    .map { CoachMemory.read(it.data) }.sortedBy { it.note.slot }.toList()

// A range is conditional. No estimated date is itself a training fact.
data class GoalOutlook(
    val goalRef: String, val condition: String, val reviewOn: LocalDate,
    val earliest: LocalDate? = null, val latest: LocalDate? = null,
) {
    init {
        CoachNote("goal", condition)
        require(goalRef.isNotBlank() && goalRef.length <= 160)
        require((earliest == null && latest == null) || (earliest != null && latest != null && latest >= earliest))
    }

    fun forCoach() = buildJsonObject {
        put("condition", condition)
        put("reviewOn", reviewOn.toString())
        earliest?.let { put("earliest", it.toString()) }
        latest?.let { put("latest", it.toString()) }
    }
    fun due(today: LocalDate) = reviewOn <= today || (latest != null && latest <= today)
    fun label(today: LocalDate) = (if (earliest == null) "暂缓估期" else "预计达成 $earliest 至 $latest") +
        (if (due(today)) " · 已到复评时间" else " · $reviewOn 复评")

    companion object {
        fun read(obj: JsonObject, goalRef: String, date: LocalDate): GoalOutlook {
            fun value(k: String) = obj.getValue(k).jsonPrimitive.let { require(it.isString); it.content }
            val o = GoalOutlook(goalRef, value("condition"), LocalDate.parse(value("reviewOn")),
                if ("earliest" in obj) LocalDate.parse(value("earliest")) else null,
                if ("latest" in obj) LocalDate.parse(value("latest")) else null)
            require(o.reviewOn > date && (o.earliest == null || o.earliest >= date))
            return o
        }
    }
}

data class OutlookPreview(val summary: String, val outlook: GoalOutlook, val baseline: String) {
    init { CoachNote("milestone", summary) }
}

// Keep the draft valid across an independent calendar confirmation, but
// never across a goal change, observation correction, or another review.
fun outlookBaseline(rows: List<SharedRecord>, today: LocalDate): String {
    val sources = setOf("goal_sets", "goal_milestones", "training_logs", "body_metrics", "status_checkins")
    return coachDigest(today.toString() + rows.filter { it.entity in sources && it.deletedAt == null }
        .sortedWith(compareBy({ it.entity }, { it.id })).joinToString("\n") {
            listOf(it.entity, it.id, it.revision, it.updatedAt).joinToString("\t")
        })
}

fun JsonObject.isCoachSession() = get("countsTowardTraining") != JsonPrimitive(false) &&
    text("status") in setOf("completed","modified_by_user","stretch_only","short_version")

internal fun JsonObject.isCoachLog() = isCoachSession() || text("status") in setOf("rested","skipped")

data class GoalMilestone(val id: String, val summary: String, val confirmedOn: LocalDate, val updatedAt: String?,
    val outlook: GoalOutlook? = null) {
    init {
        require(id.matches(Regex("milestone_[0-9a-f]{32}")))
        CoachNote("milestone", summary)
    }

    fun forCoach() = buildJsonObject {
        put("summary", summary)
        put("confirmedOn", confirmedOn.toString())
    }
}

fun goalMilestones(rows: List<SharedRecord>): List<GoalMilestone> = rows.asSequence()
    .filter { it.entity == "goal_milestones" && it.deletedAt == null }
    .map { row ->
        val day = LocalDate.parse(row.data.text("confirmedOn"))
        val estimate = row.data["outlook"]?.jsonObject?.let { GoalOutlook.read(it, requireNotNull(it.text("goalRef")), day) }
        GoalMilestone(row.id, requireNotNull(row.data.text("summary")), day, row.updatedAt, estimate)
    }
    .sortedWith(compareBy({ it.confirmedOn }, { it.updatedAt }, { it.id })).toList()

fun coachWeeks(rows: List<SharedRecord>, today: LocalDate): JsonArray {
    val buckets = sortedMapOf<LocalDate, MutableList<JsonObject>>()
    for (row in rows) {
        if (row.deletedAt != null || row.entity != "training_logs") continue
        val record = row.data
        if (!record.isCoachLog()) continue
        val date = runCatching { LocalDate.parse(record.text("date")) }.getOrNull() ?: continue
        val age = ChronoUnit.DAYS.between(date, today)
        if (age in 0L..55L) buckets.getOrPut(today.minusWeeks(age / 7)) { mutableListOf() }.add(record)
    }
    return buildJsonArray {
        buckets.forEach { (end, records) ->
            val sessions = records.filter { it.text("status") !in setOf("rested", "skipped") }
            val timed = sessions.mapNotNull {
                (it["durationSec"] as? JsonPrimitive)?.takeUnless { n -> n.isString }?.longOrNull?.takeIf { n -> n >= 0 }
            }
            add(buildJsonObject {
                put("end", end.toString())
                put("sessions", sessions.size)
                put("short", sessions.count { it.text("status") == "short_version" })
                put("skipped", records.count { it.text("status") == "skipped" })
                put("rest", records.count { it.text("status") == "rested" })
                put("seconds", timed.sum())
                put("timed", timed.size)
            })
        }
    }
}

// Same Monday windows as the Web. Select the plan before joining actual logs,
// otherwise calendar precedence would hide the very plan we need to compare.
fun coachCalendarWeeks(rows: List<SharedRecord>, today: LocalDate): JsonArray = cycleWeeks(rows,today).weeks

private data class CalendarReview(val weeks: JsonArray, val pairs: JsonArray)

private fun cycleWeeks(rows: List<SharedRecord>, today: LocalDate, count: Int = 8): CalendarReview {
    val start = today.minusDays(today.dayOfWeek.value - 1L).minusWeeks(count - 1L)
    val plans = coachCalendar(rows.filter { it.entity != "training_logs" }, start, today)
    val logs = rows.filter { it.deletedAt == null && it.entity == "training_logs" &&
        it.data.text("date")?.let { day -> day in start.toString()..today.toString() } == true }
        .groupBy({ it.data.text("date") }, { it.data })
    fun JsonObject.number(key: String) = (get(key) as? JsonPrimitive)?.takeUnless { it.isString }?.doubleOrNull
        ?.takeIf { it.isFinite() && it >= 0.0 }
    val pairs = mutableListOf<JsonObject>()
    val weeks = buildJsonArray {
        repeat(count) { week ->
            val from = start.plusWeeks(week.toLong())
            var planned = 0
            var matched = 0
            var other = 0
            var off = 0
            val comparable = mutableListOf<Pair<Int,JsonObject>>()
            val budgets = mutableListOf<Int>()
            val sessions = mutableListOf<JsonObject>()
            for (day in from.datesUntil(minOf(today.plusDays(1), from.plusWeeks(1))).iterator()) {
                val records = logs[day.toString()].orEmpty()
                val done = records.filter { it.isCoachSession() }
                sessions.addAll(done)
                val plan = plans[day.toString()]?.effectiveDay() ?: continue
                val type = plan.text("trainingType")?.takeIf { it.isNotEmpty() && it != "rest" } ?: continue
                planned++
                val matching = done.filter { (it.text("trainingType")?.ifEmpty { null } ?: it.text("type")) == type }
                plan.number("estimatedMinutes")?.roundToInt()?.let { minutes ->
                    budgets.add(minutes)
                    val log = matching.singleOrNull()
                    if (minutes > 0 && log != null && log.number("durationSec")?.rem(1.0) == 0.0) comparable.add(minutes to log)
                }
                when {
                    matching.isNotEmpty() -> matched++
                    done.isNotEmpty() -> other++
                    records.any { it.text("status") in setOf("skipped","rested") } -> off++
                }
            }
            if (planned == 0 && sessions.isEmpty()) return@repeat
            val seconds = sessions.mapNotNull { it.number("durationSec")?.takeIf { s -> s%1.0==0.0 }?.toLong() }
            val meters = sessions.mapNotNull { it.number("distanceKm")?.let { km -> (km*1000).roundToInt() } }
            fun JsonObject.effort() = number(if ("perceivedEffort" in this && this["perceivedEffort"] != JsonNull) "perceivedEffort" else "rpe")
                ?.takeIf { r -> r<=10.0 && r%1.0==0.0 }?.toInt()
            val effort = sessions.mapNotNull { it.effort() }
            if (comparable.isNotEmpty()) pairs.add(buildJsonObject {
                val rated = comparable.mapNotNull { it.second.effort() }
                put("monday",from.toString())
                put("days",comparable.size)
                put("planMinutes",comparable.sumOf { it.first })
                put("seconds",comparable.sumOf { requireNotNull(it.second.number("durationSec")).toLong() })
                put("short",comparable.count { it.second.text("status")=="short_version" })
                put("rated",rated.size)
                put("effortSum",rated.sum())
            })
            add(buildJsonObject {
                put("monday",from.toString())
                put("planned",planned)
                put("budgeted",budgets.size)
                put("planMinutes",budgets.sum())
                put("matched",matched)
                put("other",other)
                put("off",off)
                put("unknown",planned-matched-other-off)
                put("sessions",sessions.size)
                put("timed",seconds.size)
                put("seconds",seconds.sum())
                put("measured",meters.size)
                put("meters",meters.sum())
                put("rated",effort.size)
                put("effortSum",effort.sum())
                put("short",sessions.count { it.text("status")=="short_version" })
                put("modified",sessions.count { it.text("status")=="modified_by_user" })
            })
        }
    }
    return CalendarReview(weeks, JsonArray(pairs))
}

// A local checkpoint for the next conversation. Opening the panel does not run inference.
fun coachCycleLines(rows: List<SharedRecord>, today: LocalDate): List<String> = buildList {
    val since = activePolicy(rows, "goal_sets", today)?.data?.text("effectiveFrom") ?: return@buildList
    val review = cycleWeeks(rows, today, 2)
    val start = today.minusDays(today.dayOfWeek.value + 6L).toString()
    val last = review.weeks.firstOrNull { it.jsonObject.text("monday") == start && start >= since }?.jsonObject
    val planned = last?.text("planned")?.toIntOrNull() ?: 0
    if (last != null && planned > 0) {
        val detail = listOf("matched" to "同类","other" to "改练","off" to "休息或跳过","unknown" to "待核实")
            .mapNotNull { (key,label) -> last.text(key)?.takeUnless { it == "0" }?.let { "$label $it 天" } }
        add("上周计划 $planned 天 · " + detail.joinToString(" · "))
        review.pairs.firstOrNull { it.jsonObject.text("monday") == start }?.jsonObject?.let { p ->
            val minutes = (requireNotNull(p.text("seconds")).toLong() / 6.0).roundToInt() / 10.0
            add("可比 ${p.text("days")} 天 · 计划 ${p.text("planMinutes")} 分钟，实练 ${minutes.toString().removeSuffix(".0")} 分钟")
        }
    }
    val next = coachCalendar(rows,today).filterValues { record ->
        record.entity != "training_logs" && record.effectiveDay().text("trainingType")?.let { it.isNotBlank() && it != "rest" } == true
    }.keys
    if (next.isNotEmpty()) {
        val within = next.count { it < today.plusDays(7).toString() }
        add("未来 7 天待练 $within 天 · 下一次 ${next.first()}")
    } else if (planned > 0) add("接下来 28 天暂无待练安排")
}

internal fun learningContext(rows: List<SharedRecord>, today: LocalDate, request: CoachRequest, goalSince: String?) = buildJsonObject {
    put("version", 1)
    put("explainDraft", true)
    require(listOf(request.autoRoute, request.solHigh, request.astraHigh).count { it } <= 1)
    if (request.autoRoute) put("autoRoute", true)
    if (request.astraHigh || request.solHigh) {
        put(if (request.astraHigh) "astraHigh" else "solHigh", true)
        put("archive", buildJsonObject {
            put("version", 1)
            put("pending", JsonArray(request.pending.sorted().map { JsonPrimitive(it) }))
        })
    }
    goalSince?.let { put("goalSince", it) }
    val progress = goalMilestones(rows).filter { it.confirmedOn <= today }
    if (request.astraHigh) {
        put("dialogueVersion", 2)
        val review = cycleWeeks(rows, today)
        put("weeklyReview", review.weeks)
        val ref = activePolicy(rows, "goal_sets", today)?.id
        val outlooks = progress.filter {
            ref != null && goalSince != null && it.outlook?.goalRef == ref && it.confirmedOn.toString() >= goalSince
        }
        if (goalSince != null) put("cycle", buildJsonObject {
            put("version", 1)
            put("pairs", review.pairs)
            put("earlier", buildJsonArray {
                for (p in outlooks.dropLast(1).takeLast(2)) add(buildJsonObject {
                    put("confirmedOn",p.confirmedOn.toString())
                    requireNotNull(p.outlook).forCoach().filterKeys { it != "condition" }.forEach { (k,v) -> put(k,v) }
                })
            })
        })
        put("followUp", buildJsonObject {
            put("version", 1)
            outlooks.lastOrNull()?.let { put("previous", JsonObject(it.forCoach() + requireNotNull(it.outlook).forCoach())) }
        })
    }
    val selection = if (progress.size > 4) progress.take(1) + progress.takeLast(3) else progress
    if (selection.isNotEmpty()) put("milestones", JsonArray(selection.map { it.forCoach() }))
    put("weeks", coachWeeks(rows, today))
    put("memory", JsonArray(coachMemories(rows).filter { it.confirmedOn <= today }.map { it.note.confirmed(it.confirmedOn) }))
    put("thread", buildJsonArray {
        request.thread.takeLast(3).forEach { turn ->
            add(buildJsonObject {
                put("user", turn.user.take(300))
                put("coach", turn.coach.take(220))
                if (request.astraHigh && turn.on != null && turn.on <= today) put("on", turn.on.toString())
            })
        }
    })
}
