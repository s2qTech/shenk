package io.s2qtech.shenk

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.PagerSnapDistance
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedIconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.VolumeOff
import androidx.compose.material.icons.rounded.VolumeUp
import io.s2qtech.shenk.timer.GuidanceMode
import io.s2qtech.shenk.timer.RuntimePart
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material.icons.rounded.StopCircle
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.s2qtech.shenk.model.RoutineScene
import io.s2qtech.shenk.model.RoutineRole
import io.s2qtech.shenk.model.RoutineStep
import io.s2qtech.shenk.model.RoutineTemplate
import io.s2qtech.shenk.model.TimerSessionFact
import io.s2qtech.shenk.model.TrainingLog
import io.s2qtech.shenk.model.GuidanceSource
import io.s2qtech.shenk.sync.CalendarRecordRepository
import io.s2qtech.shenk.sync.NativeTimerSessionRepository
import io.s2qtech.shenk.sync.PendingTimerCompletion
import io.s2qtech.shenk.sync.RoutineLibrary
import io.s2qtech.shenk.sync.RoutineLibraryRepository
import io.s2qtech.shenk.sync.SyncScheduler
import io.s2qtech.shenk.timer.TimerEngineState
import io.s2qtech.shenk.timer.RuntimeStep
import io.s2qtech.shenk.timer.TimerSnapshot
import io.s2qtech.shenk.timer.expandRoutine
import java.util.UUID
import kotlin.math.abs
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonPrimitive

private enum class TrainingSurface { LIBRARY, PREVIEW, ACTIVE }

