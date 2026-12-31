package io.s2qtech.shenk

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.s2qtech.shenk.model.TrainingLog
import io.s2qtech.shenk.model.GoalMilestone
import io.s2qtech.shenk.model.activePolicy
import io.s2qtech.shenk.model.goalDescription
import io.s2qtech.shenk.model.text
import io.s2qtech.shenk.sync.CalendarRecordRepository
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

internal data class InkDayTotal(val date: LocalDate, val entries: List<TrainingLog>) {
    private val trained = entries.filter { it.isWorkout() }
    val count = trained.size
    val timed = trained.count { it.durationSec != null }
    val seconds = trained.sumOf { it.durationSec?.toLong() ?: 0L }
    val rested = entries.any { it.status == "rested" || it.type == "rest" }
    val skipped = entries.any { it.type != "rest" && it.status == "skipped" }
    val caption get() = when {
        timed > 0 -> minuteText(seconds)
        count > 0 -> "$count 次"
        rested -> "休息"
        skipped -> "跳过"
        else -> ""
    }
}

private fun minuteText(sec: Long): String = if (sec in 1L..5L) "<0.1"
    else String.format(Locale.ROOT, "%.1f", sec / 60.0).removeSuffix(".0")

internal fun List<GoalMilestone>.forCurrentGoal(ref: String?, from: String?, today: LocalDate) =
    filter { ref != null && from != null && it.confirmedOn <= today && it.confirmedOn.toString() >= from &&
        (it.outlook == null || it.outlook?.goalRef == ref) }

