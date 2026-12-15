package io.s2qtech.shenk

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.s2qtech.shenk.model.CoachRequest
import io.s2qtech.shenk.model.CoachResult
import io.s2qtech.shenk.model.RoutineTemplate
import io.s2qtech.shenk.model.coachQuestions
import io.s2qtech.shenk.sync.CoachGenerationFailed
import io.s2qtech.shenk.sync.DailyReviewRepository
import io.s2qtech.shenk.sync.PlanCollaborationRepository
import io.s2qtech.shenk.sync.SyncScheduler
import io.s2qtech.shenk.model.text
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.launch
import java.io.IOException

@Composable
internal fun CoachWorkspace(
    plans: PlanCollaborationRepository,
    reviews: DailyReviewRepository,
    onBack: () -> Unit,
    backLabel: String = "返回计划",
) {
    val context = LocalContext.current
    val routines by remember(plans) { plans.observeCoachRoutines() }.collectAsState(emptyList())
    val goals by remember(plans) { plans.observeCoachGoals() }.collectAsState(emptyList())
    CoachForm(goals, routines, onBack, backLabel, reviews::propose,
        confirm = { draft ->
            val applied = plans.confirmCoachDraft(draft)
            // An unavailable scheduler must not hide a successful transaction. The outbox persists.
            runCatching { SyncScheduler(context).enqueue() }
            applied.batchId
        },
        undo = { id ->
            plans.undoLatest(expectedBatchId = id)
            runCatching { SyncScheduler(context).enqueue() }
        },
    )
}

