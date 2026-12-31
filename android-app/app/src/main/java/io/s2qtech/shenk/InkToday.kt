package io.s2qtech.shenk

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import io.s2qtech.shenk.model.*
import io.s2qtech.shenk.timer.expandRoutine
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
internal fun InkToday(
    date: LocalDate,
    guidance: TodayGuidance,
    routine: RoutineTemplate?,
    availableHeight: Dp,
    actualLog: TrainingLog?,
    welcome: Boolean,
    onPreview: (Int) -> Unit,
) {
    val source = when (guidance.source) {
        GuidanceSource.ACTUAL -> "今日记录"
        GuidanceSource.FORMAL_PLAN -> "正式计划"
        GuidanceSource.LOCAL_SUGGESTION -> "今日建议"
    }
    val parts = remember(routine) { routine?.inkOverview().orEmpty() }
    val actual = guidance.source == GuidanceSource.ACTUAL
    val seconds = if (actual) actualLog?.durationSec else parts.takeIf { it.isNotEmpty() }?.sumOf { it.seconds }
    val unavailable = guidance.source == GuidanceSource.FORMAL_PLAN && guidance.routineId != null && routine == null
    val caption = when {
        welcome -> "身刻教练"
        routine != null -> routine.scene.displayName + " · " + parts.scopeLabel()
        else -> source
    }
    val title = when {
        welcome -> "从哪里开始？"
        actualLog?.status == "skipped" -> "今天没练"
        actualLog?.type == "rest" || actualLog?.status == "rested" -> "今天休息"
        else -> guidance.title.ifBlank { routine?.title ?: source }
    }
    val minutes = seconds?.div(60) ?: guidance.estimatedMinutes
    val enlarged = LocalDensity.current.fontScale > 1.25f
    val short = availableHeight < 420.dp || enlarged
    val space = if (routine != null) availableHeight else 0.dp
    Column(Modifier.fillMaxWidth().heightIn(min = space).testTag("today-guidance"),
        verticalArrangement = Arrangement.SpaceBetween) {
        Column {
            Row(Modifier.fillMaxWidth().padding(top = if (short) 12.dp else 20.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(if (enlarged) 8.dp else 15.dp)) {
                Text(date.format(DateTimeFormatter.ofPattern(if (enlarged) "M/d E" else "M月d日 E", Locale.CHINA)),
                    fontSize = if (short) 16.sp else 19.sp, fontWeight = FontWeight.ExtraBold)
                VerticalDivider(Modifier.height(19.dp))
                Text(caption, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 15.sp)
            }
            val fontSize = when {
                title.length > 10 -> 25
                title.length > 6 || short -> 33
                else -> 46
            }
            Text(title, Modifier.padding(top = if (short) 10.dp else 16.dp).semantics { heading() },
                fontSize = fontSize.sp, lineHeight = (fontSize * 1.14).sp, fontWeight = FontWeight.Black)
            if (welcome) {
                Text("你想让哪件事变得更轻松？", Modifier.padding(top = 10.dp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyLarge)
            } else if (seconds != null && seconds % 60 != 0) {
                Text(inkDuration(seconds), Modifier.padding(top = 6.dp), fontWeight = FontWeight.Black,
                    fontSize = 32.sp, lineHeight = 42.sp)
            } else if (minutes != null && minutes > 0) {
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    if (routine == null && !actual) Text("约", Modifier.padding(bottom = 6.dp), fontSize = 19.sp, fontWeight = FontWeight.Bold)
                    Text(minutes.toString(), fontSize = if (short) 46.sp else 65.sp,
                        lineHeight = if (short) 54.sp else 74.sp, fontWeight = FontWeight.Black, letterSpacing = (-1.8).sp)
                    Text("分钟", Modifier.padding(bottom = if (short) 6.dp else 10.dp),
                        fontWeight = FontWeight.ExtraBold, fontSize = 21.sp)
                }
            }
        }
        if (parts.isNotEmpty()) {
            val height = if (enlarged) (availableHeight - 300.dp).coerceIn(65.dp, 128.dp)
                else (availableHeight * .32f).coerceIn(89.dp,190.dp)
            Row(Modifier.fillMaxWidth().padding(top = if (enlarged) 7.dp else 15.dp,
                bottom = if (enlarged) 8.dp else if (short) 18.dp else 28.dp)) {
                parts.take(3).forEachIndexed { index, part ->
                    Box(Modifier.weight(1f)) {
                        Column(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = { onPreview(index) })
                            .testTag("today-phase-$index").padding(horizontal = 7.dp, vertical = 4.dp),
                            horizontalAlignment = Alignment.CenterHorizontally) {
                            InkMark(part.symbol, Modifier.fillMaxWidth().height(height), index + 1, alignBottom = true)
                            Spacer(Modifier.height(if (enlarged) 5.dp else 10.dp))
                            Text(part.title, fontSize = if (part.title.length > 4 || short) 16.sp else 20.sp,
                                lineHeight = 24.sp, fontWeight = FontWeight.Black, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(inkDuration(part.seconds), color = MaterialTheme.colorScheme.onSurfaceVariant,
                                fontSize = if (part.seconds % 60 == 0 && !enlarged) 17.sp else 14.sp, lineHeight = 24.sp)
                        }
                        if (index < minOf(parts.lastIndex, 2)) {
                            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null,
                                Modifier.align(Alignment.BottomEnd).offset(x = 9.dp, y = (-21).dp).size(19.dp),
                                tint = MaterialTheme.colorScheme.secondary)
                        }
                    }
                }
            }
        } else {
            Row(Modifier.fillMaxWidth().padding(vertical = if (short) 14.dp else 21.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                typeSymbol(guidance.trainingType)?.takeUnless { actualLog?.status in listOf("rested", "skipped") }?.let {
                    InkMark(it, Modifier.weight(1f).height(if (short) 104.dp else 138.dp))
                }
                Column(Modifier.weight(2.3f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text(when {
                        welcome -> guidance.title + (minutes?.let { " · 约 $it 分钟" } ?: "")
                        actual -> actualLog?.feedbackLabel() ?: "已记到今天的日历"
                        unavailable -> "这套方案还没同步"
                        guidance.source == GuidanceSource.FORMAL_PLAN -> "今天的安排"
                        else -> "按自己的节奏来"
                    }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    val note = when {
                        welcome -> "本地建议，尚未确认"
                        unavailable -> "先同步方案，或请教练核对动作。"
                        actual -> actualLog?.notes?.takeIf { it != actualLog.subjectiveResult }
                        else -> guidance.note
                    }
                    if (!note.isNullOrBlank()) Text(note, style = MaterialTheme.typography.bodyMedium,
                        maxLines = 4, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (guidance.movementIds.isNotEmpty()) MovementLinks(guidance.movementIds)
                    else if (!actual) MovementBrowser()
                }
            }
        }
    }
}

internal fun TrainingLog.feedbackLabel(): String {
    val feeling = subjectiveResult?.takeIf { it.isNotBlank() }
    val rating = perceivedEffort?.let { "体感强度 $it/10" }
    return listOfNotNull(feeling, rating).joinToString(" · ").ifBlank { "已记到今天的日历" }
}

@Composable
internal fun InkTodayDock(
    guidance: TodayGuidance?,
    routine: RoutineTemplate?,
    welcome: Boolean,
    noRoutine: Boolean,
    actualLog: TrainingLog?,
    onSettings: () -> Unit,
    onData: () -> Unit,
    onPlanning: () -> Unit,
    onTraining: () -> Unit,
    onRecordDay: () -> Unit,
    onPreview: () -> Unit,
    onReview: () -> Unit,
) {
    val actual = guidance?.source == GuidanceSource.ACTUAL
    val compact = androidx.compose.ui.platform.LocalWindowInfo.current.containerSize.height < 660 * LocalDensity.current.density ||
        LocalDensity.current.fontScale > 1.3f
    Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp)
        .testTag("today-destination-bar").padding(bottom = if (compact) 4.dp else 14.dp)) {
        HorizontalDivider()
        Row(Modifier.fillMaxWidth().padding(top = if (compact) 0.dp else 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f).clickable(onClick = onPlanning, role = Role.Button)
                .heightIn(min = 48.dp).testTag("today-open-planning").padding(start = 4.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                CoachSignal(Modifier.size(28.dp))
                Text("身刻教练", fontWeight = FontWeight.Black, fontSize = 19.sp, lineHeight = 24.sp)
            }
            TextButton(onClick = onData, modifier = Modifier.heightIn(min = 48.dp).testTag("today-open-data")) {
                Text("进展", fontWeight = FontWeight.Bold)
            }
            TextButton(onClick = onSettings, modifier = Modifier.heightIn(min = 48.dp).testTag("today-open-settings")) {
                Icon(Icons.Rounded.Settings, null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(4.dp))
                Text("设置", fontWeight = FontWeight.Bold)
            }
        }
        if (!compact) {
            val prompt = when {
                welcome -> "说说你的目标和每周有空的时间。"
                actualLog != null && !actualLog.isWorkout() -> "今天感觉怎么样？"
                actualLog?.perceivedEffort != null || !actualLog?.subjectiveResult.isNullOrBlank() -> "接下来想调整哪里？"
                actual -> "今天练完感觉怎么样？"
                routine != null -> guidance?.note?.takeIf { it.isNotBlank() } ?: "想调整强度或时间，随时告诉我。"
                else -> "聊聊你的目标和今天有多少时间。"
            }
            Row(Modifier.fillMaxWidth().clickable(onClick = onPlanning, role = Role.Button)
                .heightIn(min = 44.dp).padding(start = 4.dp, end = 5.dp, bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(prompt, Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyLarge)
                Text(if (welcome) "聊聊 ↗" else "接着聊 ↗", style = MaterialTheme.typography.bodyMedium)
            }
        }
        if (guidance != null) {
            Row(Modifier.fillMaxWidth().padding(top = if (compact) 0.dp else 8.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (routine != null) {
                    TextButton(onClick = onPreview, modifier = Modifier.testTag("today-plan-preview")) {
                        Text("看动作", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null)
                    }
                } else if (TodayPrimaryActionResolver.resolve(guidance) == TodayPrimaryAction.RECORD_DAY) {
                    TextButton(onRecordDay, Modifier.testTag("today-record-day")) {
                        Text("记实际情况", fontWeight = FontWeight.Bold)
                    }
                } else {
                    TextButton(onData) { Text("查看记录") }
                }
                when {
                    actual -> InkButton("看简评", onReview, Modifier.weight(1f))
                    routine != null -> InkButton("开始训练", onTraining, Modifier.weight(1f).testTag("today-start-plan"), play = true)
                    noRoutine -> InkButton(if (welcome) "和教练聊聊" else "找教练安排", onPlanning,
                        Modifier.weight(1f).testTag("today-coach-plan"))
                    else -> InkButton("选择训练", onTraining, Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
internal fun InkRoutineSheet(
    routine: RoutineTemplate, initial: Int, onExit: () -> Unit, onStart: (() -> Unit)?, onAdjust: () -> Unit,
) {
    val phases = remember(routine) { routine.inkOverview() }
    val timed = remember(routine) { expandRoutine(routine).groupBy { it.sourceStepId } }
    var open by remember(routine) { mutableIntStateOf(initial) }
    ShenkModalBottomSheet(onDismissRequest = onExit) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 19.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(routine.title, Modifier.weight(1f), style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Black)
                TextButton(onClick = onExit) { Text("关闭") }
            }
            Text("${inkDuration(phases.sumOf { it.seconds })} · ${routine.steps.size} 个环节",
                style = MaterialTheme.typography.titleMedium)
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
                phases.forEachIndexed { i, part ->
                    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = { open = if (open == i) -1 else i })
                        .padding(vertical = 14.dp), horizontalArrangement = Arrangement.spacedBy(14.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        InkMark(part.symbol, Modifier.size(51.dp), i + 1)
                        Text(part.title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Black)
                        Text(inkDuration(part.seconds), color = MaterialTheme.colorScheme.secondary)
                    }
                    if (open == i) part.steps.forEach { step ->
                        val movement = MovementLibrary.step(step.raw)
                        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(step.name, fontWeight = FontWeight.Bold)
                                Text(listOfNotNull(inkDuration(timed[step.stepId]?.sumOf { it.seconds } ?: step.durationSeconds),
                                    step.dose?.takeIf(String::isNotBlank)).joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.secondary)
                            }
                            if (movement != null) MovementLink(movement.id, showTitle = false)
                        }
                    }
                    HorizontalDivider()
                }
            }
            Row(Modifier.fillMaxWidth().padding(vertical = 14.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                TextButton(onAdjust) { Text("找教练调整 ↗") }
                if (onStart != null) InkButton("进入计时器", onStart, Modifier.weight(1f), play = true)
            }
        }
    }
}