@Composable
internal fun InkProgress(repository: CalendarRecordRepository, modifier: Modifier, onTrends: () -> Unit) {
    val app = LocalContext.current.applicationContext as ShenkApplication
    val plans = app.planCollaborationRepository
    val today = rememberCurrentDate()
    val thisWeek = today.minusDays(today.dayOfWeek.value - 1L)
    var previous by rememberSaveable { mutableStateOf(false) }
    val start = if (previous) thisWeek.minusWeeks(1) else thisWeek
    val end = start.plusDays(6)
    val history by remember(repository, thisWeek) {
        repository.observeRange(thisWeek.minusWeeks(1), thisWeek.plusDays(6))
    }.collectAsState(initial = emptyList())
    val days = remember(history, start, today) {
        val byDay = history.associateBy { it.date }
        List(7) { i ->
            val date = start.plusDays(i.toLong())
            InkDayTotal(date, if (date <= today) byDay[date]?.actualLogs.orEmpty() else emptyList())
        }
    }
    val count = days.sumOf { it.count }
    val timed = days.sumOf { it.timed }
    val goalSets by remember(app) { app.localFirstRepository.observeActive("goal_sets") }.collectAsState(emptyList())
    val policy = activePolicy(goalSets, "goal_sets", today)
    val goals = (policy?.data?.get("goals") as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.let(::goalDescription) }
    val marks by remember(plans) { plans.observeProgress() }.collectAsState(emptyList())
    val relevant = marks.forCurrentGoal(policy?.id, policy?.data?.text("effectiveFrom"), today)
    val current = relevant.lastOrNull { it.outlook != null }
    val last = relevant.lastOrNull()
    val goal = goals.firstOrNull { it.startsWith("生活目标 ") } ?: goals.firstOrNull()
    var coach by remember { mutableStateOf(false) }
    var addProgress by remember { mutableStateOf(false) }
    var expanded by remember(start) { mutableStateOf(false) }
    val fmt = remember { DateTimeFormatter.ofPattern("M月d日") }
    val palette = MaterialTheme.colorScheme
    Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).testTag("data-screen")
        .padding(start = 22.dp, end = 22.dp, bottom = 20.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("进展", Modifier.weight(1f), style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Black)
            TextButton(onTrends, Modifier.testTag("open-body-trends")) {
                Text("身体趋势"); Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null)
            }
        }
        Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("${start.format(fmt)} — ${end.format(fmt)}", Modifier.weight(1f),
                fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge)
            listOf("上周", "本周").forEachIndexed { i, title ->
                val active = previous == (i == 0)
                Surface(selected = active, onClick = { previous = i == 0 },
                    color = if (active) palette.onBackground else palette.background, shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.padding(start = 4.dp).sizeIn(minWidth = 53.dp, minHeight = 44.dp)) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(title, color = if (active) palette.background else palette.onBackground, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
        Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            if (history.isEmpty() || count == 0) {
                Text(if (history.isEmpty()) "正在读取训练记录" else "这周还没有训练记录",
                    style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            } else {
                Text("$count", fontSize = 36.sp, lineHeight = 40.sp, fontWeight = FontWeight.Black)
                Text(" 次训练", fontWeight = FontWeight.Bold)
                if (timed > 0) {
                    Spacer(Modifier.width(20.dp))
                    Text(minuteText(days.sumOf { it.seconds }), fontSize = 36.sp, lineHeight = 40.sp, fontWeight = FontWeight.Black)
                    Text(" 分钟", fontWeight = FontWeight.Bold)
                }
            }
        }
        InkWeekBars(days, today)
        val summary = buildList {
            if (timed < count) add("${count - timed} 次没记时长")
            days.count { it.rested }.takeIf { it > 0 }?.let { add("$it 天休息") }
            days.count { it.skipped }.takeIf { it > 0 }?.let { add("$it 天跳过") }
            days.count { it.date < today && it.entries.isEmpty() }.takeIf { it > 0 }?.let { add("$it 天未记录") }
            if (!previous) add("本周还在进行中")
        }
        Row(Modifier.fillMaxWidth().clickable(enabled = days.any { it.entries.isNotEmpty() }, role = Role.Button) {
            expanded = !expanded
        }.padding(vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(if (history.isEmpty()) "" else summary.joinToString(" · ").ifEmpty { "本周记录" }, Modifier.weight(1f),
                style = MaterialTheme.typography.bodySmall, color = palette.onSurfaceVariant)
            if (days.any { it.entries.isNotEmpty() }) Text(if (expanded) "收起" else "查看记录", fontWeight = FontWeight.Bold)
        }
        if (expanded) days.forEach { day ->
            day.entries.forEach { log ->
                val label = log.title?.takeIf { it.isNotBlank() } ?: when {
                    log.status == "skipped" -> "跳过"
                    log.status == "rested" || log.type == "rest" -> "休息"
                    else -> "训练记录"
                }
                Text(listOfNotNull(day.date.format(fmt), label, log.durationSec?.let(::inkDuration)).joinToString(" · "),
                    Modifier.padding(bottom = 8.dp), style = MaterialTheme.typography.bodyMedium)
            }
        }
        HorizontalDivider()
        Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { coach = true }
            .padding(vertical = 14.dp).testTag("week-goals"), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("我的目标", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelLarge)
                Text(goal?.removePrefix("生活目标 ")?.trim() ?: "和教练定个目标",
                    fontWeight = FontWeight.Black, style = MaterialTheme.typography.titleLarge)
                if (goal != null) current?.outlook?.let { Text(it.label(today), color = palette.tertiary) }
                last?.let { Text("${it.confirmedOn.format(fmt)} · ${it.summary}",
                    color = palette.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium) }
            }
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, "查看目标与进展")
        }
        TextButton({ addProgress = true }) { CoachSignal(Modifier.size(20.dp)); Spacer(Modifier.width(9.dp)); Text("记录一次进展") }
    }
    if (coach || addProgress) {
        val close = { coach = false; addProgress = false }
        ShenkModalBottomSheet(onDismissRequest = close) {
            CoachWorkspace(plans, app.dailyReviewRepository, close, "返回进展", openProgress = true,
                addProgressOnOpen = addProgress)
        }
    }
}

@Composable
private fun InkWeekBars(days: List<InkDayTotal>, today: LocalDate) {
    val peak = days.maxOf { it.seconds }.coerceAtLeast(60L)
    val palette = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().testTag("week-chart")) {
        days.forEachIndexed { index, day ->
            val name = "周" + "一二三四五六日"[index]
            val note = when {
                day.date > today -> "尚未到来"
                day.timed > 0 -> "${day.count} 次训练，已记录 ${day.seconds} 秒"
                day.entries.isEmpty() -> "未记录"
                else -> day.caption.ifEmpty { "有记录" }
            }
            Column(Modifier.weight(1f).semantics(mergeDescendants = true) { contentDescription = "$name，$note" },
                horizontalAlignment = Alignment.CenterHorizontally) {
                Text(day.caption, fontSize = 11.sp, lineHeight = 15.sp, color = palette.onSurfaceVariant)
                Box(Modifier.fillMaxWidth().height(77.dp), contentAlignment = Alignment.BottomCenter) {
                    HorizontalDivider(color = palette.outlineVariant)
                    if (day.seconds > 0) Box(Modifier.fillMaxWidth(.48f)
                        .height((74f * day.seconds / peak).coerceAtLeast(2f).dp)
                        .background(if (day.date == today) InkOrange else palette.onBackground,
                            RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp)))
                }
                Text(name, Modifier.padding(top = 5.dp), fontSize = 12.sp, color = palette.onSurfaceVariant)
            }
        }
    }
}
