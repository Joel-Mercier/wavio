package com.jmercier.wavio.wear.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.wear.compose.foundation.ExperimentalWearFoundationApi
import androidx.wear.compose.foundation.rememberActiveFocusRequester
import androidx.wear.compose.material.CircularProgressIndicator
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.TimeText
import com.jmercier.wavio.wear.data.Artwork
import com.jmercier.wavio.wear.data.CommandSender
import com.jmercier.wavio.wear.data.PhoneRepository
import kotlinx.coroutines.delay

/** Milliseconds of seek per pixel of rotary scroll. One full crank ≈ 30s. */
private const val ROTARY_MS_PER_PIXEL = 120L

/** Rotary settles before we send, so a long crank is one command, not fifty. */
private const val SEEK_DEBOUNCE_MS = 350L

private const val NO_PENDING_SEEK = -1L

private const val PAGE_PLAYER = 0
private const val PAGE_COUNT = 2

private const val TOP_ANGLE = 270f
private val RING_WIDTH = 3.dp

/** Behind the cover, as a fraction of the screen height. */
private const val GLOW_CENTER_Y = 0.25f

/** From this size up the clock fits above the cover, even at the largest font. */
private const val ROOMY_SCREEN_DP = 220

/**
 * The player, in two pages. They stack vertically so that a swipe to the right
 * stays free for closing the app.
 */
@OptIn(ExperimentalWearFoundationApi::class)
@Composable
fun NowPlayingScreen(
  repository: PhoneRepository,
  commands: CommandSender,
  onOpenQueue: () -> Unit,
) {
  val state by repository.state.collectAsStateWithLifecycle()
  val artwork by repository.artwork.collectAsStateWithLifecycle()
  val reachable by repository.phoneReachable.collectAsStateWithLifecycle()
  val reply by repository.reply.collectAsStateWithLifecycle()
  val tickedPosition by rememberPositionMs(state)
  val pagerState = rememberPagerState { PAGE_COUNT }
  val cover = artwork?.takeIf { it.key == state.artworkKey }
  val glow = rememberGlow(state.artworkKey, cover)
  val roomy = LocalConfiguration.current.screenHeightDp >= ROOMY_SCREEN_DP

  // While the crown is turning we show where the user is scrubbing to, not
  // where the phone still is.
  var pendingSeek by remember { mutableLongStateOf(NO_PENDING_SEEK) }
  val duration = state.track?.durationMs ?: 0L
  val position = if (pendingSeek >= 0L) pendingSeek else tickedPosition

  LaunchedEffect(pendingSeek) {
    if (pendingSeek < 0L) return@LaunchedEffect
    delay(SEEK_DEBOUNCE_MS)
    commands.seek(pendingSeek)
    pendingSeek = NO_PENDING_SEEK
  }

  val focusRequester = rememberActiveFocusRequester()

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(MaterialTheme.colors.background)
      .onRotaryScrollEvent { event ->
        if (!state.canSeek || duration <= 0L) return@onRotaryScrollEvent false
        val base = if (pendingSeek >= 0L) pendingSeek else tickedPosition
        val delta = (event.verticalScrollPixels * ROTARY_MS_PER_PIXEL).toLong()
        pendingSeek = (base + delta).coerceIn(0L, duration)
        true
      }
      .focusRequester(focusRequester)
      .focusable(),
  ) {
    CoverGlow(glow, centerY = GLOW_CENTER_Y)
    // The gap at the top is where the clock goes.
    val ringGap = if (roomy) 45f else 0f
    val ringModifier = Modifier.fillMaxSize().padding(1.dp)
    if (duration > 0L) {
      CircularProgressIndicator(
        progress = (position.toFloat() / duration.toFloat()).coerceIn(0f, 1f),
        modifier = ringModifier,
        startAngle = TOP_ANGLE + ringGap / 2,
        endAngle = TOP_ANGLE - ringGap / 2,
        trackColor = ButtonSurface,
        strokeWidth = RING_WIDTH,
      )
    }
    if (state.buffering) {
      BufferingSweep(
        startAngle = TOP_ANGLE + ringGap / 2,
        ringAngle = 360f - ringGap,
        strokeWidth = RING_WIDTH,
        modifier = ringModifier,
      )
    }

    VerticalPager(state = pagerState, modifier = Modifier.fillMaxSize()) { page ->
      if (page == PAGE_PLAYER) {
        PlayerPage(
          state = state,
          cover = cover?.bitmap,
          reachable = reachable,
          reply = reply,
          scrubLabel = if (pendingSeek >= 0L) {
            "${formatDuration(position)} / ${formatDuration(duration)}"
          } else {
            null
          },
          roomy = roomy,
          onPlayPause = { if (state.isPlaying) commands.pause() else commands.play() },
          onPrevious = commands::previous,
          onNext = commands::next,
        )
      } else {
        OptionsPage(
          state = state,
          onShuffle = commands::setShuffle,
          onRepeat = commands::setRepeat,
          onOpenQueue = onOpenQueue,
        )
      }
    }

    if (roomy) TimeText()
    PageDots(
      current = pagerState.currentPage,
      modifier = Modifier.align(Alignment.CenterEnd).padding(end = 8.dp),
    )
  }
}

/** Holds the last colour while the next cover is on its way, to fade only once. */
@Composable
private fun rememberGlow(artworkKey: String?, cover: Artwork?): Color {
  var glow by remember { mutableStateOf(DefaultTint) }
  LaunchedEffect(artworkKey, cover) {
    if (artworkKey == null) {
      glow = DefaultTint
    } else if (cover != null) {
      glow = cover.tint?.let { Color(it) } ?: DefaultTint
    }
  }
  return glow
}

@Composable
private fun PageDots(current: Int, modifier: Modifier = Modifier) {
  Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
    repeat(PAGE_COUNT) { page ->
      Box(
        Modifier
          .size(5.dp)
          .background(
            color = MaterialTheme.colors.onBackground.copy(
              alpha = if (page == current) 1f else 0.4f,
            ),
            shape = CircleShape,
          ),
      )
    }
  }
}
