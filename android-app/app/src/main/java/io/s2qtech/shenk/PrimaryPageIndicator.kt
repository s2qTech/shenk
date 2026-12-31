package io.s2qtech.shenk

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun PagerDrivenPrimaryPageIndicator(pagerState: PagerState, onSelect: (Int) -> Unit) {
    val density = LocalDensity.current
    val short = LocalWindowInfo.current.containerSize.height / density.density <
        if (density.fontScale > 1.25f) 770 else 610
    Column(Modifier.fillMaxWidth()) {
        if (!short) {
            Row(Modifier.padding(start = 19.dp, top = 3.dp).heightIn(min = 50.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Canvas(Modifier.size(36.dp, 26.dp)) {
                    val points = listOf(0f to .55f, .17f to .55f, .34f to .1f, .65f to .91f, .83f to .51f, 1f to .51f)
                    points.zipWithNext { a, b ->
                        drawLine(InkOrange, Offset(a.first * size.width, a.second * size.height),
                            Offset(b.first * size.width, b.second * size.height), 3.5.dp.toPx(), StrokeCap.Round)
                    }
                }
                Text("身刻", color = MaterialTheme.colorScheme.onBackground,
                    fontWeight = FontWeight.Black, fontSize = 25.sp, lineHeight = 32.sp)
            }
        }
        BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 9.dp)) {
            Row(Modifier.fillMaxWidth().selectableGroup()) {
                listOf("日历", "今日", "训练").forEachIndexed { index, label ->
                    val selected = pagerState.currentPage == index
                    Box(Modifier.weight(1f).selectable(selected, role = Role.Tab, onClick = { onSelect(index) })
                        .testTag("primary-tab-$index").heightIn(min = if (short) 48.dp else 58.dp).padding(bottom = 5.dp),
                        contentAlignment = Alignment.Center) {
                        Text(label, fontSize = if (short) 17.sp else 21.sp, lineHeight = 28.sp,
                            fontWeight = if (selected) FontWeight.Black else FontWeight.Medium,
                            color = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            HorizontalDivider(Modifier.align(Alignment.BottomCenter))
            val slot = maxWidth / 3
            val width = (slot * .46f).coerceAtMost(69.dp)
            Box(Modifier.align(Alignment.BottomStart)
                .offset {
                    val position = pagerState.currentPage + pagerState.currentPageOffsetFraction
                    val x = (slot - width) / 2 + slot * (primaryPageIndicatorTravelDp(position) / 15f)
                    androidx.compose.ui.unit.IntOffset(x.roundToPx(), 0)
                }
                .width(width).height(6.dp).background(InkOrange))
        }
    }
}

internal fun primaryPageIndicatorTravelDp(pagePosition: Float): Float =
    pagePosition.coerceIn(0f, 2f) * 15f