private fun TimerEngineState.trainingSurface(): TrainingSurface = when (this) {
    TimerEngineState.IDLE -> TrainingSurface.LIBRARY
    TimerEngineState.PREVIEW -> TrainingSurface.PREVIEW
    else -> TrainingSurface.ACTIVE
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrainingRoute(
    routineRepository: RoutineLibraryRepository,
    sessionRepository: NativeTimerSessionRepository,
    recordRepository: CalendarRecordRepository,
    coordinator: NativeTimerCoordinator,
    launchRequest: TrainingLaunchRequest?,
    onLaunchConsumed: () -> Unit,
    onReturnToToday: () -> Unit,
    onReady: () -> Unit = {},
) {
    val library by remember(routineRepository) { routineRepository.observeLibrary() }.collectAsState(initial = null)
    val pending by remember(sessionRepository) { sessionRepository.observePendingCompletion() }.collectAsState(initial = emptyList())
    val snapshot by coordinator.snapshot.collectAsState()
    val context = LocalContext.current
    val activity = context as Activity
    val scope = rememberCoroutineScope()
    val voice = (context.applicationContext as ShenkApplication).timerVoice
    val voiceNotice by voice.notice.collectAsState()
    val timerPlatformActive = snapshot.state != TimerEngineState.IDLE
    val callMonitor = remember(timerPlatformActive) {
        if (timerPlatformActive) TimerCallMonitor(context, coordinator::pauseForPhoneCall) else null
    }
    var completion by remember { mutableStateOf<TimerSessionFact?>(null) }
    var preferredScene by remember { mutableStateOf<RoutineScene?>(null) }
    var launchNotice by remember { mutableStateOf<String?>(null) }
    var launchContext by remember { mutableStateOf<TrainingLaunchRequest?>(null) }
    var retainedPreviewSnapshot by remember { mutableStateOf<TimerSnapshot?>(null) }

    LaunchedEffect(library) {
        if (library != null) onReady()
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { callMonitor?.registerIfPermitted() }

    LaunchedEffect(library?.routines) {
        library?.let { coordinator.restoreIfPossible(it.routines) }
    }
    LaunchedEffect(library, launchRequest, snapshot.state) {
        val available = library ?: return@LaunchedEffect
        val request = launchRequest ?: return@LaunchedEffect
        if (snapshot.state != TimerEngineState.IDLE) return@LaunchedEffect
        val guidance = request.guidance
        launchContext = request
        launchNotice = null
        if (guidance?.source == GuidanceSource.FORMAL_PLAN && !guidance.routineId.isNullOrBlank()) {
            val routineId = guidance.routineId
            val routine = available.routines.firstOrNull { it.id == routineId }
            preferredScene = routine?.scene
            when {
                routine != null -> coordinator.select(
                    routine = routine,
                    date = request.date,
                    dailyPlanItemId = guidance.dailyPlanItemId,
                    planTemplateId = guidance.planTemplateId,
                )
                else -> launchNotice = "计划指定的方案尚未缓存，请联网同步后重试。"
            }
        }
        onLaunchConsumed()
    }
    LaunchedEffect(snapshot.state, snapshot.request?.sessionId) {
        if (snapshot.state == TimerEngineState.PREVIEW) {
            retainedPreviewSnapshot = snapshot
        }
        if (snapshot.state in setOf(TimerEngineState.COMPLETED, TimerEngineState.STOPPED)) {
            completion = coordinator.terminalFact()
        }
    }
    DisposableEffect(callMonitor) {
        callMonitor?.registerIfPermitted()
        onDispose {
            callMonitor?.close()
            if (coordinator.snapshot.value.state == TimerEngineState.PREVIEW) voice.cancel()
        }
    }
    DisposableEffect(snapshot.state) {
        if (snapshot.state == TimerEngineState.RUNNING) {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }
    BackHandler(enabled = snapshot.state == TimerEngineState.PREVIEW) {
        coordinator.reset()
    }

    val trainingSurface = snapshot.state.trainingSurface()
    AnimatedContent(
        targetState = trainingSurface,
        transitionSpec = {
            shenkHorizontalContentTransform(forward = targetState.ordinal > initialState.ordinal)
        },
        label = "training-surface",
        modifier = Modifier.fillMaxSize(),
    ) { surface ->
        when (surface) {
            TrainingSurface.LIBRARY -> if (library == null) {
                Box(
                    Modifier.fillMaxSize().testTag("training-screen").padding(horizontal = 22.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    ShenkStatePanel(
                        title = "正在读取方案库",
                        message = "优先打开本机缓存的可执行方案，暂时不需要等待网络。",
                        tone = ShenkStateTone.PROGRESS,
                        modifier = Modifier.testTag("training-loading"),
                    )
                }
            } else RoutineLibraryScreen(
                library = requireNotNull(library),
                pending = pending,
                preferredScene = preferredScene,
                notice = launchNotice,
                onSelect = { routine ->
                    val request = launchContext
                    coordinator.select(
                        routine = routine,
                        date = request?.date ?: java.time.LocalDate.now(),
                        dailyPlanItemId = request?.guidance?.dailyPlanItemId,
                        planTemplateId = request?.guidance?.planTemplateId,
                    )
                    launchContext = null
                },
                onPending = { completion = it.session },
                onIgnorePending = { item ->
                    scope.launch {
                        sessionRepository.ignoreCompletion(item.session)
                        SyncScheduler(context).enqueue()
                    }
                },
                onDeleteRoutine = { routine ->
                    scope.launch {
                        if (routineRepository.deleteRoutine(routine.id)) {
                            SyncScheduler(context).enqueue()
                        }
                    }
                },
                onReturnToToday = onReturnToToday,
            )
            TrainingSurface.PREVIEW -> RoutinePreviewScreen(
                snapshot = if (snapshot.state == TimerEngineState.PREVIEW) {
                    snapshot
                } else {
                    retainedPreviewSnapshot ?: snapshot
                },
                onBack = coordinator::reset,
                onStart = {
                    val missing = buildList {
                        if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
                            add(Manifest.permission.READ_PHONE_STATE)
                        }
                        if (context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                            add(Manifest.permission.POST_NOTIFICATIONS)
                        }
                    }
                    voice.cancel()
                    if (missing.isNotEmpty()) permissionLauncher.launch(missing.toTypedArray())
                    coordinator.start()
                },
            )
            TrainingSurface.ACTIVE -> ActiveTimerScreen(
                snapshot = snapshot,
                voiceNotice = voiceNotice,
                onPause = { if (snapshot.state == TimerEngineState.RUNNING) coordinator.pause() else coordinator.resume() },
                onPrevious = coordinator::previous,
                onNext = coordinator::next,
                onStop = { coordinator.stop() },
                onFinish = { completion = coordinator.terminalFact() },
            )
        }
    }

    completion?.let { session ->
        PostWorkoutSheet(
            session = session,
            onDismiss = {
                completion = null
                if (snapshot.request?.sessionId == session.id) coordinator.reset()
            },
            onSave = { log ->
                scope.launch {
                    recordRepository.saveTrainingLog(log)
                    val reviewRepository = (context.applicationContext as ShenkApplication).dailyReviewRepository
                    val review = reviewRepository.enqueue(java.time.LocalDate.parse(log.date), allowIncomplete = false)
                    if (review.queued) DailyReviewScheduler.enqueue(context)
                    SyncScheduler(context).enqueue()
                    completion = null
                    if (snapshot.request?.sessionId == session.id) coordinator.reset()
                }
            },
        )
    }
}

@Composable
internal fun RoutineLibraryScreen(
    library: RoutineLibrary,
    pending: List<PendingTimerCompletion>,
    preferredScene: RoutineScene?,
    notice: String?,
    onSelect: (RoutineTemplate) -> Unit,
    onPending: (PendingTimerCompletion) -> Unit,
    onIgnorePending: (PendingTimerCompletion) -> Unit,
    onDeleteRoutine: (RoutineTemplate) -> Unit,
    onReturnToToday: () -> Unit,
) {
    val scenes = remember { listOf<RoutineScene?>(null) + RoutineScene.entries }
    val app = LocalContext.current.applicationContext as ShenkApplication
    val date = rememberCurrentDate()
    val today by remember(app, date) { app.todayRepository.observe(date) }.collectAsState(initial = null)
    val movementIds = today?.guidance?.movementIds.orEmpty()
    var askForRoutine by remember { mutableStateOf(false) }
    if (askForRoutine) ShenkModalBottomSheet(onDismissRequest = { askForRoutine = false }) {
        CoachWorkspace(app.planCollaborationRepository, app.dailyReviewRepository,
            { askForRoutine = false }, "返回训练",
            initialMessage = "今天这几个动作怎么安排顺序、时长和休息？我想跟着计时练。")
    }
    val scope = rememberCoroutineScope()
    val scenePager = rememberPagerState(
        initialPage = scenes.indexOf(preferredScene).coerceAtLeast(0),
        pageCount = { scenes.size },
    )
    var routinePendingDelete by remember { mutableStateOf<RoutineTemplate?>(null) }

    LaunchedEffect(preferredScene) {
        preferredScene?.let { scenePager.scrollToPage(scenes.indexOf(it)) }
    }

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .pointerInput(scenePager) {
                val returnThreshold = 56.dp.toPx()
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    val startPage = if (scenePager.isScrollInProgress) {
                        -1
                    } else {
                        scenePager.currentPage
                    }
                    var horizontal = 0f
                    var vertical = 0f
                    var pressed = true
                    while (pressed) {
                        val event = awaitPointerEvent(PointerEventPass.Initial)
                        val change = event.changes.firstOrNull { it.id == down.id } ?: break
                        val delta = change.positionChange()
                        horizontal += delta.x
                        vertical += delta.y
                        pressed = change.pressed
                    }
                    if (
                            startPage in 0..scenes.indexOf(RoutineScene.HOME) &&
                        horizontal > returnThreshold &&
                        abs(horizontal) > abs(vertical) * 1.2f
                    ) {
                        onReturnToToday()
                    }
                }
            }
            .testTag("training-screen"),
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        bottomBar = {
            TrainingSceneDock(
                pagerState = scenePager,
                scenes = scenes,
                onSelect = { page -> scope.launch { scenePager.animateShenkToPage(page) } },
                modifier = Modifier.testTag("training-scene-dock"),
            )
        },
    ) { scaffoldPadding ->
        Column(Modifier.fillMaxSize().padding(scaffoldPadding)) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 20.dp, top = 14.dp, end = 16.dp, bottom = 5.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("训练", Modifier.weight(1f), style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Black)
                    MovementBrowser()
                }
            }
            if (movementIds.isNotEmpty()) {
                androidx.compose.foundation.lazy.LazyRow(
                    contentPadding = PaddingValues(horizontal = 18.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    item { Text("今日安排", style = MaterialTheme.typography.labelLarge) }
                    if (today?.guidance?.routineId.isNullOrBlank()) {
                        item { TextButton(onClick = { askForRoutine = true }) { Text("问教练怎么练") } }
                    }
                    items(movementIds) { MovementLink(it) }
                }
            }
            TrainingScenePager(
                pagerState = scenePager,
                scenes = scenes,
                library = library,
                todayPlanId = today?.guidance?.takeIf { it.source == GuidanceSource.FORMAL_PLAN }?.routineId,
                pending = pending,
                notice = notice,
                onSelect = onSelect,
                onPending = onPending,
                onIgnorePending = onIgnorePending,
                onDelete = { routinePendingDelete = it },
                modifier = Modifier.weight(1f),
            )
        }
    }

    routinePendingDelete?.let { routine ->
        AlertDialog(
            onDismissRequest = { routinePendingDelete = null },
            title = { Text("删除“${routine.title}”？") },
            text = { Text("删除后，该方案会从本机和同步设备的计时器中移除。已经完成的训练和计时记录会保留。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        routinePendingDelete = null
                        onDeleteRoutine(routine)
                    },
                    modifier = Modifier.testTag("confirm-delete-routine"),
                ) { Text("删除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { routinePendingDelete = null }) { Text("取消") }
            },
        )
    }

}