@Composable
internal fun CoachForm(
    goals: List<String>,
    routines: List<RoutineTemplate>,
    onBack: () -> Unit,
    backLabel: String,
    generate: suspend (CoachRequest, Boolean) -> CoachResult,
    confirm: suspend (CoachResult.Draft) -> String,
    undo: suspend (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current
    val scroll = rememberScrollState()
    var isGoal by remember { mutableStateOf(true) }
    var routineId by remember { mutableStateOf<String?>(null) }
    val routine = routines.firstOrNull { it.id == routineId }
    var expanded by remember { mutableStateOf(false) }
    var input by remember { mutableStateOf("") }
    var question by remember { mutableStateOf<String?>(null) }
    var answer by remember { mutableStateOf("") }
    var draft by remember { mutableStateOf<CoachResult.Draft?>(null) }
    var applied by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var retryFailed by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }

    fun clearReply() {
        question = null
        answer = ""
        error = null
        retryFailed = false
        draft = null
    }

    fun runAction(work: suspend () -> Unit) {
        if (busy) return
        keyboard?.hide()
        busy = true
        error = null
        scope.launch {
            try {
                work()
            } catch (_: TimeoutCancellationException) {
                error = "暂时没收到结果。保留原需求重试，会继续查询同一份草案。"
            } catch (e: CancellationException) {
                throw e
            } catch (e: CoachGenerationFailed) {
                retryFailed = true
                error = when (e.code) {
                    "coach_more_information_needed" -> "信息还不够，请把目标、时长或限制写进需求再试。"
                    "ai_provider_execution_uncertain" -> "没有收到模型的最终结果。重新生成可能会再次计费。"
                    "ai_provider_proposal_invalid" -> "这次草案不完整。可以写清要保留的动作，再试一次。"
                    else -> "模型未能生成草案。请检查 AI 服务，或稍后重试。"
                }
            } catch (_: IOException) {
                error = "连接中断，需求仍在这里。联网后可继续查询。"
            } catch (e: Exception) {
                error = when (e.message) {
                    "ai_key_missing", "cloud_not_configured" -> "请先在设置中连接身刻云端并配置 AI 服务。"
                    "coach_context_too_large", "unsupported_coach_boundaries" -> "当前资料无法完整带入，请在计划中使用近期复盘和导入。"
                    "coach_conflict" -> "这份记录有同步冲突，请先在设置中处理。"
                    "coach_stale" -> {
                        clearReply()
                        "生成后记录已变化，或这份草案已处理。请按最新记录重新生成。"
                    }
                    else -> when {
                        applied != null -> "最近的记录已经变化，无法安全撤销。"
                        draft != null -> "这份草案没有保存成功。请检查记录后重试。"
                        else -> "暂时无法生成可用的调整，请补充具体的目标或动作后再试。"
                    }
                }
            } finally {
                busy = false
            }
        }
    }

    BackHandler {
        if (!busy) {
            if (draft != null && applied == null) clearReply() else onBack()
        }
    }
    Column(
        Modifier.fillMaxWidth().imePadding().verticalScroll(scroll).padding(start = 22.dp, end = 22.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        val preview = draft
        val batch = applied
        when {
            batch != null -> {
                PlanningSubpageHeader("已保存到本机", if (isGoal) "新目标从今天起生效。" else
                    "新版已加入训练库，原方案和既有日历安排仍保留。", onBack, backLabel)
                OutlinedButton(onClick = { runAction {
                    undo(batch)
                    applied = null
                    input = ""
                    clearReply()
                    error = "已撤销本次调整。"
                } }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("撤销本次调整") }
                Button(onClick = onBack, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("完成") }
            }
            preview != null -> {
                PlanningSubpageHeader("确认调整", preview.explanation, { if (!busy) clearReply() }, "返回修改")
                Text(if (isGoal) "个人目标" else preview.context.source?.data?.text("title").orEmpty(),
                    style = MaterialTheme.typography.titleLarge)
                CoachItems("当前", preview.before, "暂无目标")
                CoachItems("调整后", preview.after, "", highlight = true)
                if (preview.removed.isNotEmpty()) {
                    Text("新版不再包含", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.error)
                    preview.removed.forEach { Text(it) }
                }
                val endDate = preview.context.source?.data?.text("effectiveTo")
                Text(if (isGoal && endDate != null) "确认后新目标从今天起生效，沿用结束日 $endDate，保留历史版本。"
                    else if (isGoal) "确认后新目标从今天起生效，保留过去的目标记录。"
                    else "另存为新版，保留原方案和日历安排。",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Button(onClick = { runAction { applied = confirm(preview); scroll.scrollTo(0) } }, shape = MaterialTheme.shapes.small,
                    enabled = !busy, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("coach-confirm")) {
                    Text(if (busy) "正在保存…" else if (isGoal) "确认启用新目标" else "确认保存为新版")
                }
                TextButton(onClick = onBack, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("放弃草案") }
            }
            else -> {
                PlanningSubpageHeader("身刻教练", "先看调整前后的变化，确认后再生效。", onBack, backLabel)
                CoachTaskSelector(isGoal, !busy) { next ->
                    if (isGoal != next) { isGoal = next; input = ""; clearReply() }
                }
                if (isGoal) {
                    CoachItems("当前目标", goals, "还没有目标，可以从每周想练几次开始。")
                } else if (routines.isEmpty()) {
                    Text("暂时没有可调整的方案。请先同步训练库，或从计划中导入方案。")
                } else {
                    Box {
                        FilledTonalButton(onClick = { expanded = true }, shape = MaterialTheme.shapes.small,
                            enabled = !busy, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                            Text(routine?.let { "${it.title} · ${it.version}" } ?: "选择训练方案", Modifier.weight(1f))
                            Icon(Icons.Rounded.KeyboardArrowDown, null)
                        }
                        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                            routines.forEach { option ->
                                DropdownMenuItem(text = { Text("${option.title} · ${option.version}") },
                                    onClick = { routineId = option.id; expanded = false; clearReply() })
                            }
                        }
                    }
                    routine?.let { Text(it.steps.joinToString("、") { step -> step.name },
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
                OutlinedTextField(value = input, onValueChange = {
                    if (it.length <= 300) { input = it; clearReply() }
                }, enabled = !busy, minLines = 3, maxLines = 6, shape = MaterialTheme.shapes.small,
                    colors = OutlinedTextFieldDefaults.colors(
                        unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                        focusedContainerColor = MaterialTheme.colorScheme.surface,
                        unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant,
                    ),
                    label = { Text("想怎么调整？") },
                    placeholder = { Text(if (isGoal) "比如，每周想步行三次，每次二十分钟" else "比如，把拉伸移到最后，每侧改为三十秒") },
                    supportingText = { Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) { Text("${input.length} / 300") } },
                    modifier = Modifier.fillMaxWidth().testTag("coach-input"))
                question?.let { code ->
                    Text(coachQuestions.getValue(code), fontWeight = FontWeight.Medium)
                    OutlinedTextField(value = answer, enabled = !busy,
                        onValueChange = { if (it.length <= 160) { answer = it; error = null; retryFailed = false } },
                        label = { Text("补充信息") }, modifier = Modifier.fillMaxWidth().testTag("coach-answer"))
                }
                Text("结合近 14 天训练与状态、30 天测量趋势、目标和限制。不会发送聊天历史。",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Button(
                    enabled = !busy && input.isNotBlank() && (isGoal || routine != null) && (question == null || answer.isNotBlank()),
                    onClick = {
                        val request = CoachRequest(input.trim(), if (isGoal) null else routineId, question, answer.trim().ifEmpty { null })
                        runAction {
                            when (val result = generate(request, retryFailed)) {
                                is CoachResult.Draft -> { draft = result; scroll.scrollTo(0) }
                                is CoachResult.Clarify -> { question = result.code; answer = ""; retryFailed = false }
                                CoachResult.OutOfScope -> error = "我只帮你调整运动目标和训练动作。请描述你想改变的内容。"
                            }
                        }
                    },
                    shape = MaterialTheme.shapes.small,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("coach-generate"),
                ) {
                    Text(if (busy) "正在整理草案…" else if (retryFailed) "重新生成草案" else "生成调整草案")
                    Spacer(Modifier.width(8.dp))
                    if (busy) CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                    else Icon(Icons.AutoMirrored.Rounded.ArrowForward, null, Modifier.size(18.dp))
                }
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("coach-message")) }
    }
}

@Composable
private fun CoachItems(label: String, items: List<String>, empty: String, highlight: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    Surface(color = if (highlight) colors.primaryContainer else colors.surface,
        shape = MaterialTheme.shapes.medium, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 13.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = colors.secondary)
            if (items.isEmpty()) Text(empty, style = MaterialTheme.typography.bodyMedium)
            items.forEachIndexed { index, line ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Surface(shape = CircleShape, color = if (highlight) colors.primary else colors.secondaryContainer) {
                        Box(Modifier.sizeIn(minWidth = 24.dp, minHeight = 24.dp), contentAlignment = Alignment.Center) {
                            Text("${index + 1}", style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 4.dp))
                        }
                    }
                    Text(line, style = MaterialTheme.typography.bodyLarge, color = colors.onSurface,
                        fontWeight = if (highlight) FontWeight.SemiBold else FontWeight.Normal)
                }
            }
        }
    }
}

@Composable
private fun CoachTaskSelector(goals: Boolean, enabled: Boolean, onSelect: (Boolean) -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(shape = MaterialTheme.shapes.small, color = colors.surfaceContainerHigh) {
        Row(Modifier.fillMaxWidth().selectableGroup().padding(4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            listOf(true, false).forEach { goal ->
                val active = goal == goals
                Surface(Modifier.weight(1f).clip(MaterialTheme.shapes.extraSmall)
                    .selectable(active, enabled = enabled, role = Role.Tab) { onSelect(goal) },
                    color = if (active) colors.surface else androidx.compose.ui.graphics.Color.Transparent,
                    contentColor = if (active) colors.primary else colors.secondary) {
                    Row(Modifier.heightIn(min = 48.dp).padding(horizontal = 5.dp),
                        horizontalArrangement = Arrangement.spacedBy(7.dp, Alignment.CenterHorizontally),
                        verticalAlignment = Alignment.CenterVertically) {
                        Icon(if (goal) Icons.Rounded.Flag else Icons.Rounded.Layers, null, Modifier.size(18.dp))
                        Text(if (goal) "个人目标" else "训练动作", style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
        }
    }
}
