package com.jmercier.wavio.wear.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.CircularProgressIndicator
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import com.jmercier.wavio.wear.R
import com.jmercier.wavio.wear.data.PhoneTap
import com.jmercier.wavio.wear.data.PlayerState
import com.jmercier.wavio.wear.data.Reply

/**
 * What is playing and the transport buttons, and nothing else: on the smallest
 * supported watch (a 192dp circle) three 48dp targets and two lines of text at
 * the largest font size leave no room for more.
 */
@Composable
fun PlayerPage(
  state: PlayerState,
  cover: Bitmap?,
  reachable: Boolean,
  reply: Reply,
  scrubLabel: String?,
  roomy: Boolean,
  onPlayPause: () -> Unit,
  onPrevious: () -> Unit,
  onNext: () -> Unit,
) {
  Column(
    modifier = Modifier.fillMaxSize().padding(top = if (roomy) 24.dp else 10.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
  ) {
    Cover(cover, size = if (roomy) 56.dp else 34.dp)
    Spacer(Modifier.height(2.dp))
    if (state.track == null) {
      NoTrackMessage(state, reachable, reply)
    } else {
      Text(
        text = state.track.title ?: stringResource(R.string.unknown_track),
        modifier = Modifier.padding(horizontal = 22.dp),
        style = MaterialTheme.typography.title3,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        textAlign = TextAlign.Center,
      )
      Subtitle(state, reachable, reply, scrubLabel)
    }
    Spacer(Modifier.height(if (roomy) 8.dp else 4.dp))
    Row(
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
      SkipButton(R.drawable.ic_skip_previous, R.string.cd_previous, onPrevious)
      PlayPauseButton(state.isPlaying, waiting = reply == Reply.Waiting, onPlayPause)
      SkipButton(R.drawable.ic_skip_next, R.string.cd_next, onNext)
    }
  }
}

@Composable
private fun Cover(cover: Bitmap?, size: Dp) {
  if (cover != null) {
    Image(
      bitmap = cover.asImageBitmap(),
      contentDescription = null,
      contentScale = ContentScale.Crop,
      modifier = Modifier.size(size).clip(RoundedCornerShape(8.dp)),
    )
  } else {
    Icon(
      painter = painterResource(R.drawable.ic_album),
      contentDescription = null,
      modifier = Modifier.size(size).alpha(0.5f),
    )
  }
}

/**
 * Cutting a message short can lose the part that says what to do, and few
 * translations fit the line. It only moves when the text is too long.
 */
private fun Modifier.scrollMessage(isMessage: Boolean): Modifier =
  if (isMessage) basicMarquee(iterations = Int.MAX_VALUE) else this

@Composable
private fun problemOf(state: PlayerState, reachable: Boolean, reply: Reply): String? = when {
  !reachable -> stringResource(R.string.phone_unreachable)
  reply == Reply.Missing && state.known -> stringResource(R.string.open_on_phone)
  else -> null
}

/** Takes the two lines a title and an artist would. */
@Composable
private fun NoTrackMessage(state: PlayerState, reachable: Boolean, reply: Reply) {
  val problem = problemOf(state, reachable, reply)
  Text(
    text = problem ?: stringResource(
      when {
        !state.known -> R.string.open_on_phone
        state.signedOut -> R.string.sign_in_on_phone
        else -> R.string.nothing_playing
      },
    ),
    modifier = Modifier.padding(horizontal = 22.dp),
    style = MaterialTheme.typography.body2,
    color = if (problem != null) MaterialTheme.colors.error else MaterialTheme.colors.onBackground,
    maxLines = 2,
    overflow = TextOverflow.Ellipsis,
    textAlign = TextAlign.Center,
  )
}

/** One line shared by the artist and whatever is more pressing than it. */
@Composable
private fun Subtitle(
  state: PlayerState,
  reachable: Boolean,
  reply: Reply,
  scrubLabel: String?,
) {
  val problem = problemOf(state, reachable, reply)
  val request = when (state.phoneTap.takeIf { reply == Reply.None }) {
    PhoneTap.Notification -> stringResource(R.string.tap_on_phone)
    PhoneTap.App -> stringResource(R.string.open_on_phone)
    null -> null
  }
  val message = problem ?: request.takeIf { scrubLabel == null }
  Text(
    text = message ?: scrubLabel ?: state.track?.artist.orEmpty(),
    modifier = Modifier.padding(horizontal = 22.dp).scrollMessage(message != null),
    style = MaterialTheme.typography.caption2,
    color = when {
      problem != null -> MaterialTheme.colors.error
      request != null && scrubLabel == null -> MaterialTheme.colors.primary
      else -> MaterialTheme.colors.onSurfaceVariant
    },
    maxLines = 1,
    overflow = TextOverflow.Ellipsis,
    textAlign = TextAlign.Center,
  )
}

@Composable
private fun PlayPauseButton(isPlaying: Boolean, waiting: Boolean, onClick: () -> Unit) {
  Box(contentAlignment = Alignment.Center) {
    Button(onClick = onClick, modifier = Modifier.size(56.dp)) {
      Icon(
        painter = painterResource(if (isPlaying) R.drawable.ic_pause else R.drawable.ic_play),
        contentDescription = stringResource(if (isPlaying) R.string.cd_pause else R.string.cd_play),
        modifier = Modifier.size(30.dp),
      )
    }
    if (waiting) {
      CircularProgressIndicator(
        modifier = Modifier.size(56.dp),
        indicatorColor = MaterialTheme.colors.onPrimary,
        trackColor = Color.Transparent,
        strokeWidth = 3.dp,
      )
    }
  }
}

@Composable
private fun SkipButton(icon: Int, description: Int, onClick: () -> Unit) {
  Button(
    onClick = onClick,
    modifier = Modifier.size(48.dp),
    colors = ButtonDefaults.buttonColors(
      backgroundColor = ButtonSurface,
      contentColor = Color.White,
    ),
  ) {
    Icon(
      painter = painterResource(icon),
      contentDescription = stringResource(description),
      modifier = Modifier.size(26.dp),
    )
  }
}