@Composable
private fun TrainingScenePager(
    pagerState: PagerState,
    scenes: List<RoutineScene?>,
    todayPlanId: String?,
    library: RoutineLibrary,
    pending: List<PendingTimerCompletion>,
    notice: String?,
    onSelect: (RoutineTemplate) -> Unit,
    onPending: (PendingTimerCompletion) -> Unit,
    onIgnorePending: (PendingTimerCompletion) -> Unit,
    onDelete: (RoutineTemplate) -> Unit,
    modifier: Modifier = Modifier,
) {
    HorizontalPager(
        state = pagerState,
        flingBehavior = PagerDefaults.flingBehavior(
            state = pagerState,
            pagerSnapDistance = PagerSnapDistance.atMost(1),
        ),
        modifier = modifier
            .fillMaxWidth()
            .testTag("training-scene-pager"),
    ) { page ->
        val scene = scenes[page]
        RoutineScenePage(
            scene = scene,
            routines = remember(library, scene, todayPlanId) {
                val routines = scene?.let { library.byScene[it].orEmpty() } ?: library.routines
                routines.sortedByDescending { it.id == todayPlanId }
            },
            todayPlanId = todayPlanId,
            pending = pending,
            notice = notice,
            rejectedCount = library.rejectedCount,
            onSelect = onSelect,
            onPending = onPending,
            onIgnorePending = onIgnorePending,
            onDelete = onDelete,
        )
    }
}

@Composable
private fun RoutineScenePage(
    scene: RoutineScene?,
    todayPlanId: String?,
    routines: List<RoutineTemplate>,
    pending: List<PendingTimerCompletion>,
    notice: String?,
    rejectedCount: Int,
    onSelect: (RoutineTemplate) -> Unit,
    onPending: (PendingTimerCompletion) -> Unit,
    onIgnorePending: (PendingTimerCompletion) -> Unit,
    onDelete: (RoutineTemplate) -> Unit,
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize().testTag("training-scene-${scene?.name?.lowercase() ?: "all"}"),
        contentPadding = PaddingValues(start = 20.dp, top = 8.dp, end = 20.dp, bottom = 18.dp),
    ) {
        if (pending.isNotEmpty()) {
            item {
                Text("待补训练记录", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            }
            items(pending.take(3), key = { "${scene?.name}-${it.session.id}" }) { item ->
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = MaterialTheme.colorScheme.tertiaryContainer,
                    shape = RoundedCornerShape(18.dp),
                ) {
                    Row(
                        Modifier.padding(horizontal = 18.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(item.routineTitle, fontWeight = FontWeight.SemiBold)
                            Text(
                                "${item.session.date} · ${formatDuration(item.session.actualSeconds)}",
                                color = MaterialTheme.colorScheme.secondary,
                            )
                        }
                        Row {
                            TextButton(onClick = { onIgnorePending(item) }) { Text("忽略") }
                            TextButton(onClick = { onPending(item) }) { Text("补记录") }
                        }
                    }
                }
            }
        }
        notice?.let { message ->
            item {
                ShenkStatePanel(
                    title = "计划方案暂不可用",
                    message = message,
                    tone = ShenkStateTone.OFFLINE,
                    compact = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        if (routines.isEmpty()) {
            item {
                TrainingCoachStart(scene)
            }
        } else {
            itemsIndexed(routines, key = { _, item -> item.id }) { index, routine ->
                RoutineListCard(
                    routine = routine,
                    number = index + 1,
                    scheduled = routine.id == todayPlanId,
                    onSelect = { onSelect(routine) },
                    onDelete = { onDelete(routine) },
                )
            }
        }
        if (rejectedCount > 0) {
            item {
                ShenkStatePanel(
                    title = "有 $rejectedCount 个方案未加入计时器",
                    message = "这些方案缺少权威字段或格式无效，身刻没有猜测其分类或执行方式。",
                    tone = ShenkStateTone.WARNING,
                    compact = true,
                    modifier = Modifier.fillMaxWidth().testTag("routine-rejected-warning"),
                )
            }
        }
    }
}

@Composable
private fun RoutineListCard(
    routine: RoutineTemplate,
    number: Int,
    scheduled: Boolean,
    onSelect: () -> Unit,
    onDelete: () -> Unit,
) {
    val phases = remember(routine) { routine.inkPhases() }
    val main = phases.firstOrNull { it.title == "主练" } ?: phases.firstOrNull()
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 88.dp)
            .combinedClickable(
                onClickLabel = "打开${routine.title}",
                onLongClickLabel = "删除${routine.title}",
                onLongClick = onDelete,
                onClick = onSelect,
            )
            .semantics {
                customActions = listOf(
                    CustomAccessibilityAction("删除${routine.title}") {
                        onDelete()
                        true
                    },
                )
            }
            .testTag("routine-${routine.id}")
            .padding(vertical = 12.dp),
    ) {
        InkMark(main?.symbol, Modifier.size(46.dp), number)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(routine.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Text("${routine.scene.displayName} · ${phases.scopeLabel()} · ${inkDuration(phases.sumOf { it.seconds })}",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (scheduled) Text("今天练", Modifier.padding(horizontal = 7.dp),
            style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.tertiary)
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.secondary)
    }
}

@Composable
private fun TrainingSceneDock(
    pagerState: PagerState,
    scenes: List<RoutineScene?>,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier.fillMaxWidth().navigationBarsPadding()) {
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            scenes.forEachIndexed { index, scene ->
                val active = pagerState.currentPage == index
                Surface(onClick = { onSelect(index) },
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp)
                    .testTag("scene-${scene?.name?.lowercase() ?: "all"}")
                    .semantics { selected = active; role = Role.Tab },
                    color = if (active) MaterialTheme.colorScheme.onBackground else MaterialTheme.colorScheme.background,
                    shape = RoundedCornerShape(50),
                    border = if (active) null else androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                    Box(Modifier.padding(vertical = 10.dp),
                        contentAlignment = Alignment.Center) {
                        Text(scene?.displayName ?: "全部", fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.labelLarge,
                            color = if (active) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.onBackground)
                    }
                }
            }
        }
    }
}

