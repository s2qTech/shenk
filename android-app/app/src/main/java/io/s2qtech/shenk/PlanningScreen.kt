package io.s2qtech.shenk

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.s2qtech.shenk.sync.PlanCollaborationRepository
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
fun PlanningRoute(
    repository: PlanCollaborationRepository,
    initialFeedback: Boolean = false,
    onBack: () -> Unit,
) {
    val app = LocalContext.current.applicationContext as ShenkApplication
    Box(Modifier.fillMaxWidth().testTag("planning-screen")) {
        CoachWorkspace(repository, app.dailyReviewRepository, onBack, "返回今日",
            initialMessage = if (initialFeedback) "帮我复盘这一周的训练和恢复情况，下一周怎么安排？" else "")
    }
}

@Composable
internal fun PlanningSubpageHeader(
    title: String,
    subtitle: String,
    onBack: () -> Unit,
    backLabel: String = "返回计划",
    onSettings: (() -> Unit)? = null,
) {
    Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            TextButton(
                onClick = onBack,
                modifier = Modifier.testTag("planning-subpage-back"),
                contentPadding = PaddingValues(horizontal = 0.dp, vertical = 8.dp),
            ) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null)
                Text(backLabel)
            }
            onSettings?.let { TextButton(onClick = it) { Text("教练设置") } }
        }
        Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
        Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.secondary)
    }
}

internal fun formatPlanAppliedAt(raw: String, zoneId: ZoneId = ZoneId.systemDefault()): String =
    runCatching {
        DateTimeFormatter.ofPattern("M月d日 HH:mm", Locale.CHINA)
            .format(Instant.parse(raw).atZone(zoneId))
    }.getOrElse { raw }
