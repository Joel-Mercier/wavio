package com.jmercier.wavio.wear.ui

import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material.Button
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import com.jmercier.wavio.wear.R
import com.jmercier.wavio.wear.data.PlayerState

/** Second page of the player: everything but transport, at full tap size. */
@Composable
fun OptionsPage(
  state: PlayerState,
  onShuffle: (Boolean) -> Unit,
  onRepeat: (String) -> Unit,
  onOpenQueue: () -> Unit,
) {
  Column(
    modifier = Modifier.fillMaxSize(),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
  ) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      ToggleButton(
        icon = R.drawable.ic_shuffle,
        description = stringResource(R.string.cd_shuffle),
        value = stringResource(if (state.shuffle) R.string.state_on else R.string.state_off),
        active = state.shuffle,
        onClick = { onShuffle(!state.shuffle) },
      )
      ToggleButton(
        icon = if (state.repeatMode == "one") R.drawable.ic_repeat_one else R.drawable.ic_repeat,
        description = stringResource(R.string.cd_repeat),
        value = stringResource(
          when (state.repeatMode) {
            "one" -> R.string.state_repeat_one
            "all" -> R.string.state_repeat_all
            else -> R.string.state_off
          },
        ),
        active = state.repeatMode != "off",
        onClick = { onRepeat(nextRepeatMode(state.repeatMode)) },
      )
    }
    Chip(
      // Room for "Warteschlange", the longest translation, between the edges of
      // the smallest round screen. It scrolls once a larger font outgrows that.
      modifier = Modifier.width(148.dp),
      contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
      onClick = onOpenQueue,
      colors = ChipDefaults.chipColors(
        backgroundColor = ButtonSurface,
        contentColor = Color.White,
      ),
      icon = {
        Icon(
          painter = painterResource(R.drawable.ic_queue),
          contentDescription = null,
          modifier = Modifier.size(ChipDefaults.IconSize),
        )
      },
      label = {
        Text(
          text = stringResource(R.string.queue),
          modifier = Modifier.basicMarquee(iterations = Int.MAX_VALUE),
          maxLines = 1,
        )
      },
    )
  }
}

/** off → all → one → off, matching the phone's cycle. */
private fun nextRepeatMode(current: String): String = when (current) {
  "off" -> "all"
  "all" -> "one"
  else -> "off"
}

@Composable
private fun ToggleButton(
  icon: Int,
  description: String,
  value: String,
  active: Boolean,
  onClick: () -> Unit,
) {
  Button(
    onClick = onClick,
    modifier = Modifier.size(52.dp).semantics { stateDescription = value },
    colors = if (active) {
      ButtonDefaults.primaryButtonColors()
    } else {
      ButtonDefaults.buttonColors(
        backgroundColor = ButtonSurface,
        contentColor = Color.White,
      )
    },
  ) {
    Icon(
      painter = painterResource(icon),
      contentDescription = description,
      modifier = Modifier.size(24.dp),
    )
  }
}
