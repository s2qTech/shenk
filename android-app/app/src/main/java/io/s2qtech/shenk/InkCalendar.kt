package io.s2qtech.shenk

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.List
import androidx.compose.material.icons.rounded.CalendarToday
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.s2qtech.shenk.model.*
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

// Match the training statuses counted by the coach. A day without logs remains unrecorded.
internal fun TrainingLog.isWorkout() = type != "rest" && calendarVisible && countsTowardTraining &&
    status in setOf("completed", "modified_by_user", "stretch_only", "short_version")

private fun CalendarDay.indicator(): String? = when (guidance.source) {
    GuidanceSource.ACTUAL -> when {
        actualLogs.any { it.isWorkout() } -> "已练"
        actualLogs.any { it.status == "rested" } -> "休息"
        actualLogs.any { it.status == "skipped" } -> "跳过"
        else -> "记录"
    }
    GuidanceSource.FORMAL_PLAN -> "计划"
    GuidanceSource.LOCAL_SUGGESTION -> null
}

@Composable
internal fun InkCalendarHeader(
    month: YearMonth, onToggle: () -> Unit,
    onToday: (() -> Unit)? = null, onPrevious: (() -> Unit)? = null, onNext: (() -> Unit)? = null,
) {
    val agenda = onToday == null
    Row(Modifier.fillMaxWidth().padding(start = 18.dp, end = 10.dp, top = 12.dp, bottom = 5.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Text("${month.year}年${month.monthValue}月", Modifier.weight(1f).semantics { heading() },
            fontSize = 22.sp, lineHeight = 27.sp, fontWeight = FontWeight.Black)
        if (!agenda) {
            IconButton({ onPrevious?.invoke() }, enabled = onPrevious != null) {
                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, "上个月")
            }
            TextButton(requireNotNull(onToday), modifier = Modifier.widthIn(min = 48.dp),
                contentPadding = PaddingValues(horizontal = 5.dp)) { Text("今天", fontWeight = FontWeight.Bold) }
            IconButton({ onNext?.invoke() }, enabled = onNext != null) {
                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, "下个月")
            }
        }
        IconButton(onToggle, Modifier.testTag("calendar-switch")) {
            if (agenda) Icon(Icons.Rounded.CalendarToday, "切换到月历")
            else Icon(Icons.AutoMirrored.Rounded.List, "切换到日程列表")
        }
    }
}