@Composable
private fun RoutinePreviewScreen(
    snapshot: TimerSnapshot,
    onBack: () -> Unit,
    onStart: () -> Unit,
) {
    val routine = requireNotNull(snapshot.request).routine
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            Surface(
                color = MaterialTheme.colorScheme.background.copy(alpha = 0.96f),
                tonalElevation = 0.dp,
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .padding(horizontal = 20.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                TextButton(onClick = onBack,
                    modifier = Modifier.weight(1f).heightIn(min = 54.dp).testTag("timer-preview-back")) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, null)
                    Spacer(Modifier.width(6.dp))
                    Text("返回方案", fontWeight = FontWeight.SemiBold)
                }
                InkButton("开始训练", onStart, Modifier.weight(1.6f).testTag("timer-start"), play = true)
                }
            }
        },
    ) { padding ->
        LazyColumn(
            Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(start = 20.dp, top = 8.dp, end = 20.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                Text(
                    "${routine.scene.displayName} · ${routine.role.previewLabel}",
                    color = MaterialTheme.colorScheme.primary,
                    style = MaterialTheme.typography.labelLarge,
                )
                Spacer(Modifier.height(4.dp))
                Text(routine.title, style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Black)
                Spacer(Modifier.height(7.dp))
                Text(
                    "${inkDuration(snapshot.totalPlannedSeconds)} · ${snapshot.logicalActionCount} 个环节",
                    color = MaterialTheme.colorScheme.secondary,
                    style = MaterialTheme.typography.bodyLarge,
                )
                Spacer(Modifier.height(8.dp))
                VoiceControls(snapshot)
            }
            items(routine.steps, key = RoutineStep::stepId) { step ->
                ExercisePreviewCard(step, routine)
            }
        }
    }
}

