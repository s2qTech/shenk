package io.s2qtech.shenk

import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import io.s2qtech.shenk.model.MovementLibrary
import io.s2qtech.shenk.model.RoutineStep
import io.s2qtech.shenk.model.RoutineTemplate
import io.s2qtech.shenk.timer.expandRoutine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

/** Only adjacent, explicitly named phases form a group. The clock supplies all durations. */
internal data class InkPhase(val label: String?, val steps: List<RoutineStep>, val seconds: Int) {
    val title: String get() = label ?: steps.first().name
    val symbol: String? get() = when (label) {
        "热身" -> "march"
        "拉伸", "放松", "冷身" -> "stretch"
        else -> steps.firstNotNullOfOrNull { step ->
            MovementLibrary.step(step.raw)?.takeIf { it.animated || it.id == "walk" }?.id
        }
    }
}

internal fun inkPhaseLabel(value: String?): String? {
    val phase = value?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    return when (phase.lowercase().replace('-', '_')) {
        "warmup", "warm_up" -> "热身"
        "main", "work" -> "主练"
        "training" -> "训练"
        "strength" -> "力量"
        "stretch", "cooldown", "cool_down" -> "放松"
        "recovery" -> "恢复"
        "rest" -> "休息"
        "cardio", "indoor_cardio" -> "有氧"
        "activation" -> "唤醒"
        "density" -> "密度"
        "mobility" -> "活动"
        else -> phase
    }
}

internal fun RoutineTemplate.inkPhases(): List<InkPhase> {
    val seconds = expandRoutine(this).groupBy { it.sourceStepId }.mapValues { entry -> entry.value.sumOf { it.seconds } }
    val grouped = mutableListOf<Pair<String?, MutableList<RoutineStep>>>()
    steps.forEach { step ->
        val label = inkPhaseLabel(step.phase)
        if (label == null || grouped.lastOrNull()?.first != label) grouped.add(label to mutableListOf())
        grouped.last().second.add(step)
    }
    return grouped.map { (label, members) ->
        InkPhase(label, members, members.sumOf { seconds[it.stepId] ?: it.durationSeconds })
    }
}

internal fun List<InkPhase>.scopeLabel() =
    if (size > 1 && all { it.label != null }) "$size 个阶段" else "${sumOf { it.steps.size }} 个环节"

internal fun RoutineTemplate.inkOverview(): List<InkPhase> {
    val phases = inkPhases()
    if (phases.size != 1 || steps.size == 1) return phases
    val times = expandRoutine(this).groupBy { it.sourceStepId }
    return steps.map { InkPhase(null, listOf(it), times[it.stepId]?.sumOf { r -> r.seconds } ?: it.durationSeconds) }
}

internal fun inkDuration(seconds: Int): String = when {
    seconds < 60 -> "$seconds 秒"
    seconds % 60 == 0 -> "${seconds / 60} 分钟"
    else -> "${seconds / 60} 分 ${seconds % 60} 秒"
}

internal fun typeSymbol(type: String): String? = when (type) {
    "strength", "home_strength", "travel_strength" -> "squat"
    "easy_walk", "quality_walk", "walking", "walk", "easyWalk", "qualityWalk" -> "walk"
    "indoor_cardio", "indoorCardio", "warmup" -> "march"
    "recovery", "stretch", "seat_recovery" -> "stretch"
    else -> null
}

private data class ArtCut(val left: Int, val top: Int, val width: Int, val height: Int)
private val artCuts = mapOf(
    "march" to ArtCut(128,142,752,1276),
    "squat" to ArtCut(123,121,778,784),
    "stretch" to ArtCut(217,119,595,1321),
    "plank" to ArtCut(89,323,1357,393),
    "wallpush" to ArtCut(220,119,836,1032),
    "walk" to ArtCut(80,147,823,1281),
)
private val illustrations = object : LruCache<String, ImageBitmap>(4 * 1024 * 1024) {
    override fun sizeOf(key: String, value: ImageBitmap) = value.width * value.height * 4
}

@Composable
internal fun inkFilter(): ColorFilter? = if (!isSystemInDarkTheme()) null else remember {
    // Invert neutral tones, preserving the red-orange joint marks.
    ColorFilter.colorMatrix(ColorMatrix(floatArrayOf(
        0f, 0f, -1f, 0f, 255f,
        -1f, 1f, -1f, 0f, 255f,
        -1f, 0f, 0f, 0f, 255f,
        0f, 0f, 0f, 1f, 0f,
    )))
}

/** All filenames come from the bundled set or catalogue. A custom step gets its sequence number. */
@Composable
internal fun InkMark(id: String?, modifier: Modifier, number: Int = 1, alignBottom: Boolean = false) {
    val cut = artCuts[id]
    if (id == null || cut == null) {
        if (id != null && MovementLibrary.byId[id]?.animated == true) PoseThumbnail(id, modifier)
        else Box(modifier, contentAlignment = Alignment.Center) {
            Text(number.toString().padStart(2, '0'), color = MaterialTheme.colorScheme.outline,
                style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Black)
        }
        return
    }
    val image by produceState(illustrations.get(id), id) {
        value = illustrations.get(id) ?: withContext(Dispatchers.IO) {
            MovementLibrary::class.java.getResourceAsStream("/motion/art/$id.png")?.use { stream ->
                val options = BitmapFactory.Options().apply { inSampleSize = 2 }
                BitmapFactory.decodeStream(stream, null, options)?.asImageBitmap()?.also { illustrations.put(id, it) }
            }
        }
    }
    val filter = inkFilter()
    Canvas(modifier) {
        val art = image ?: return@Canvas
        val maxHeight = if (!alignBottom) size.height else size.height * when (id) {
            "squat" -> .74f
            "march", "wallpush", "walk" -> .9f
            else -> 1f
        }
        val scale = minOf(maxHeight / cut.height, size.width / cut.width)
        val w = (cut.width * scale).roundToInt().coerceAtLeast(1)
        val h = (cut.height * scale).roundToInt().coerceAtLeast(1)
        val top = if (alignBottom && id != "plank") size.height - h else (size.height - h) / 2
        drawImage(art, srcOffset = IntOffset(cut.left/2, cut.top/2),
            srcSize = IntSize(cut.width/2, cut.height/2), dstSize = IntSize(w,h),
            dstOffset = IntOffset(((size.width-w)/2).roundToInt(), top.roundToInt()),
            colorFilter = filter, filterQuality = FilterQuality.Medium,
            blendMode = if (filter == null) BlendMode.Multiply else BlendMode.Screen)
    }
}

@Composable
internal fun CoachSignal(modifier: Modifier) {
    Canvas(modifier) {
        listOf(.29f,.72f,.99f,.55f,.4f).forEachIndexed { index, height ->
            val x = size.width * (.065f + index * .217f)
            val r = size.height * height * .42f
            drawLine(InkOrange, Offset(x,center.y-r), Offset(x,center.y+r), size.minDimension * .115f, StrokeCap.Round)
        }
    }
}

@Composable
internal fun InkButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, play: Boolean = false, enabled: Boolean = true) {
    Button(onClick, enabled = enabled, modifier = modifier.heightIn(min = 54.dp),
        shape = RoundedCornerShape(13.dp), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 9.dp),
        colors = ButtonDefaults.buttonColors(containerColor = InkOrange, contentColor = InkBlack)) {
        if (play) Icon(Icons.Rounded.PlayArrow, null, Modifier.size(28.dp))
        Text(text, fontWeight = FontWeight.Black, fontSize = 18.sp, lineHeight = 24.sp)
    }
}
