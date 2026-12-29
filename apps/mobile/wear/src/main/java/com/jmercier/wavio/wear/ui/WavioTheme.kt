package com.jmercier.wavio.wear.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.wear.compose.material.Colors
import androidx.wear.compose.material.MaterialTheme

/** The phone app's emerald-500 and emerald-700. */
private val Emerald = Color(0xFF10B981)
private val EmeraldDark = Color(0xFF047857)

/** HEADER_TINT on the phone: what the player falls back on without a cover. */
val DefaultTint = Color(0xFF1D382A)

/** Behind secondary buttons, see-through so the cover's colour carries on. */
val ButtonSurface = Color.White.copy(alpha = 0.14f)

/** Brightest a tint may be and still give white text a 4.5:1 contrast. */
private const val MAX_TINT_LUMINANCE = 0.18f
private const val TINT_FADE_MS = 600

@Composable
fun WavioTheme(content: @Composable () -> Unit) {
  MaterialTheme(
    colors = Colors(
      primary = Emerald,
      primaryVariant = EmeraldDark,
      secondary = Emerald,
      secondaryVariant = EmeraldDark,
      surface = Color(0xFF26272C),
      onPrimary = Color.Black,
      onSecondary = Color.Black,
      onSurfaceVariant = Color(0xFFCCCCCC),
    ),
    content = content,
  )
}

/**
 * The cover's colour as a glow on black. It reaches black well inside the
 * screen: Play's Wear rules ask for a black background.
 */
@Composable
fun CoverGlow(tint: Color, centerY: Float) {
  val color by animateColorAsState(readable(tint), tween(TINT_FADE_MS), label = "tint")
  Box(
    Modifier.fillMaxSize().drawBehind {
      drawRect(
        Brush.radialGradient(
          0f to color,
          0.45f to color.copy(alpha = 0.5f).compositeOver(Color.Black),
          1f to Color.Black,
          center = Offset(size.width / 2, size.height * centerY),
          radius = size.height * 0.62f,
        ),
      )
    },
  )
}

private fun readable(tint: Color): Color {
  var color = tint
  while (color.luminance() > MAX_TINT_LUMINANCE) color = lerp(color, Color.Black, 0.1f)
  return color
}