@Composable
private fun VoiceControls(snapshot: TimerSnapshot) {
    val voice = (LocalContext.current.applicationContext as ShenkApplication).timerVoice
    val mode by voice.mode.collectAsState()
    val warning by voice.notice.collectAsState()
    Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("语音引导", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            TextButton(
                onClick = { voice.preview(snapshot) },
                modifier = Modifier.testTag("timer-voice-preview"),
            ) {
                Icon(Icons.Rounded.VolumeUp, null, Modifier.size(19.dp))
                Spacer(Modifier.width(6.dp))
                Text("试听")
            }
        }
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = .52f)).padding(4.dp)) {
            GuidanceMode.entries.forEach { option ->
                val active = option == mode
                Surface(
                    selected = active, onClick = { voice.change(option) },
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("voice-" + option.name),
                    color = if (active) MaterialTheme.colorScheme.onBackground else androidx.compose.ui.graphics.Color.Transparent,
                    contentColor = if (active) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.onSurface,
                    shape = RoundedCornerShape(14.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(option.label, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
        Text(
            warning ?: when (mode) {
                GuidanceMode.COACH -> "动作开始时说一个要点，换边和休息前后给你提示。"
                GuidanceMode.SHORT -> "只提醒动作切换、换边、休息和结束。"
                GuidanceMode.OFF -> "只看屏幕，训练中可以随时打开语音。"
            },
            color = if (warning == null) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall,
        )
        Spacer(Modifier.height(6.dp))
    }
}

@Composable
private fun TimerSoundButton() {
    val voice = (LocalContext.current.applicationContext as ShenkApplication).timerVoice
    val mode by voice.mode.collectAsState()
    val muted = mode == GuidanceMode.OFF
    var last by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(GuidanceMode.COACH) }
    IconButton(
        onClick = {
            if (!muted) last = mode
            voice.change(if (muted) last else GuidanceMode.OFF)
        },
        modifier = Modifier.testTag("timer-sound"),
    ) {
        Icon(if (muted) Icons.Rounded.VolumeOff else Icons.Rounded.VolumeUp,
            contentDescription = if (muted) "打开语音" else "静音")
    }
}

@Composable
private fun ExercisePreviewCard(step: RoutineStep, routine: RoutineTemplate) {
    var expanded by remember(step.stepId) { mutableStateOf(false) }
    val lesson = remember(step) { io.s2qtech.shenk.model.MovementLibrary.step(step.raw) }
    val runtime = remember(step, routine) { expandRoutine(routine).filter { it.sourceStepId == step.stepId } }
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    Surface(
        modifier = Modifier.fillMaxWidth().clickable { expanded = !expanded },
        color = MaterialTheme.colorScheme.background,
    ) {
        Column(Modifier.padding(vertical = 12.dp)) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                InkMark(lesson?.id, Modifier.size(60.dp), routine.steps.indexOf(step) + 1)
                Column(Modifier.weight(1f)) {
                    Text(step.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    step.dose?.let { Text(it, color = MaterialTheme.colorScheme.secondary) }
                    lesson?.let { MovementLink(it.id, showTitle = false) }
                }
                Text(formatDuration(runtime.sumOf { it.seconds }), color = MaterialTheme.colorScheme.primary)
                Icon(
                    Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                    contentDescription = if (expanded) "收起说明" else "展开说明",
                    tint = MaterialTheme.colorScheme.secondary,
                    modifier = Modifier.graphicsLayer { rotationZ = if (expanded) 90f else 0f },
                )
            }
            AnimatedVisibility(expanded) {
                Column {
                    Spacer(Modifier.height(14.dp))
                    val cues = step.cues.ifEmpty { lesson?.cues.orEmpty() }
                    if (cues.isNotEmpty()) DetailList("动作要领", cues)
                    val warnings = step.warnings.ifEmpty { listOfNotNull(lesson?.points?.getOrNull(1)) }
                    if (warnings.isNotEmpty()) DetailList("注意事项", warnings)
                    (step.breath?.takeIf(String::isNotBlank) ?: lesson?.points?.getOrNull(2))?.let { DetailList("呼吸", listOf(it)) }
                    if (cues.isEmpty() && warnings.isEmpty() && step.breath.isNullOrBlank() && runtime.size == 1)
                        Text("按方案计时，保持自然呼吸。")
                    if (runtime.size > 1) {
                        Text("执行细节", fontWeight = FontWeight.SemiBold)
                        runtime.forEach { Text("${it.name} · ${formatDuration(it.seconds)}", color = MaterialTheme.colorScheme.secondary) }
                    }
                }
            }
        }
    }
}

@Composable
private fun DetailList(title: String, values: List<String>) {
    Text(title, fontWeight = FontWeight.SemiBold)
    values.forEach { Text("· $it", color = MaterialTheme.colorScheme.secondary) }
    Spacer(Modifier.height(10.dp))
}

@Composable
private fun ActiveTimerScreen(
    snapshot: TimerSnapshot,
    voiceNotice: String?,
    onPause: () -> Unit,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    onStop: () -> Unit,
    onFinish: () -> Unit,
) {
    val step = snapshot.currentStep
    val progress = step?.let { 1f - snapshot.currentStepRemainingMillis.toFloat() / (it.seconds * 1000f) } ?: 1f
    val upcoming = snapshot.nextStep
    var stopping by androidx.compose.runtime.saveable.rememberSaveable(snapshot.request?.sessionId) { mutableStateOf(false) }
    val requestStop = {
        if (snapshot.state == TimerEngineState.RUNNING) onPause()
        stopping = true
    }
    if (stopping && snapshot.state == TimerEngineState.PAUSED) {
        AlertDialog(
            onDismissRequest = { stopping = false },
            title = { Text("结束这次训练？") },
            text = { Text("已练的时间会保留。结束后可以补充体感，也可以稍后再记。") },
            confirmButton = { TextButton(onClick = { stopping = false; onStop() }) { Text("结束并查看") } },
            dismissButton = { TextButton(onClick = { stopping = false }) { Text("保持暂停") } },
        )
    }
    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .testTag("timer-active"),
    ) {
        if (maxWidth > maxHeight) {
            LandscapeActiveTimerScreen(
                snapshot = snapshot,
                progress = progress,
                step = step,
                nextLogicalStep = upcoming,
                voiceNotice = voiceNotice,
                onPause = onPause,
                onPrevious = onPrevious,
                onNext = onNext,
                onStop = requestStop,
                onFinish = onFinish,
            )
        } else {
            val small = maxHeight < 704.dp
            val figure = step?.movementId?.let { io.s2qtech.shenk.model.MovementLibrary.byId[it] }
                ?.takeIf { it.animated && step.phase !in setOf("rest", "休息") }
            Scaffold(
                modifier = Modifier.fillMaxSize(),
                containerColor = MaterialTheme.colorScheme.background,
                bottomBar = {
                    TimerControlBar(snapshot, onPause, onPrevious, onNext, onFinish)
                },
            ) { padding ->
                Column(
                    Modifier
                        .fillMaxSize()
                        .padding(padding)
                        .padding(horizontal = 18.dp),
                    verticalArrangement = Arrangement.spacedBy(if (small) 2.dp else 6.dp),
                ) {
                    TimerTopline(snapshot, progress, Modifier.fillMaxWidth(), requestStop)
                    TimerHero(snapshot, Modifier.fillMaxWidth().weight(if (figure == null) 1.3f else 1f),
                        compact = small, figure = figure)
                    val running = snapshot.state == TimerEngineState.RUNNING
                    val pauseForGuide = { if (running) onPause() }
                    if (figure != null && step != null) {
                        var details by remember(step.runtimeIndex) { mutableStateOf(false) }
                        val notice = voiceNotice ?: step.warnings.firstOrNull()
                        notice?.let {
                            Text(it, Modifier.fillMaxWidth().clickable { pauseForGuide(); details = true },
                                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error,
                                maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                        Row(Modifier.fillMaxWidth().testTag("timer-guidance"),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(20.dp, Alignment.CenterHorizontally)) {
                            MovementLink(figure.id, pauseForGuide, showTitle = false)
                            TextButton(onClick = { pauseForGuide(); details = true }) {
                                Icon(Icons.Rounded.Info, null, Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("动作要领", fontWeight = FontWeight.Bold)
                            }
                        }
                        if (details) ShenkModalBottomSheet(onDismissRequest = { details = false }) {
                            TimerDetails(step, voiceNotice, Modifier.fillMaxWidth().height(340.dp),
                                running = false, showFigure = false, onDemonstrate = {})
                        }
                    } else {
                        TimerDetails(step, voiceNotice, Modifier.fillMaxWidth().weight(1f),
                            running = running, showFigure = false, onDemonstrate = pauseForGuide)
                    }
                    NextActionStrip(upcoming, Modifier.fillMaxWidth())
                }
            }
        }
    }
}

@Composable
internal fun LandscapeActiveTimerScreen(
    snapshot: TimerSnapshot,
    progress: Float,
    step: RuntimeStep?,
    nextLogicalStep: RuntimeStep?,
    voiceNotice: String?,
    onPause: () -> Unit,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    onStop: () -> Unit,
    onFinish: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(start = 16.dp, top = 2.dp, end = 12.dp, bottom = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(
            Modifier.weight(1f).fillMaxHeight(),
            verticalArrangement = Arrangement.spacedBy(9.dp),
        ) {
            TimerTopline(snapshot, progress, Modifier.fillMaxWidth())
            Row(
                Modifier.fillMaxWidth().weight(1f),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Column(
                    Modifier.weight(1.06f).fillMaxHeight(),
                    verticalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    TimerHero(
                        snapshot = snapshot,
                        modifier = Modifier.fillMaxWidth().weight(1f),
                        compact = true,
                    )
                    NextActionStrip(nextLogicalStep, Modifier.fillMaxWidth())
                }
                TimerDetails(
                    step = step,
                    voiceNotice = voiceNotice,
                    modifier = Modifier.weight(0.94f).fillMaxHeight(),
                    running = snapshot.state == TimerEngineState.RUNNING,
                    onDemonstrate = { if (snapshot.state == TimerEngineState.RUNNING) onPause() },
                )
            }
        }
        TimerControlRail(
            snapshot = snapshot,
            onPause = onPause,
            onPrevious = onPrevious,
            onNext = onNext,
            onStop = onStop,
            onFinish = onFinish,
            modifier = Modifier.width(76.dp).fillMaxHeight(),
        )
    }
}

@Composable
private fun TimerTopline(
    snapshot: TimerSnapshot, progress: Float, modifier: Modifier = Modifier, onStop: (() -> Unit)? = null,
) {
    val routineTitle = snapshot.request?.routine?.title ?: "训练"
    val (preceding, total) = remember(snapshot.steps, snapshot.currentStepIndex) {
        snapshot.steps.take(snapshot.currentStepIndex).sumOf { it.seconds } to snapshot.totalPlannedSeconds.coerceAtLeast(1)
    }
    val position = (preceding + (snapshot.currentStep?.seconds ?: 0) * progress) / total
    Column(modifier) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            if (onStop != null) {
                IconButton(onClick = onStop, enabled = snapshot.state in ACTIVE_TIMER_STATES) {
                    Icon(Icons.Rounded.StopCircle, "结束训练")
                }
            }
            Text(routineTitle, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                textAlign = if (onStop == null) androidx.compose.ui.text.style.TextAlign.Start else androidx.compose.ui.text.style.TextAlign.Center)
            if (onStop == null) Text("${snapshot.currentLogicalAction} / ${snapshot.logicalActionCount}",
                style = MaterialTheme.typography.labelLarge)
            TimerSoundButton()
        }
        Box(Modifier.fillMaxWidth().height(4.dp).background(MaterialTheme.colorScheme.outlineVariant)) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(position.coerceIn(0f, 1f)).background(InkOrange))
        }
    }
}

