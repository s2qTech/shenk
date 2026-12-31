package io.s2qtech.shenk

import android.annotation.SuppressLint
import android.animation.ValueAnimator
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.animation.core.withInfiniteAnimationFrameMillis
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.automirrored.rounded.List
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import io.s2qtech.shenk.model.Movement
import io.s2qtech.shenk.model.MovementLibrary
import io.s2qtech.shenk.model.RoutineScene
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private val coral = InkOrange

@Composable
internal fun TrainingCoachStart(scene: RoutineScene?) {
    val app = LocalContext.current.applicationContext as ShenkApplication
    var chat by remember { mutableStateOf(false) }
    Surface(modifier = Modifier.fillMaxWidth().testTag("routine-scene-empty-${scene?.name?.lowercase() ?: "all"}"),
        shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface) {
        Row(Modifier.fillMaxWidth().padding(vertical = 24.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            InkMark("march", Modifier.size(75.dp, 135.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("今天想怎么练？", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Black)
                Text("告诉教练你的目标、手边的器械和今天有多少时间。", color = MaterialTheme.colorScheme.secondary)
                InkButton("请教练安排训练", { chat = true })
            }
        }
    }
    if (chat) ShenkModalBottomSheet(onDismissRequest = { chat = false }) {
        CoachWorkspace(app.planCollaborationRepository, app.dailyReviewRepository, { chat = false }, "返回训练")
    }
}

@Composable
internal fun MovementBrowser() {
    var open by remember { mutableStateOf(false) }
    TextButton({ open = true }, modifier = Modifier.testTag("movement-library")) { Text("动作库 ↗", fontWeight = FontWeight.Bold) }
    if (open) MovementDialog(null) { open = false }
}

@Composable
internal fun MovementLinks(ids: List<String>) {
    if (ids.isNotEmpty()) Column { ids.forEach { MovementLink(it) } }
}

@Composable
internal fun MovementLink(id: String, beforeOpen: () -> Unit = {}, showTitle: Boolean = true) {
    val movement = MovementLibrary.byId[id] ?: return
    var open by remember(id) { mutableStateOf(false) }
    TextButton(onClick = { beforeOpen(); open = true }, modifier = Modifier.testTag("demonstrate-$id")) {
        if (movement.animated) Icon(Icons.Rounded.PlayArrow, null, tint = coral, modifier = Modifier.size(20.dp))
        Text((if (showTitle) movement.title + " · " else "") + if (movement.animated) "看示范" else "看要点")
    }
    if (open) MovementDialog(movement) { open = false }
}

@Composable
private fun MovementDialog(initial: Movement?, close: () -> Unit) {
    var selected by remember { mutableStateOf(initial) }
    var query by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("全部") }
    var asking by remember { mutableStateOf(false) }
    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    val back: () -> Unit = { if (asking) asking = false else if (initial == null && selected != null) selected = null else close() }
    Dialog(onDismissRequest = back, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        val view = LocalView.current
        val light = !isSystemInDarkTheme()
        SideEffect {
            (view.parent as? DialogWindowProvider)?.window?.let { window ->
                WindowCompat.getInsetsController(window, view).apply {
                    isAppearanceLightStatusBars = light
                    isAppearanceLightNavigationBars = light
                }
            }
        }
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
            val m = selected
            if (asking && m != null) {
                val app = LocalContext.current.applicationContext as ShenkApplication
                Box(Modifier.safeDrawingPadding()) {
                    CoachWorkspace(app.planCollaborationRepository, app.dailyReviewRepository, back, "返回动作",
                        initialMessage = m.title + "怎么练，有哪些地方需要注意？")
                }
            } else Column(Modifier.safeDrawingPadding().padding(horizontal = 18.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    IconButton(back) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "返回") }
                    Text(m?.title ?: "动作库", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold)
                    if (initial == null && m != null) TextButton({ asking = true }) { Text("问教练") }
                }
                if (m != null) key(m.id) {
                    Box(Modifier.weight(1f)) { MovementLesson(m) { selected = it } }
                    HorizontalDivider()
                    InkButton("看好了", close, Modifier.fillMaxWidth().padding(vertical = 10.dp))
                } else {
                    OutlinedTextField(query, { query = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                        placeholder = { Text("搜索动作、部位或器械") }, shape = MaterialTheme.shapes.medium)
                    val kinds = remember { listOf("全部","3D") + MovementLibrary.all.map { it.kind }.distinct() }
                    MovementTabs(kinds, kinds.indexOf(category)) { category = kinds[it] }
                    val matches = remember(category, query) {
                        MovementLibrary.all.filter { item ->
                            (category == "全部" || category == item.kind || category == "3D" && item.animated) &&
                                query.trim().split(' ').all { word ->
                                    (listOf(item.title, item.kind, item.family, item.equipment, item.aliases) +
                                        item.legacy).joinToString(" ").contains(word, ignoreCase = true)
                                }
                        }
                    }
                    LaunchedEffect(category, query) { if (list.firstVisibleItemIndex >= matches.size) list.scrollToItem(0) }
                    LazyColumn(state = list, modifier = Modifier.testTag("movement-results")) {
                        if (matches.isEmpty()) item { Text("没有找到动作，试试其他关键词。", Modifier.padding(18.dp)) }
                        items(matches, key = { it.id }) { item ->
                            ListItem(
                            leadingContent = {
                                if (item.animated) PoseThumbnail(item.id, Modifier.size(60.dp, 58.dp))
                                else Box(Modifier.size(60.dp, 58.dp), contentAlignment = Alignment.Center) {
                                    Icon(androidx.compose.material.icons.Icons.AutoMirrored.Rounded.List, null, tint = MaterialTheme.colorScheme.secondary)
                                }
                            },
                                headlineContent = { Text(item.title, fontWeight = FontWeight.SemiBold) },
                                supportingContent = { Text(item.kind + " · " + item.equipment) },
                                trailingContent = { Text(if (item.animated) "3D 示范  ›" else "分步要点  ›") },
                                modifier = Modifier.clickable { selected = item }.testTag("movement-" + item.id),
                            )
                            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MovementTabs(labels: List<String>, index: Int, choose: (Int) -> Unit) {
    if (labels.size in 3..7) {
        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            labels.forEachIndexed { i, label ->
                Surface(onClick = { choose(i) }, selected = index == i, modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(9.dp), color = if (index == i) MaterialTheme.colorScheme.primary
                        else MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                        Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.Center) {
                        Text(label, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
        return
    }
    Row(Modifier.horizontalScroll(rememberScrollState()).padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        labels.forEachIndexed { i, label ->
            FilterChip(selected = i == index, onClick = { choose(i) }, label = { Text(label) },
                shape = CircleShape, border = null,
                colors = FilterChipDefaults.filterChipColors(containerColor = MaterialTheme.colorScheme.surfaceContainer,
                    selectedContainerColor = MaterialTheme.colorScheme.primary,
                    selectedLabelColor = MaterialTheme.colorScheme.onPrimary))
        }
    }
}

@Composable
private fun MovementLesson(m: Movement, select: (Movement) -> Unit) {
    var angle by remember { mutableIntStateOf(0) }
    var note by remember { mutableIntStateOf(0) }
    var playing by remember { mutableStateOf(m.animated && !m.fixed && ValueAnimator.areAnimatorsEnabled()) }
    var slow by remember { mutableStateOf(false) }
    var progress by remember { mutableFloatStateOf(m.phase.toFloat()) }
    val camera = remember { MotionCamera() }
    val alternating = m.id in listOf("deadbug", "shouldertap", "march", "knee")
    val active by remember {
        derivedStateOf {
            val p = if (alternating) progress * 2 % 1f else progress
            when {
                p < .13f || p >= .985f -> 0
                p < (if (m.id == "wallsit") .72f else .58f) -> 1
                else -> 2
            }
        }
    }
    val related = remember(m.id) { MovementLibrary.all.filter { it.id != m.id && it.family == m.family }.take(4) }
    fun choose(index: Int) {
        angle = index
        if (index >= 3) note = 2
        camera.send(when (index) {
            1 -> "view.focus('full');view.angle(Math.PI/2,0)"
            2 -> "view.focus('full');view.angle(0,0)"
            3 -> "view.focus('hands')"
            4 -> "view.focus('feet')"
            else -> "view.reset()"
        })
    }
    Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (m.animated) {
            Figure(m, camera, playing, slow, { progress }, { progress = it }, { angle = -1 })
            if (!m.fixed) {
                Slider(value = progress, onValueChange = { playing = false; progress = it; camera.send("view.seek($it)") },
                    modifier = Modifier.fillMaxWidth().semantics { contentDescription = "示范进度" },
                    colors = SliderDefaults.colors(thumbColor = MaterialTheme.colorScheme.primary,
                        activeTrackColor = InkOrange, inactiveTrackColor = MaterialTheme.colorScheme.outlineVariant))
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween) {
                if (!m.fixed) {
                    IconButton({ playing = !playing }, modifier = Modifier.testTag("motion-play")) {
                        if (playing) Text("Ⅱ", modifier = Modifier.semantics { contentDescription = "暂停示范" })
                        else Icon(Icons.Rounded.PlayArrow, "播放")
                    }
                    TextButton({ slow = !slow }) { Text(if (slow) "0.5×" else "1×") }
                } else Text("保持姿势", fontWeight = FontWeight.Bold)
                Text("拖动旋转", color = MaterialTheme.colorScheme.secondary, style = MaterialTheme.typography.bodySmall)
                TextButton(onClick = { choose(0) }) { Text("复位") }
            }
            MovementTabs(listOf("全身","正面","侧面","手位","脚位"), angle, ::choose)
        }
        Text(m.kind + " · " + m.equipment + if (m.animated) " · 三维示范" else " · 分步要点",
            Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.secondary)
        Text(m.muscle.ifBlank { "动作指导" }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Black)
        MovementTabs(listOf("动作","要点","手脚"), note) { note = it }
        val lines = when (note) { 1 -> m.points; 2 -> listOf(m.hands,m.feet); else -> m.cues }
        lines.forEachIndexed { i, line ->
            val playable = note == 0 && m.animated && !m.fixed
            val selected = playable && i == active
            Row(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small)
                .background(if (selected) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
                .then(if (!playable) Modifier else Modifier.testTag("motion-stage-$i")
                    .clickable(onClickLabel = "暂停并查看第 ${i+1} 步") {
                        playing = false
                        progress = (if (alternating) .5f else 1f) * listOf(.025f, .48f, .82f).getOrElse(i) { .48f }
                        camera.send("view.seek($progress)")
                    })
                .padding(horizontal = 8.dp, vertical = 11.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(if (note == 2) listOf("手","脚")[i] else "0${i+1}.",
                    fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.tertiary)
                Text(line, style = MaterialTheme.typography.bodyLarge)
            }
        }
        val variants = listOf("wallpush","counter","benchpush","kneepush","push","widepush","narrowpush")
        if (m.id in variants) MovementTabs(listOf("墙面","高台","低台","跪姿","标准","宽距","窄距"), variants.indexOf(m.id)) {
            select(MovementLibrary.byId.getValue(variants[it]))
        }
        if (related.isNotEmpty()) Text("同类动作", Modifier.padding(top = 16.dp),
            style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Black)
        related.forEach { next ->
            Row(Modifier.fillMaxWidth().clickable { select(next) }.padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                if (next.animated) PoseThumbnail(next.id, Modifier.size(49.dp))
                Text(next.title, Modifier.weight(1f), fontWeight = FontWeight.Bold)
                Text(next.equipment + "  ›", color = MaterialTheme.colorScheme.secondary)
            }
            HorizontalDivider()
        }
    }
}

// Only the bundled drawing engine receives camera numbers and catalogue constants.
// No remote page, storage, JS bridge, records, model output or timer is exposed.
private class MotionCamera {
    var canvas by mutableStateOf<WebView?>(null)
    fun send(command: String) { canvas?.evaluateJavascript(command, null) }
}

@Composable
internal fun PoseThumbnail(id: String, modifier: Modifier) {
    val context = LocalContext.current
    val image by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, id) {
        value = withContext(Dispatchers.IO) {
            runCatching {
                context.assets.open("poses/$id.webp").use { android.graphics.BitmapFactory.decodeStream(it).asImageBitmap() }
            }.getOrNull()
        }
    }
    Box(modifier, contentAlignment = Alignment.Center) {
        image?.let { Image(it, contentDescription = null, modifier = Modifier.fillMaxSize(), colorFilter = inkFilter()) }
    }
}

/** Inline illustration only. The timer owns playback state and never waits for the canvas. */
@Composable
internal fun TimerFigure(m: Movement, running: Boolean, modifier: Modifier) {
    val camera = remember(m.id) { MotionCamera() }
    val view = camera.canvas
    LaunchedEffect(view, running) {
        camera.send("view.play(${running && !m.fixed && m.id != "wallsit" && ValueAnimator.areAnimatorsEnabled()})")
    }
    Box(modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp))
        .testTag("timer-figure-${m.id}"), contentAlignment = Alignment.Center) {
        key(m.id) {
            Figure(m, camera, playing = false, slow = false, position = { 0f }, progress = {}, onDrag = {}, inline = true)
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun Figure(m: Movement, camera: MotionCamera, playing: Boolean, slow: Boolean,
    position: () -> Float, progress: (Float) -> Unit, onDrag: () -> Unit, inline: Boolean = false) {
    val dark = isSystemInDarkTheme()
    val source by produceState<String?>(null) {
        value = withContext(Dispatchers.IO) { MovementLibrary.renderer }
    }
    val ready = camera.canvas != null
    var painted by remember(m.id) { mutableStateOf(false) }
    LaunchedEffect(playing, slow, ready) {
        if (!playing || !ready) return@LaunchedEffect
        var last = withInfiniteAnimationFrameMillis { it }
        while (true) {
            val now = withInfiniteAnimationFrameMillis { it }
            if (now - last < 40) continue
            val period = when (m.id) { "wallsit" -> 6000f; "march", "knee" -> 2520f; else -> 4650f }
            val q = (position() + (now - last).coerceAtMost(90) * (if (slow) .5f else 1f) / period) % 1f
            progress(q)
            camera.send("view.seek($q)")
            last = now
        }
    }
    val size = if (inline) Modifier.fillMaxSize()
        else Modifier.fillMaxWidth().heightIn(max = 360.dp).aspectRatio(1.32f).testTag("motion-canvas")
    Box(size) {
        if (!painted) PoseThumbnail(m.id, Modifier.matchParentSize())
        source?.let { engine ->
            AndroidView(modifier = Modifier.fillMaxSize(), factory = { context ->
                WebView(context).apply {
                    settings.apply {
                        allowFileAccess = false
                        allowContentAccess = false
                        blockNetworkLoads = true
                        domStorageEnabled = false
                        javaScriptEnabled = true
                    }
                    setBackgroundColor(android.graphics.Color.TRANSPARENT)
                    webChromeClient = object : android.webkit.WebChromeClient() {
                        override fun onReceivedTitle(view: WebView?, title: String?) {
                            if (title == "pose-ready") painted = true
                        }
                    }
                    webViewClient = object : WebViewClient() {
                        override fun onPageFinished(view: WebView, url: String?) { camera.canvas = view }
                    }
                    check(m.id.matches(Regex("[a-z][a-z0-9_]{0,47}")))
                    loadDataWithBaseURL(null, """
                        <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
                        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
                        <body style="margin:0;overflow:hidden"><canvas id="figure" width="840" height="750"
                        style="display:block;position:fixed;inset:0;width:100%;height:100%;object-fit:contain;filter:${if (dark) "invert(1) hue-rotate(180deg)" else "none"}"></canvas>
                        <script>$engine
                        const view=ShenkInk.startStudio(document.querySelector('canvas'),
                            {id:'${m.id}',phase:${m.phase},yaw:${m.yaw}},false,
                            () => { if (document.title !== "pose-ready") document.title = "pose-ready"; });
                        </script>
                    """.trimIndent(), "text/html", "utf-8", null)
                }
            }, onRelease = { view -> camera.canvas = null; view.stopLoading(); view.destroy() })
        }
        if (inline) Box(Modifier.matchParentSize().semantics { contentDescription = m.title + "动作参考" })
        else Box(Modifier.matchParentSize().pointerInput(camera) {
            detectDragGestures { change, delta ->
                change.consume()
                onDrag()
                camera.send("view.turn(${delta.x * .012f / density},${-delta.y * .009f / density})")
            }
        })
    }
}