@Composable
internal fun InkCalendar(
    days: List<CalendarDay>, today: LocalDate, onAgenda: (LocalDate) -> Unit,
    onDetails: (LocalDate) -> Unit, onRecord: (LocalDate) -> Unit, onCoach: (LocalDate) -> Unit,
    onTraining: (TodayGuidance) -> Unit,
) {
    if (days.isEmpty()) return
    val app = LocalContext.current.applicationContext as ShenkApplication
    val library by remember(app) { app.routineLibraryRepository.observeLibrary() }.collectAsState(initial = null)
    val byDate = remember(days) { days.associateBy(CalendarDay::date) }
    var focus by rememberSaveable(today) { mutableLongStateOf(today.toEpochDay()) }
    val current = byDate[LocalDate.ofEpochDay(focus)] ?: byDate[today] ?: return
    val month = YearMonth.from(current.date)
    val first = month.atDay(1)
    val last = month.atEndOfMonth()
    val guidance = current.guidance
    val actual = guidance.source == GuidanceSource.ACTUAL
    val routine = remember(library, guidance) {
        if (guidance.source == GuidanceSource.FORMAL_PLAN)
            library?.routines?.firstOrNull { it.id == guidance.routineId && it.executable } else null
    }
    val parts = remember(routine) { routine?.inkPhases() }
    val icon = (parts?.firstOrNull { it.title == "主练" } ?: parts?.firstOrNull())?.symbol
        ?: guidance.movementIds.firstOrNull { MovementLibrary.byId[it]?.animated == true }
        ?: typeSymbol(guidance.trainingType)
    var preview by remember(current.date, routine) { mutableStateOf(false) }
    val canStart = current.date == today && routine != null
    fun turn(target: YearMonth) {
        focus = (if (YearMonth.from(today) == target) today else target.atDay(1)).toEpochDay()
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("calendar-month")) {
        InkCalendarHeader(month, { onAgenda(current.date) }, { focus = today.toEpochDay() },
            onPrevious = if (first > days.first().date) ({ turn(month.minusMonths(1)) }) else null,
            onNext = if (last < days.last().date) ({ turn(month.plusMonths(1)) }) else null)
        Column(Modifier.fillMaxWidth().padding(horizontal = 11.dp)) {
            Row(Modifier.padding(vertical = 7.dp)) {
                "一二三四五六日".forEach { day ->
                    Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                        Text(day.toString(), color = MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.labelMedium)
                    }
                }
            }
            val start = first.minusDays(first.dayOfWeek.value - 1L)
            val rows = (first.dayOfWeek.value - 1 + month.lengthOfMonth() + 6) / 7
            repeat(rows) { week ->
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                    repeat(7) { index ->
                        val date = start.plusDays(week * 7L + index)
                        val day = byDate[date]
                        val chosen = date == current.date
                        InkDayCell(date, date == today, chosen, date in first..last, day,
                            Modifier.weight(1f).fillMaxHeight()) {
                            if (chosen) onDetails(date) else focus = date.toEpochDay()
                        }
                    }
                }
            }
        }
        Column(Modifier.padding(horizontal = 20.dp, vertical = 14.dp)) {
            HorizontalDivider()
            Row(Modifier.fillMaxWidth().padding(top = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(current.date.format(DateTimeFormatter.ofPattern("M月d日 E", Locale.CHINA)),
                    Modifier.weight(1f), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                TextButton({ onDetails(current.date) }, Modifier.testTag("calendar-details")) {
                    Text("详情")
                    Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null)
                }
            }
            Row(Modifier.fillMaxWidth().padding(bottom = 15.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    val label = when {
                        actual -> "已记录"
                        guidance.source == GuidanceSource.FORMAL_PLAN -> if (current.date < today) "原计划" else "已安排"
                        current.date < today -> "没有训练记录"
                        else -> "建议"
                    }
                    Text(label, color = MaterialTheme.colorScheme.tertiary, fontWeight = FontWeight.Bold,
                        style = MaterialTheme.typography.labelLarge)
                    if (current.date >= today || current.indicator() != null) {
                        Text(guidance.title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
                        val duration = if (actual) current.actualLogs.firstOrNull()?.durationSec?.let(::inkDuration)
                            else parts?.sumOf { it.seconds }?.let(::inkDuration)
                                ?: guidance.estimatedMinutes?.let { "约 $it 分钟" }
                        if (duration != null) Text(duration, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                if (icon != null && (current.date >= today || current.indicator() != null)) InkMark(icon, Modifier.size(84.dp))
            }
            if (routine != null) Row(Modifier.fillMaxWidth().padding(bottom = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                if (canStart) InkButton("开始训练", { onTraining(guidance) }, Modifier.weight(1f)
                    .testTag("calendar-start"), play = true)
                TextButton({ preview = true }) { Text("看动作"); Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null) }
            } else if (!actual && guidance.movementIds.isNotEmpty() && current.date >= today) {
                MovementLinks(guidance.movementIds)
            }
            HorizontalDivider()
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                if (current.date <= today && RecordEditPolicy.canEdit(current.date, today)) {
                    TextButton({ if (actual) onDetails(current.date) else onRecord(current.date) },
                        Modifier.testTag("calendar-record")) { Text(if (actual) "查看记录" else "记实际情况") }
                }
                Spacer(Modifier.weight(1f))
                TextButton({ onCoach(current.date) }) { CoachSignal(Modifier.size(22.dp)); Spacer(Modifier.width(8.dp)); Text("问教练") }
            }
        }
    }
    if (preview && routine != null) InkRoutineSheet(routine, 0, { preview = false },
        onStart = if (canStart) ({ preview = false; onTraining(guidance) }) else null,
        onAdjust = { preview = false; onCoach(current.date) })
}

@Composable
private fun InkDayCell(
    date: LocalDate, today: Boolean, chosen: Boolean, inMonth: Boolean, day: CalendarDay?,
    modifier: Modifier, onClick: () -> Unit,
) {
    val label = if (inMonth) day?.indicator() else null
    val c = MaterialTheme.colorScheme
    val actual = day?.guidance?.source == GuidanceSource.ACTUAL
    val ink = when {
        chosen -> c.background
        !inMonth -> c.outline
        today -> c.tertiary
        else -> c.onBackground
    }
    val fill = when {
        chosen -> c.onBackground
        inMonth && actual -> c.surfaceVariant
        else -> c.background
    }
    Column(modifier.heightIn(min = 50.dp).testTag("month-day-$date")
        .clickable(enabled = day != null, role = Role.Button, onClick = onClick)
        .clearAndSetSemantics {
            selected = chosen
            contentDescription = listOfNotNull(date.toString(), if (today) "今天" else null, label).joinToString("，")
        }.padding(1.dp).clip(RoundedCornerShape(9.dp)).background(fill).padding(vertical = 3.dp),
        verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(date.dayOfMonth.toString(), fontSize = 16.sp, lineHeight = 21.sp, color = ink, fontWeight = FontWeight.Bold)
        if (label != null) Text(label, color = if (chosen) ink else if (actual) c.onSurfaceVariant else c.tertiary,
            fontWeight = FontWeight.SemiBold, fontSize = 11.sp, lineHeight = 14.sp)
        else Spacer(Modifier.height(14.dp))
    }
}