@Composable
private fun TimerControlBar(
    snapshot: TimerSnapshot,
    onPause: () -> Unit,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    onFinish: () -> Unit,
) {
    val active = snapshot.state in ACTIVE_TIMER_STATES
    val terminal = snapshot.state in TERMINAL_TIMER_STATES
    Row(
        Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 18.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onPrevious, enabled = active && snapshot.currentStepIndex > 0,
            modifier = Modifier.size(54.dp).background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(14.dp))) {
            Icon(Icons.Rounded.SkipPrevious, "上一个动作")
        }
        Button(onClick = if (terminal) onFinish else onPause,
            modifier = Modifier.weight(1f).heightIn(min = 56.dp), shape = RoundedCornerShape(14.dp),
            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp),
            colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = InkOrange, contentColor = InkBlack)) {
            val running = snapshot.state == TimerEngineState.RUNNING
            if (!terminal) Icon(if (running) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, null, Modifier.size(26.dp))
            Spacer(Modifier.width(5.dp))
            Text(if (terminal) "补训练记录" else if (running) "暂停" else "继续",
                fontSize = 19.sp, fontWeight = FontWeight.Black)
        }
        IconButton(onClick = onNext, enabled = active,
            modifier = Modifier.size(54.dp).background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(14.dp))) {
            Icon(Icons.Rounded.SkipNext, "下一个动作")
        }
    }
}

@Composable
private fun TimerControlRail(
    snapshot: TimerSnapshot,
    onPause: () -> Unit,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    onStop: () -> Unit,
    onFinish: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val active = snapshot.state in ACTIVE_TIMER_STATES
    val terminal = snapshot.state in TERMINAL_TIMER_STATES
    Surface(
        modifier = modifier,
        tonalElevation = 0.dp,
        color = MaterialTheme.colorScheme.background,
    ) {
        Column(
            Modifier.fillMaxSize().padding(horizontal = 6.dp, vertical = 2.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            OutlinedIconButton(
                onClick = onPrevious,
                enabled = active && snapshot.currentStepIndex > 0,
                modifier = Modifier.size(52.dp),
            ) {
                Icon(Icons.Rounded.SkipPrevious, contentDescription = "上一个动作")
            }
            Button(
                onClick = if (terminal) onFinish else onPause,
                modifier = Modifier.fillMaxWidth().weight(1f, fill = false).heightIn(min = 72.dp),
                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 8.dp),
                colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = InkOrange, contentColor = InkBlack),
                shape = RoundedCornerShape(16.dp),
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    when (snapshot.state) {
                        TimerEngineState.RUNNING -> {
                            Icon(Icons.Rounded.Pause, contentDescription = null)
                            Text("暂停", maxLines = 1)
                        }
                        TimerEngineState.PAUSED -> {
                            Icon(Icons.Rounded.PlayArrow, contentDescription = null)
                            Text("继续", maxLines = 1)
                        }
                        else -> {
                            Icon(Icons.Rounded.Check, contentDescription = null)
                            Text("补记录", maxLines = 1)
                        }
                    }
                }
            }
            OutlinedIconButton(
                onClick = onNext,
                enabled = active,
                modifier = Modifier.size(52.dp),
            ) {
                Icon(Icons.Rounded.SkipNext, contentDescription = "下一个动作")
            }
            FilledIconButton(
                onClick = onStop,
                enabled = active,
                modifier = Modifier.size(52.dp),
            ) {
                Icon(Icons.Rounded.StopCircle, contentDescription = "结束训练")
            }
        }
    }
}

