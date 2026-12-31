package io.s2qtech.shenk

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.ui.Alignment
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import io.s2qtech.shenk.model.CoachMemory
import io.s2qtech.shenk.model.GoalMilestone
import io.s2qtech.shenk.model.CoachNote
import io.s2qtech.shenk.model.CoachTurn
import io.s2qtech.shenk.model.OutlookPreview
import kotlinx.serialization.json.JsonObject
import io.s2qtech.shenk.model.coachMemoryLabels
import java.time.LocalDate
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
private fun CoachSources(label: String) {
    val linkStyle = SpanStyle(color = MaterialTheme.colorScheme.primary, textDecoration = TextDecoration.Underline)
    Text(buildAnnotatedString {
        var cursor = 0
        // Only validated numeric identifiers can produce an outbound link.
        Regex("[0-9]{6,9}").findAll(label).forEach { id ->
            append(label.substring(cursor, id.range.first))
            withLink(LinkAnnotation.Url("https://pubmed.ncbi.nlm.nih.gov/${id.value}/")) {
                withStyle(linkStyle) { append(id.value) }
            }
            cursor = id.range.last + 1
        }
        append(label.substring(cursor))
    }, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
internal fun CoachWorkspace(
    plans: PlanCollaborationRepository,
    reviews: DailyReviewRepository,
    onBack: () -> Unit,
    backLabel: String = "返回今日",
    initialMessage: String = "",
    focusDate: java.time.LocalDate? = null,
    openProgress: Boolean = false,
    addProgressOnOpen: Boolean = false,
) {
    val context = LocalContext.current
    var settings by remember { mutableStateOf(false) }
    var model by remember { mutableStateOf<String?>(null) }
    var configured by remember { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(reviews, settings) {
        if (!settings) {
            val profile = runCatching { reviews.providerSettings() }.getOrNull()
            model = profile?.model
            configured = profile?.configured == true && runCatching { reviews.hasProviderKey() }.getOrDefault(false)
        }
    }
    val routines by remember(plans) { plans.observeCoachRoutines() }.collectAsState(emptyList())
    val goals by remember(plans) { plans.observeCoachGoals() }.collectAsState(emptyList())
    val latest by remember(plans) { plans.observeImportStatus() }.collectAsState(null)
    val memories by remember(plans) { plans.observeCoachMemories() }.collectAsState(emptyList())
    val progress by remember(plans) { plans.observeProgress() }.collectAsState(emptyList())
    val goalRef by remember(plans) { plans.observeGoalRef() }.collectAsState(null)
    val cycleLines by remember(plans) { plans.observeCycleLines() }.collectAsState(emptyList())
    val recent by remember(plans) { plans.observeLatestSession() }.collectAsState(null)
    val shorter by remember(plans) { plans.observeShortSessions() }.collectAsState(0)
    CoachForm(goals, routines, onBack, backLabel, reviews::propose,
        memories = memories, shortSessions = shorter,
        progress = progress, previewGoal = plans::lifeGoal, goalRef = goalRef, recent = recent, cycleLines = cycleLines,
        confirmOutlook = { estimate ->
            plans.addProgress(estimate.summary, preview = estimate)
            runCatching { SyncScheduler(context).enqueue() }
        },
        addProgress = { summary ->
            plans.addProgress(summary)
            runCatching { SyncScheduler(context).enqueue() }
        },
        removeProgress = { node ->
            plans.removeProgress(node)
            runCatching { SyncScheduler(context).enqueue() }
        },
        updateMemory = { note, expected ->
            plans.updateMemory(note, expected)
            runCatching { SyncScheduler(context).enqueue() }
        },
        providerModel = model, providerReady = configured,
        openProgress = openProgress,
        addProgressOnOpen = addProgressOnOpen,
        onSettings = { settings = true },
        initialMessage = initialMessage, focusDate = focusDate, lastBatch = latest?.takeIf { it.canUndo }?.latestBatchId,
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
    if (settings) {
        ShenkModalBottomSheet(onDismissRequest = { settings = false }) {
            var feedback by remember { mutableStateOf("") }
            Column {
                TextButton(onClick = { settings = false }, modifier = Modifier.padding(horizontal = 14.dp)) { Text("返回对话") }
                if (feedback.isNotBlank()) Text(feedback, modifier = Modifier.padding(horizontal = 22.dp))
                AiProviderSettingsSheet(reviews, onMessage = { feedback = it })
            }
        }
    }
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
    initialMessage: String = "",
    focusDate: java.time.LocalDate? = null,
    lastBatch: String? = null,
    providerModel: String? = null,
    providerReady: Boolean? = null,
    onSettings: (() -> Unit)? = null,
    memories: List<CoachMemory> = emptyList(),
    shortSessions: Int = 0,
    updateMemory: (suspend (CoachNote?, CoachMemory?) -> Unit)? = null,
    progress: List<GoalMilestone> = emptyList(),
    previewGoal: (suspend (String) -> CoachResult.Draft)? = null,
    addProgress: (suspend (String) -> Unit)? = null,
    removeProgress: (suspend (GoalMilestone) -> Unit)? = null,
    goalRef: String? = null,
    recent: JsonObject? = null,
    cycleLines: List<String> = emptyList(),
    openProgress: Boolean = false,
    addProgressOnOpen: Boolean = false,
    confirmOutlook: (suspend (OutlookPreview) -> Unit)? = null,
) {
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    val scroll = rememberScrollState()
    var choosing by remember { mutableStateOf(false) }
    var topic by remember { mutableStateOf<String?>(null) }
    var turns by remember { mutableStateOf(emptyList<Pair<String, CoachResult.Advice>>()) }
    var edit by remember { mutableStateOf<MemoryEdit?>(null) }
    var showMemories by remember { mutableStateOf(false) }
    var showProgress by remember { mutableStateOf(openProgress) }
    var entry by remember { mutableStateOf(if (addProgressOnOpen && addProgress != null) ProgressEdit(false) else null) }
    var removing by remember { mutableStateOf<GoalMilestone?>(null) }
    var goalCandidate by remember { mutableStateOf<CoachResult.Advice?>(null) }
    var undoPrompt by remember { mutableStateOf<String?>(null) }
    var routineId by remember { mutableStateOf<String?>(null) }
    val routine = routines.firstOrNull { it.id == routineId }
    var expanded by remember { mutableStateOf(false) }
    var input by remember { mutableStateOf(initialMessage) }
    var question by remember { mutableStateOf<String?>(null) }
    var answer by remember { mutableStateOf("") }
    var draft by remember { mutableStateOf<CoachResult.Draft?>(null) }
    var applied by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var failedReport by remember { mutableStateOf<String?>(null) }
    var retryFailed by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }

    fun clearReply() {
        question = null
        answer = ""
        error = null
        retryFailed = false
        draft = null
        goalCandidate = null
    }

    fun discardDraft() {
        val abandoned = draft
        val request = abandoned?.context?.request
        if (request?.dialog == true && goalCandidate == null) {
            topic = request.request
            val sent = listOfNotNull(request.request,request.answer).joinToString(" ")
            val response = CoachResult.Advice("这次调整尚未确认。",
                outlook = abandoned.outlook, note = abandoned.note, previous = abandoned.previous, spokenOn = abandoned.context.date)
            turns = (turns + (sent to response)).takeLast(3)
        }
        clearReply()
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
                error = "暂时没收到回复。直接重试会继续查询本次请求。"
            } catch (e: CancellationException) {
                throw e
            } catch (e: CoachGenerationFailed) {
                retryFailed = true
                if (e.code in setOf("ai_provider_proposal_invalid","ai_provider_output_truncated") &&
                    !Regex("""https?:|密钥|密码|令牌|迁移码|系统提示|sk-|Bearer\s""", RegexOption.IGNORE_CASE).containsMatchIn(input))
                    failedReport = input.trim().take(300)
                error = when (e.code) {
                    "coach_more_information_needed" -> "信息还不够，请把目标、时长或限制写进需求再试。"
                    "ai_provider_execution_uncertain" -> "没有收到模型的最终结果。重新生成可能会再次计费。"
                    "ai_provider_proposal_invalid", "ai_provider_output_truncated" -> "教练的回复不完整，这次没有改动。原话还在，可以直接重试。"
                    else -> "教练暂时无法回复。请检查 AI 服务，或稍后重试。"
                }
            } catch (_: IOException) {
                error = "连接中断，需求仍在这里。联网后可继续查询。"
            } catch (e: Exception) {
                error = when (e.message) {
                    "coach_secret" -> "消息中可能包含密钥，请移除后再发送。"
                    "coach_goal_count" -> "请先整理当前目标，避免重复或超过 24 项。"
                    "ai_key_missing", "ai_provider_missing" -> "请先在教练设置中配置本机模型。"
                    "cloud_not_configured" -> "请先在今日页连接身刻云端。"
                    "coach_context_too_large", "unsupported_coach_boundaries" -> "资料太长，暂时无法完整分析。请检查当前目标和训练方案。"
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

    entry?.let { item ->
        ProgressDialog(item, busy, error, close = { entry = null }) { summary ->
            runAction {
                if (item.goal) {
                    draft = try { requireNotNull(previewGoal)(summary) }
                    catch (e: IllegalArgumentException) {
                        if (e.message == "coach_goal_count") throw e
                        error = "请检查目标是否已有相同内容，或去掉特殊符号后再试。"
                        return@runAction
                    }
                    goalCandidate = item.source
                    scroll.scrollTo(0)
                } else {
                    requireNotNull(addProgress)(summary)
                    turns = turns.map { if (it.second === item.source) it.first to it.second.copy(note = null) else it }
                    error = "已记录阶段进展。"
                }
                entry = null
                showProgress = false
            }
        }
    }
    removing?.let { node ->
        AlertDialog(onDismissRequest = { removing = null }, title = { Text("删除这条进展？") },
            text = { Text(node.summary + "\n\n本次对话也会清空。目标和训练记录会保留。") },
            confirmButton = { TextButton(onClick = {
                removing = null
                runAction {
                    requireNotNull(removeProgress)(node)
                    turns = emptyList()
                    failedReport = null
                    topic = null
                    input = ""
                    routineId = null
                    choosing = false
                    clearReply()
                }
            }) { Text("确认删除") } },
            dismissButton = { TextButton(onClick = { removing = null }) { Text("取消") } })
    }
    edit?.let { item ->
        MemoryDialog(item, close = { edit = null }) { changed ->
            edit = null
            runAction {
                requireNotNull(updateMemory)(changed, item.before)
                showMemories = false
                if (item.before != null && !item.suggestion) {
                    turns = emptyList()
                    failedReport = null
                    input = ""
                    topic = null
                    routineId = null
                    choosing = false
                    clearReply()
                } else {
                    turns = turns.map { (sent, reply) ->
                        sent to if (reply.note?.slot == item.note.slot) reply.copy(note = null) else reply
                    }
                }
                error = if (changed == null) "已忘记这条信息，并清空本次对话。" else "已记住，随时可以修改或忘记。"
            }
        }
    }
    undoPrompt?.let { id ->
        AlertDialog(onDismissRequest = { undoPrompt = null },
            title = { Text("撤销最近一次调整？") },
            text = { Text("恢复调整前的安排，已记录的训练不会改变。") },
            confirmButton = { TextButton(onClick = {
                undoPrompt = null
                runAction { undo(id); clearReply(); error = "已撤销最近一次调整。" }
            }) { Text("确认撤销") } },
            dismissButton = { TextButton(onClick = { undoPrompt = null }) { Text("取消") } })
    }
    LaunchedEffect(turns.lastOrNull(), question, choosing, error) {
        if (error != null || question != null || turns.isNotEmpty() || choosing) scroll.animateScrollTo(scroll.maxValue)
    }
    BackHandler {
        if (!busy) {
            if (draft != null && applied == null) discardDraft() else onBack()
        }
    }
    val preview = draft
    val batch = applied
    Column(Modifier.fillMaxWidth().imePadding().padding(horizontal = 18.dp)) {
        if (preview == null && batch == null) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onBack, enabled = !busy, modifier = Modifier.testTag("planning-subpage-back")) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, backLabel)
                }
                CoachSignal(Modifier.size(27.dp))
                Spacer(Modifier.width(8.dp))
                Text("身刻教练", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Black)
                if (onSettings != null) TextButton({
                    focus.clearFocus()
                    keyboard?.hide()
                    onSettings()
                }, enabled = !busy) { Text("教练设置") }
            }
            HorizontalDivider()
        }
        Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(scroll).padding(bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(11.dp)) {
            val schedule = preview?.patch?.let { "dailyPlanItems" in it || "planAdjustments" in it } == true
            val isGoal = !schedule && preview?.context?.goals == true
            when {
                batch != null -> {
                    PlanningSubpageHeader("已保存到本机", if (schedule) "日历已更新，训练记录不变。" else if (isGoal) "新目标从今天起生效。" else
                        "新版已加入训练库，原方案和既有日历安排仍保留。", onBack, backLabel)
                    MovementLinks(preview?.demonstrations.orEmpty().flatten().distinct())
                    OutlinedButton(onClick = { runAction {
                        undo(batch)
                        applied = null
                        input = ""
                        clearReply()
                        error = "已撤销本次调整。"
                    } }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("撤销本次调整") }
                    TextButton(onClick = {
                        topic = preview?.context?.request?.request
                        val saved = if (schedule) "已更新日历" else if (isGoal) "新目标已生效" else "已保存新版动作方案"
                        val sent = preview?.context?.request?.request ?: input
                        val text = if (schedule && preview?.context?.request?.astraHigh == true && !preview.lead.isNullOrBlank())
                            saved + "\n" + preview.lead else saved
                        turns = (turns.map { if (it.second === goalCandidate) it.first to it.second.copy(note = null) else it } +
                            (sent to CoachResult.Advice(text, outlook = preview?.outlook, spokenOn = preview?.context?.date,
                                note = preview?.note, previous = preview?.previous))).takeLast(3)
                        applied = null
                        input = ""
                        routineId = null
                        choosing = false
                        clearReply()
                    }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("继续聊") }
                    Button(onClick = onBack, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("完成") }
                }
                preview != null -> {
                    PlanningSubpageHeader("确认调整", preview.explanation, { if (!busy) discardDraft() }, "返回修改")
                    preview.coachModel?.let { Text("智能 · " + it, style = MaterialTheme.typography.labelMedium) }
                    preview.lookupLabel?.let { CoachSources(it) }
                    preview.lead?.let {
                        Text(it, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.testTag("coach-draft-lead"))
                    }
                    preview.note?.let { Text("处理日历后可单独确认" + coachMemoryLabels[it.slot] + " · " + it.summary) }
                    preview.outlook?.let {
                        Text("目标复评 · " + it.summary)
                        Text(it.outlook.label(LocalDate.now()) + " · " + it.outlook.condition)
                        Text("处理日历草案后，继续聊可单独确认复评。", style = MaterialTheme.typography.bodySmall)
                    }
                    Text(if (schedule) "日历安排" else if (isGoal) "个人目标" else preview.context.source?.data?.text("title").orEmpty(),
                        style = MaterialTheme.typography.titleLarge)
                    preview.weekChanges.forEach { Text(it, style = MaterialTheme.typography.bodyMedium) }
                    CoachItems("当前", preview.before, "暂无目标")
                    CoachItems("调整后", preview.after, "", highlight = true, demonstrations = preview.demonstrations)
                    if (preview.removed.isNotEmpty()) {
                        Text("新版不再包含", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.error)
                        preview.removed.forEach { Text(it) }
                    }
                    val endDate = preview.context.source?.data?.text("effectiveTo")
                    Text(if (schedule) "只调整列出的日期。改动当天安排会解除原方案关联，保留原训练方案。" else if (isGoal && endDate != null) "确认后新目标从今天起生效，沿用结束日 $endDate，保留历史版本。"
                        else if (isGoal) "确认后新目标从今天起生效，保留过去的目标记录。"
                        else "另存为新版，保留原方案和日历安排。",
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(onClick = { runAction { applied = confirm(preview); scroll.scrollTo(0) } }, shape = MaterialTheme.shapes.small,
                        enabled = !busy, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("coach-confirm")) {
                        Text(if (busy) "正在保存…" else if (schedule) "确认更新日历" else if (isGoal) "确认启用新目标" else "确认保存为新版")
                    }
                    TextButton(onClick = { discardDraft(); input = "" }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("放弃草案") }
                }
                else -> {
                    if (focusDate != null) Text("${focusDate.monthValue} 月 ${focusDate.dayOfMonth} 日的训练",
                        style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.tertiary)
                    val due = memories.firstOrNull { it.note.reviewOn?.let { day -> day <= LocalDate.now() } == true &&
                        !(it.note.slot == "goal" && goals.any { g -> g.startsWith("生活目标 ") } || it.note.slot == "milestone" && progress.isNotEmpty()) }
                    if (previewGoal != null && addProgress != null) {
                        TextButton(onClick = { showProgress = !showProgress }, enabled = !busy, modifier = Modifier.testTag("coach-progress")) {
                            Text(if (showProgress) "收起目标与进展" else "目标与进展 · " + progress.size)
                        }
                        if (showProgress) {
                            if (goals.isNotEmpty()) Text(goals.joinToString("、"))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { entry = ProgressEdit(true) }, enabled = !busy) { Text("设置生活目标") }
                                OutlinedButton(onClick = { entry = ProgressEdit(false) }, enabled = !busy) { Text("记录进展") }
                            }
                            progress.asReversed().forEach { node ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Text(node.confirmedOn.toString() + " 确认", style = MaterialTheme.typography.labelMedium)
                                        Text(node.summary)
                                        node.outlook?.let { Text(it.label(LocalDate.now()) + " · " + it.condition,
                                            style = MaterialTheme.typography.bodySmall) }
                                    }
                                    if (removeProgress != null) TextButton(enabled = !busy, onClick = { removing = node }) { Text("删除") }
                                }
                            }
                        }
                    }
                    if (updateMemory != null && memories.isNotEmpty()) {
                        TextButton(onClick = { showMemories = !showMemories }, enabled = !busy, modifier = Modifier.testTag("coach-memories")) {
                            Text(if (showMemories) "收起教练记忆" else "教练记忆 · " + memories.size)
                        }
                        if (showMemories) memories.forEach { memory ->
                            OutlinedButton(onClick = { edit = MemoryEdit(memory.note, memory, false) }, enabled = !busy,
                                modifier = Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.medium) {
                                Text(coachMemoryLabels[memory.note.slot] + " · " + memory.note.summary, Modifier.weight(1f))
                                Text("修改")
                            }
                        }
                    }
                    if (providerReady == false && onSettings != null) {
                        FilledTonalButton(onClick = onSettings, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                            CoachSignal(Modifier.size(23.dp))
                            Text("  设置教练与模型")
                        }
                    } else if (turns.isEmpty() && input.isBlank() && !choosing && focusDate == null && due != null) {
                        Text("上次约好回来看看「" + due.note.summary + "」。这段时间实际做起来怎么样？")
                    } else if (turns.isEmpty() && input.isBlank() && !choosing && focusDate == null && shortSessions >= 2) {
                        Text("这七天有 " + shortSessions + " 次练了短版。最近时间比较紧，还是原来的量有点吃力？")
                    } else if (turns.isEmpty() && goals.isEmpty() && input.isBlank() && !choosing) {
                        Text("你最近最想练成哪件事？")
                    }
                    if (goals.isNotEmpty() && !choosing && !showProgress) {
                        val today = LocalDate.now()
                        val prior = progress.lastOrNull { goalRef != null && it.outlook?.goalRef == goalRef && it.confirmedOn <= today }
                        val latest = recent?.text("date")
                        val dueReview = prior?.outlook?.due(today) == true
                        val changed = latest != null && (prior == null || latest > prior.confirmedOn.toString())
                        if (turns.isEmpty() || dueReview && turns.none { it.second.outlook != null }) {
                            prior?.outlook?.let {
                                Text(it.label(today), style = MaterialTheme.typography.titleSmall)
                                Text(it.condition, style = MaterialTheme.typography.bodyMedium)
                            }
                            if (turns.isEmpty()) cycleLines.forEach {
                                Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            if (changed && recent != null) {
                                val facts = listOfNotNull(
                                    recent.text("distanceKm")?.toDoubleOrNull()?.takeIf { it.isFinite() && it >= 0 }?.let { "$it 公里" },
                                    recent.text("durationSec")?.toLongOrNull()?.takeIf { it >= 0 }?.takeIf { it <= Int.MAX_VALUE }?.let { inkDuration(it.toInt()) }
                                )
                                if (facts.isNotEmpty()) Text("最近训练 $latest · " + facts.joinToString(" · "), style = MaterialTheme.typography.bodyMedium)
                            }
                            if (dueReview || changed) Text(if (dueReview) "复评时间到了。今天聊近况时，我会一起看目标进度。"
                                else "有新训练，下次聊时会一起核对进度。", style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                    turns.forEach { (sent, reply) ->
                        Surface(Modifier.align(Alignment.End).widthIn(max = 300.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant, shape = MaterialTheme.shapes.medium) {
                            Text(sent, Modifier.padding(horizontal = 14.dp, vertical = 10.dp))
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            CoachAvatar(28, providerModel)
                            Column {
                                Text(reply.coachModel ?: "身刻教练", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                                reply.lookupLabel?.let { CoachSources(it) }
                                Text(reply.text, style = MaterialTheme.typography.bodyLarge)
                            }
                        }
                        MovementLinks(reply.movementIds)
                        reply.outlook?.let { candidate ->
                            if (confirmOutlook != null) Surface(color = MaterialTheme.colorScheme.surfaceContainer,
                                shape = MaterialTheme.shapes.medium) {
                                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text("目标复评 · 待确认", style = MaterialTheme.typography.labelLarge)
                                    Text(candidate.summary)
                                    Text(candidate.outlook.label(LocalDate.now()), style = MaterialTheme.typography.titleSmall)
                                    Text(candidate.outlook.condition)
                                    fun dismiss() {
                                        turns = turns.map { if (it.second === reply) it.first to reply.copy(outlook = null) else it }
                                    }
                                    Row {
                                        TextButton(onClick = { runAction {
                                            confirmOutlook(candidate)
                                            dismiss()
                                        } }, enabled = !busy, modifier = Modifier.testTag("coach-confirm-outlook")) { Text("确认进展与复评") }
                                        TextButton(onClick = { dismiss() }, enabled = !busy) { Text("忽略") }
                                    }
                                }
                            }
                        }
                        reply.note?.let { note ->
                            if (updateMemory != null) Surface(color = MaterialTheme.colorScheme.surfaceContainer,
                                shape = MaterialTheme.shapes.medium) {
                                Column(Modifier.fillMaxWidth().padding(14.dp)) {
                                    val formal = note.slot == "goal" && previewGoal != null || note.slot == "milestone" && addProgress != null
                                    Text(if (!formal) "下次也记住吗？" else if (note.slot == "goal") "设为生活目标？" else "记下这次进展？",
                                        style = MaterialTheme.typography.labelLarge)
                                    Text(note.summary)
                                    Row {
                                        TextButton(onClick = {
                                            if (formal) entry = ProgressEdit(note.slot == "goal", reply)
                                            else edit = MemoryEdit(note, reply.previous, true)
                                        },
                                            enabled = !busy, modifier = Modifier.testTag("coach-note-preview")) { Text("查看并确认") }
                                        TextButton(enabled = !busy, onClick = {
                                            turns = turns.map { if (it.second === reply) it.first to reply.copy(note = null) else it }
                                        }) { Text("忽略") }
                                    }
                                }
                            }
                        }
                    }
                    if (turns.isEmpty() && goals.isNotEmpty() && !choosing && !showProgress) {
                        Text("个人目标", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.secondary)
                        Text(goals.joinToString("、"))
                        progress.lastOrNull { it.confirmedOn <= LocalDate.now() }?.let {
                            Text("最近进展 · " + it.summary, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                    if (choosing && routines.isEmpty()) {
                        Text("训练库还是空的。可以先聊聊想练什么，或同步已有方案。")
                    } else if (choosing) {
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
                        routine?.let {
                            Text(it.steps.joinToString("、") { step -> step.name }, style = MaterialTheme.typography.bodyMedium)
                            MovementLinks(it.steps.mapNotNull { step -> io.s2qtech.shenk.model.MovementLibrary.step(step.raw)?.id }.distinct())
                        }
                    }
                    question?.let { code ->
                        Text(coachQuestions.getValue(code), fontWeight = FontWeight.Medium)
                        OutlinedTextField(value = answer, enabled = !busy,
                            onValueChange = { if (it.length <= 160) { answer = it; error = null; retryFailed = false } },
                            label = { Text("补充信息") }, modifier = Modifier.fillMaxWidth().testTag("coach-answer"))
                    }
                }
            }
            error?.let {
                Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.testTag("coach-message"))
            }
        }
        if (preview == null && batch == null) {
            Column(Modifier.fillMaxWidth().heightIn(max = 214.dp)
                .verticalScroll(rememberScrollState()).padding(bottom = 8.dp)) {
                HorizontalDivider()
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(enabled = !busy, onClick = {
                        choosing = !choosing
                        routineId = null
                        clearReply()
                    }) { Text(if (choosing) "取消选择" else "训练动作") }
                    if (turns.isNotEmpty()) {
                        TextButton(enabled = !busy, onClick = {
                            turns = emptyList(); failedReport = null; topic = null; input = ""; routineId = null; choosing = false; clearReply()
                        }) { Text("新对话") }
                    } else if (lastBatch != null) {
                        TextButton(enabled = !busy, onClick = { undoPrompt = lastBatch }) { Text("撤销最近调整") }
                    }
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = input, onValueChange = {
                        if (it.length <= 300) { input = it; clearReply() }
                    }, enabled = !busy, minLines = 1, maxLines = 4, shape = MaterialTheme.shapes.small,
                        colors = OutlinedTextFieldDefaults.colors(
                            unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                            focusedContainerColor = MaterialTheme.colorScheme.surface,
                            unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant,
                        ),

                        placeholder = { Text(if (!choosing) "跟我说说今天的情况…" else "比如，第二组做一半就跟不上了") },
                        supportingText = if (input.length < 250) null else { { Text("${input.length} / 300") } },
                        modifier = Modifier.weight(1f).testTag("coach-input").semantics { contentDescription = "和教练聊聊" })
                    FilledIconButton(
                        enabled = !busy && input.isNotBlank() && (!choosing || routine != null) && (question == null || answer.isNotBlank()),
                        onClick = {
                            failedReport?.takeIf { it.isNotEmpty() && it != input.trim() }?.let {
                                turns = (turns + (it to CoachResult.Advice("未收到回复。"))).takeLast(3)
                                topic = it
                                failedReport = null
                            }
                            val request = CoachRequest(input.trim(), routineId, question, answer.trim().ifEmpty { null },
                                dialog = true, topic = topic, focusDate = focusDate,
                                thread = turns.map { (sent, reply) -> CoachTurn(sent, reply.text, reply.spokenOn) })
                            val spokenOn = LocalDate.now()
                            runAction {
                                when (val result = generate(request, retryFailed).also { failedReport = null }) {
                                    is CoachResult.Draft -> { draft = result; scroll.scrollTo(0) }
                                    is CoachResult.Clarify -> { question = result.code; answer = ""; retryFailed = false }
                                    CoachResult.ChooseRoutine -> { choosing = true; clearReply() }
                                    is CoachResult.Advice -> {
                                        topic = request.request
                                        turns = (turns + (listOfNotNull(request.request, request.answer).joinToString(" ") to result.copy(spokenOn = spokenOn))).takeLast(3)
                                        input = ""
                                        clearReply()
                                    }
                                    CoachResult.OutOfScope -> error = "我可以帮你复盘训练、安排恢复，或调整目标、动作和日程。"

                                }
                            }
                        },
                        modifier = Modifier.size(48.dp).testTag("coach-generate"),
                    ) {
                        if (busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                        else Icon(Icons.Rounded.ArrowUpward, if (retryFailed) "重新发送" else "发送")
                    }
                }
                Text(if (busy) "教练正在看你的记录…" else "消息会发给模型，原始对话不跨端同步。",
                    Modifier.padding(vertical = 7.dp), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun CoachItems(label: String, items: List<String>, empty: String, highlight: Boolean = false,
    demonstrations: List<List<String>> = emptyList()) {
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
                MovementLinks(demonstrations.getOrNull(index).orEmpty())
            }
        }
    }
}

private data class ProgressEdit(val goal: Boolean, val source: CoachResult.Advice? = null)

@Composable
private fun ProgressDialog(item: ProgressEdit, busy: Boolean, error: String?, close: () -> Unit, submit: (String) -> Unit) {
    var value by remember(item) { mutableStateOf(item.source?.note?.summary.orEmpty()) }
    var attempted by remember(item) { mutableStateOf(false) }
    val limit = if (item.goal) 48 else 90
    val summary = value.trim()
    val valid = summary.length in 1..limit && runCatching { CoachNote(if (item.goal) "goal" else "milestone", summary) }.isSuccess
    AlertDialog(onDismissRequest = { if (!busy) close() },
        title = { Text(if (item.goal) "生活目标" else "阶段进展") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(if (item.goal) "保留其他目标，预览并确认后生效。" else "今天是确认日期。这条进展不会代替训练打卡。")
                OutlinedTextField(value = value, onValueChange = { value = it }, enabled = !busy, minLines = 2, maxLines = 5,
                    modifier = Modifier.testTag("coach-progress-text"),
                    placeholder = { Text(if (item.goal) "走上四楼，到家还能轻松说话" else "第一次一口气走完三层楼") },
                    isError = summary.isNotEmpty() && !valid, supportingText = { Text(summary.length.toString() + " / " + limit) })
                if (attempted && !busy && error != null) Text(error, color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = { TextButton(enabled = valid && !busy, onClick = { attempted = true; submit(summary) },
            modifier = Modifier.testTag("coach-progress-confirm")) {
            Text(if (item.goal) "预览个人目标" else "确认记录进展")
        } },
        dismissButton = { TextButton(enabled = !busy, onClick = close) { Text("取消") } })
}

private data class MemoryEdit(val note: CoachNote, val before: CoachMemory?, val suggestion: Boolean)

@Composable
private fun MemoryDialog(item: MemoryEdit, close: () -> Unit, submit: (CoachNote?) -> Unit) {
    var summary by remember(item) { mutableStateOf(item.note.summary) }
    var date by remember(item) { mutableStateOf(item.note.reviewOn?.toString().orEmpty()) }
    var forget by remember { mutableStateOf(false) }
    val changed = runCatching {
        CoachNote(item.note.slot, summary.trim(), date.takeIf { it.isNotBlank() }?.let(LocalDate::parse))
            .also { it.confirmed(LocalDate.now()) }
    }.getOrNull()
    AlertDialog(onDismissRequest = close, title = { Text(if (forget) "忘记这条信息？" else coachMemoryLabels.getValue(item.note.slot)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (forget) Text(item.note.summary)
                else {
                    if (item.suggestion && item.before != null) Text("将替换「" + item.before.note.summary + "」")
                    OutlinedTextField(summary, { if (it.length <= 90) summary = it }, label = { Text("记住的要点") },
                        modifier = Modifier.testTag("coach-note-text"))
                    OutlinedTextField(date, { if (it.length <= 10) date = it }, label = { Text("复看日期（可选）") },
                        placeholder = { Text("YYYY-MM-DD") }, singleLine = true)
                    if (changed == null) Text("请只写训练信息，复看日期填今天或以后的日期，也可留空。")
                    if (!item.suggestion) TextButton(onClick = { forget = true }) { Text("忘记这条信息") }
                }
                Text(if (item.before != null) "改动会同步到另一端，并清空本次对话。训练记录和计划会保留。"
                    else "确认后同步这条要点。原聊天保留在本次对话里。", style = MaterialTheme.typography.bodySmall)
            }
        },
        dismissButton = { TextButton(onClick = close) { Text("取消") } },
        confirmButton = { TextButton(onClick = { submit(if (forget) null else requireNotNull(changed)) },
            modifier = Modifier.testTag("coach-note-confirm"), enabled = forget || changed != null) {
            Text(if (forget) "确认忘记" else if (item.suggestion) "确认记住" else "保存修改")
        } })
}
