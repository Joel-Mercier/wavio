package com.jmercier.wavio.wear.ui

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.unit.Dp

private const val SWEEP_MS = 1400
private const val PAUSE_MS = 600
private const val BAND_ANGLE = 120f

/** Lighter than the ring's own green, so it also shows over the played part. */
private val BandColor = Color(0xFF6EE7B7)

/**
 * The phone seek bar's buffering pulse, bent around the progress ring: a band
 * of light runs along it, rests, and starts again.
 */
@Composable
fun BufferingSweep(
  startAngle: Float,
  ringAngle: Float,
  strokeWidth: Dp,
  modifier: Modifier = Modifier,
) {
  val travel by rememberInfiniteTransition(label = "buffering").animateFloat(
    initialValue = 0f,
    targetValue = 1f,
    animationSpec = infiniteRepeatable(
      keyframes {
        durationMillis = SWEEP_MS + PAUSE_MS
        0f at 0 using CubicBezierEasing(0.42f, 0f, 0.58f, 1f)
        1f at SWEEP_MS
      },
    ),
    label = "travel",
  )
  Canvas(modifier) {
    val bandStart = -BAND_ANGLE + travel * (ringAngle + BAND_ANGLE)
    val from = maxOf(0f, -bandStart)
    val to = minOf(BAND_ANGLE, ringAngle - bandStart)
    if (to <= from) return@Canvas
    val stroke = strokeWidth.toPx()
    val band = BAND_ANGLE / 360f
    rotate(startAngle + bandStart) {
      drawArc(
        brush = Brush.sweepGradient(
          0f to Color.Transparent,
          band / 2 to BandColor,
          band to Color.Transparent,
          1f to Color.Transparent,
        ),
        startAngle = from,
        sweepAngle = to - from,
        useCenter = false,
        topLeft = Offset(stroke / 2, stroke / 2),
        size = Size(size.width - stroke, size.height - stroke),
        style = Stroke(stroke),
      )
    }
  }
}