@Composable
private fun TimerHero(
    snapshot: TimerSnapshot,
    modifier: Modifier,
    compact: Boolean = false,
    figure: io.s2qtech.shenk.model.Movement? = null,
) {
    val step = snapshot.currentStep
    val phase = when {
        snapshot.state in TERMINAL_TIMER_STATES -> "已结束"
        snapshot.state == TimerEngineState.PAUSED -> listOfNotNull("已暂停", step?.side).joinToString(" · ")
        step?.part == RuntimePart.PREPARE -> snapshot.nextStep?.side?.let { "准备 · 先做$it" } ?: "准备"
        step?.part == RuntimePart.SWITCH -> "换边"
        step?.part == RuntimePart.SIDE -> listOfNotNull(step.side ?: "单侧练习",
            snapshot.nextStep?.takeIf { it.logicalIndex == step.logicalIndex && it.side != null }?.let { "接着换${it.side}" }
        ).joinToString(" · ")
        else -> inkPhaseLabel(step?.phase) ?: "训练中"
    }
    val title = when (step?.part) {
        RuntimePart.SWITCH -> step.speechText
        RuntimePart.PREPARE, RuntimePart.SIDE -> step.name.substringAfter("：")
        else -> step?.name ?: "训练完成"
    }
    val palette = MaterialTheme.colorScheme
    val running = snapshot.state == TimerEngineState.RUNNING
    BoxWithConstraints(modifier.testTag("timer-hero")) {
        val scale = androidx.compose.ui.platform.LocalDensity.current.fontScale
        val tight = maxHeight < 214.dp || maxHeight.value / scale < 154f
        val watch = formatClock(snapshot.remainingSeconds)
        val digits = minOf(maxWidth.value / (watch.length * .60f),
            maxHeight.value * (if (figure == null) .47f else .26f), 112f)
        val elapsed = formatClock((snapshot.activeMillis / 1000L).toInt())
        val total = remember(snapshot.steps) { inkDuration(snapshot.totalPlannedSeconds) }
        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = if (figure == null) Arrangement.Center else Arrangement.Top) {
            if (!compact && !tight) Spacer(Modifier.height(14.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(phase, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold,
                    color = palette.tertiary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (figure != null) Text("第 ${snapshot.currentLogicalAction} / ${snapshot.logicalActionCount} 项",
                    style = MaterialTheme.typography.labelMedium, color = palette.onSurfaceVariant)
            }
            if (!compact && !tight) Spacer(Modifier.height(8.dp))
            Text(title, fontSize = if (tight) 19.sp else if (compact) 25.sp else 32.sp,
                lineHeight = if (tight) 23.sp else if (compact) 31.sp else 40.sp,
                fontWeight = FontWeight.Black, maxLines = if (tight || compact || title.length < 10) 1 else 2,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center, overflow = TextOverflow.Ellipsis)
            // Convert the measured space to sp using the system's non-linear scaling curve.
            val displaySize = with(androidx.compose.ui.platform.LocalDensity.current) { digits.dp.toSp() }
            Text(watch, style = MaterialTheme.typography.displayLarge.copy(
                fontSize = displaySize, lineHeight = displaySize * 1.12f,
                letterSpacing = displaySize * -.036f, fontWeight = FontWeight.Black, fontFeatureSettings = "tnum"),
                maxLines = 1)
            if (!tight || this@BoxWithConstraints.maxHeight.value > 154 * scale) Text("已练 $elapsed   ·   共 $total",
                style = MaterialTheme.typography.bodyMedium, maxLines = 1,
                overflow = TextOverflow.Ellipsis, color = palette.onSurfaceVariant)
            if (figure != null && step != null) androidx.compose.runtime.key(step.runtimeIndex, figure.id) {
                TimerFigure(figure, running && step.part in setOf(RuntimePart.ACTION, RuntimePart.SIDE),
                    Modifier.weight(1f).padding(top = if (compact) 5.dp else 16.dp))
            }
        }
    }
}

@Composable
private fun NextActionStrip(next: RuntimeStep?, modifier: Modifier) {
    Column(modifier.testTag("timer-next-action")) {
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        Row(Modifier.fillMaxWidth().padding(top = 9.dp, bottom = 2.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("接下来", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(next?.name ?: "这是最后一项", Modifier.weight(1f),
                textAlign = androidx.compose.ui.text.style.TextAlign.End,
                style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, maxLines = 1,
                overflow = TextOverflow.Ellipsis)
            if (next != null) Text(inkDuration(next.seconds), style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold, maxLines = 1)
        }
    }
}

@Composable
private fun TimerDetails(step: RuntimeStep?, voiceNotice: String?, modifier: Modifier, running: Boolean,
                         showFigure: Boolean = true, onDemonstrate: () -> Unit) {
    val lesson = step?.movementId?.let { io.s2qtech.shenk.model.MovementLibrary.byId[it] }
    val cues = step?.cues.orEmpty().ifEmpty { lesson?.cues.orEmpty() }
    val breath = step?.breath?.takeIf(String::isNotBlank) ?: lesson?.points?.getOrNull(2)
    val warnings = step?.warnings.orEmpty()
    val form = lesson?.points?.firstOrNull()?.takeUnless { it in cues }
    val correction = lesson?.points?.getOrNull(1)?.takeIf { warnings.isEmpty() && it !in cues }
    Surface(
        modifier = modifier.testTag("timer-details"),
        color = MaterialTheme.colorScheme.surface.copy(alpha = 0.7f),
        shape = RoundedCornerShape(20.dp),
    ) {
        LazyColumn(
            Modifier.fillMaxSize(),
            state = androidx.compose.runtime.key(step?.runtimeIndex) { androidx.compose.foundation.lazy.rememberLazyListState() },
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            voiceNotice?.let { notice ->
                item {
                    Surface(color = MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.72f), shape = RoundedCornerShape(14.dp)) {
                        Text(
                            notice,
                            modifier = Modifier.fillMaxWidth().padding(12.dp),
                            color = MaterialTheme.colorScheme.onErrorContainer,
                        )
                    }
                }
            }
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Info, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.width(9.dp))
                    Text("动作要领", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                    lesson?.let { MovementLink(it.id, onDemonstrate, showTitle = false) }
                }
            }
            if (showFigure && lesson?.animated == true && step.phase !in setOf("rest", "休息")) {
                item(key = "figure-${lesson.id}-${step.runtimeIndex}") {
                    TimerFigure(lesson, running && step.part in setOf(RuntimePart.ACTION, RuntimePart.SIDE),
                        Modifier.height(178.dp))
                }
            }
            if (cues.isEmpty()) {
                item { Text("保持稳定、自然呼吸。", color = MaterialTheme.colorScheme.secondary, style = MaterialTheme.typography.bodyMedium) }
            } else {
                items(cues) { cue -> Text(cue, style = MaterialTheme.typography.bodyLarge) }
            }
            breath?.let { item { Text("呼吸　" + it.removePrefix("呼吸："), color = MaterialTheme.colorScheme.tertiary) } }
            if (showFigure || !running) {
                form?.let { item { Text("姿势　$it", style = MaterialTheme.typography.bodyMedium) } }
                correction?.let { item { Text("调整　$it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.secondary) } }
            }
            if (warnings.isNotEmpty()) {
                item {
                    HorizontalDivider()
                    Spacer(Modifier.height(3.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = MaterialTheme.colorScheme.error)
                        Spacer(Modifier.width(9.dp))
                        Text("需要留意", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.SemiBold)
                    }
                }
                items(warnings) { warning -> Text(warning, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PostWorkoutSheet(
    session: TimerSessionFact,
    onDismiss: () -> Unit,
    onSave: (TrainingLog) -> Unit,
) {
    var heartRate by remember(session.id) { mutableStateOf("") }
    var effort by remember(session.id) { mutableStateOf<Float?>(null) }
    var result by remember(session.id) { mutableStateOf<String?>(null) }
    var notes by remember(session.id) { mutableStateOf("") }
    val title = session.routineSnapshot["title"]?.jsonPrimitive?.content ?: "训练"
    ShenkModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.background,
    ) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 22.dp)) {
            Column(Modifier.fillMaxWidth().weight(1f, fill = false)
                .verticalScroll(rememberScrollState()).padding(vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(if (session.completion == "completed") "计时完成" else "训练已结束",
                    style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Black)
                Text(title, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                HorizontalDivider()
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceAround) {
                    CompletionFact("有效训练", formatClock(session.activeSeconds))
                    CompletionFact("暂停", formatClock(session.pausedSeconds))
                    CompletionFact("总用时", formatClock(session.elapsedSeconds))
                }
                HorizontalDivider()
                OutlinedTextField(
                    value = heartRate,
                    onValueChange = { heartRate = it.filter(Char::isDigit).take(3) },
                    label = { Text("平均心率（可选）") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                )
                Column {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("体感强度", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        TextButton(onClick = { effort = if (effort == null) 5f else null }) {
                            Text(if (effort == null) "补充评分" else "清除评分")
                        }
                    }
                    effort?.let { value ->
                        Text(value.toInt().toString() + " / 10")
                        Slider(value = value, onValueChange = { effort = it }, valueRange = 1f..10f, steps = 8)
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("轻松", "合适", "吃力").forEach { value ->
                        if (value == result) Button(onClick = { result = null }, modifier = Modifier.weight(1f)) { Text(value) }
                        else FilledTonalButton(onClick = { result = value }, modifier = Modifier.weight(1f)) { Text(value) }
                    }
                }
                OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text("备注（可选）") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                Text(
                    "确认后计入训练记录。也可以稍后从训练页补充。",
                    color = MaterialTheme.colorScheme.secondary,
                    style = MaterialTheme.typography.bodySmall,
                )
            }
            Row(Modifier.fillMaxWidth().padding(vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                TextButton(onClick = onDismiss) { Text("稍后补充") }
                InkButton("保存正式记录",
                    onClick = {
                        onSave(
                            TrainingLog(
                                id = "android-timer-log-${session.id}",
                                date = session.date,
                                type = session.trainingType,
                                status = if (session.completion == "completed") "completed" else "short_version",
                                source = "timer",
                                title = title,
                                durationSec = session.actualSeconds,
                                averageHeartRate = heartRate.toIntOrNull(),
                                perceivedEffort = effort?.toInt(),
                                subjectiveResult = result,
                                notes = notes.takeIf(String::isNotBlank),
                                timerSessionId = session.id,
                                timerSessionIds = listOf(session.id),
                                calendarVisible = session.calendarVisible,
                                countsTowardTraining = session.countsTowardTraining,
                            ),
                        )
                    },
                    modifier = Modifier.weight(1f).testTag("post-workout-save"))
            }
        }
    }
}

@Composable
private fun CompletionFact(label: String, value: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, color = MaterialTheme.colorScheme.secondary, style = MaterialTheme.typography.labelSmall)
        Spacer(Modifier.height(5.dp))
        Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
    }
}

private val ACTIVE_TIMER_STATES = setOf(TimerEngineState.RUNNING, TimerEngineState.PAUSED)
private val TERMINAL_TIMER_STATES = setOf(TimerEngineState.COMPLETED, TimerEngineState.STOPPED)

private val RoutineRole.previewLabel: String
    get() = when (this) {
        RoutineRole.MAIN -> "主训练"
        RoutineRole.WARMUP -> "热身"
        RoutineRole.STRETCH -> "拉伸"
        RoutineRole.COOLDOWN -> "放松"
        RoutineRole.RECOVERY -> "恢复"
        RoutineRole.AUXILIARY -> "辅助"
    }

internal fun TimerSnapshot.nextLogicalStep(): RuntimeStep? {
    val currentLogicalIndex = currentStep?.logicalIndex ?: return null
    return steps.asSequence()
        .drop(currentStepIndex + 1)
        .firstOrNull { it.logicalIndex > currentLogicalIndex }
}

internal fun TimerSnapshot.totalRemainingSeconds(): Int {
    if (steps.isEmpty()) return 0
    val futureSeconds = steps.drop(currentStepIndex + 1).sumOf(RuntimeStep::seconds)
    return remainingSeconds + futureSeconds
}

private fun formatDuration(seconds: Int): String = when {
    seconds >= 3600 -> "${seconds / 3600} 小时 ${(seconds % 3600) / 60} 分"
    seconds >= 60 -> "${seconds / 60} 分 ${(seconds % 60).takeIf { it > 0 }?.let { "$it 秒" }.orEmpty()}".trim()
    else -> "$seconds 秒"
}

private fun formatClock(seconds: Int): String = "%02d:%02d".format(seconds / 60, seconds % 60)
