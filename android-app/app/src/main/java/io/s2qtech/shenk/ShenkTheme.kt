package io.s2qtech.shenk

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal val InkOrange = Color(0xFFFF501B)
internal val InkBlack = Color(0xFF0C0C0C)

internal val ShenkLightColors = lightColorScheme(
    primary = Color(0xFF0B0B0B),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFF3F3F3),
    onPrimaryContainer = Color(0xFF0C0C0C),
    secondary = Color(0xFF4F4F4F),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFF1F1F1),
    onSecondaryContainer = Color(0xFF2A2A2A),
    tertiary = Color(0xFFAD3004),
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFFFE6D8),
    onTertiaryContainer = Color(0xFF431A08),
    background = Color(0xFFFFFFFF),
    onBackground = Color(0xFF0C0C0C),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF0C0C0C),
    surfaceDim = Color(0xFFE3E3E3),
    surfaceBright = Color(0xFFFFFFFF),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFFFFFFF),
    surfaceVariant = Color(0xFFF4F4F4),
    onSurfaceVariant = Color(0xFF474747),
    surfaceContainer = Color(0xFFF7F7F7),
    surfaceContainerHigh = Color(0xFFEEEEEE),
    surfaceContainerHighest = Color(0xFFE9E9E9),
    // This token is also used for supporting text. Keep 4.5:1 contrast even on
    // surfaceVariant, not only the page background.
    outline = Color(0xFF595959),
    outlineVariant = Color(0xFFDEDEDE),
    error = Color(0xFFB3261E),
    onError = Color.White,
    errorContainer = Color(0xFFFFDAD6),
    onErrorContainer = Color(0xFF410002),
)

internal val ShenkDarkColors = darkColorScheme(
    primary = Color(0xFFFFAC83),
    onPrimary = Color(0xFF421909),
    primaryContainer = Color(0xFF513226),
    onPrimaryContainer = Color(0xFFFFDDC9),
    secondary = Color(0xFFD1C8C5),
    onSecondary = Color(0xFF312B2A),
    secondaryContainer = Color(0xFF403A39),
    onSecondaryContainer = Color(0xFFEBE2E0),
    tertiary = Color(0xFFFFC8AF),
    onTertiary = Color(0xFF452316),
    tertiaryContainer = Color(0xFF60341F),
    onTertiaryContainer = Color(0xFFFFE3D4),
    background = Color(0xFF131112),
    onBackground = Color(0xFFF2EDEB),
    surface = Color(0xFF1C191A),
    onSurface = Color(0xFFF2EDEB),
    surfaceDim = Color(0xFF0E0D0D),
    surfaceBright = Color(0xFF393436),
    surfaceContainerLowest = Color(0xFF0D0B0B),
    surfaceContainerLow = Color(0xFF1C191A),
    surfaceVariant = Color(0xFF2E292A),
    onSurfaceVariant = Color(0xFFD5CCCA),
    surfaceContainer = Color(0xFF211E1F),
    surfaceContainerHigh = Color(0xFF2A2728),
    surfaceContainerHighest = Color(0xFF353031),
    outline = Color(0xFFAFA7A5),
    outlineVariant = Color(0xFF484243),
    error = Color(0xFFFFB4AB),
    onError = Color(0xFF690005),
    errorContainer = Color(0xFF93000A),
    onErrorContainer = Color(0xFFFFDAD6),
)

private val ShenkTypography = Typography(
    displaySmall = TextStyle(
        fontSize = 44.sp,
        lineHeight = 48.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = (-1.2).sp,
    ),
    headlineLarge = TextStyle(
        fontSize = 30.sp,
        lineHeight = 39.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = (-0.7).sp,
    ),
    headlineMedium = TextStyle(fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.Bold),
    headlineSmall = TextStyle(fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.Bold),
    titleLarge = TextStyle(fontSize = 20.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold),
    titleMedium = TextStyle(fontSize = 17.sp, lineHeight = 24.sp, fontWeight = FontWeight.Medium),
    titleSmall = TextStyle(fontSize = 15.sp, lineHeight = 21.sp, fontWeight = FontWeight.Medium),
    bodyLarge = TextStyle(fontSize = 17.sp, lineHeight = 26.sp, fontWeight = FontWeight.Normal),
    bodyMedium = TextStyle(fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.Normal),
    bodySmall = TextStyle(fontSize = 13.sp, lineHeight = 19.sp, fontWeight = FontWeight.Normal),
    labelLarge = TextStyle(fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold),
    labelMedium = TextStyle(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium),
    labelSmall = TextStyle(fontSize = 11.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium),
)

private val ShenkShapes = Shapes(
    extraSmall = androidx.compose.foundation.shape.RoundedCornerShape(9.dp),
    small = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
    medium = androidx.compose.foundation.shape.RoundedCornerShape(14.dp),
    large = androidx.compose.foundation.shape.RoundedCornerShape(18.dp),
)

@Composable
fun ShenkTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) ShenkDarkColors else ShenkLightColors,
        typography = ShenkTypography,
        shapes = ShenkShapes,
        content = content,
    )
}
