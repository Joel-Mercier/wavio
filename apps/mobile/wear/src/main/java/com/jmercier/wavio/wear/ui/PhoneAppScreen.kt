package com.jmercier.wavio.wear.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.ExperimentalWearFoundationApi
import androidx.wear.compose.foundation.rememberActiveFocusRequester
import androidx.wear.compose.foundation.rotary.RotaryScrollableDefaults
import androidx.wear.compose.foundation.rotary.rotaryScrollable
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import com.jmercier.wavio.wear.R
import com.jmercier.wavio.wear.data.openPhoneAppPage
import kotlinx.coroutines.launch

/**
 * Shown instead of the player while the connected phone has no Wavio this watch
 * can talk to. It goes away by itself once it does.
 */
@OptIn(ExperimentalWearFoundationApi::class)
@Composable
fun PhoneAppScreen() {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val scroll = rememberScrollState()
  var label by remember { mutableStateOf(R.string.phone_app_open) }

  // Scrolls only when a translation at the largest font needs more than the
  // screen; otherwise everything sits in the middle.
  Column(
    modifier = Modifier
      .fillMaxSize()
      .background(MaterialTheme.colors.background)
      .rotaryScrollable(
        RotaryScrollableDefaults.behavior(scroll),
        rememberActiveFocusRequester(),
      )
      .verticalScroll(scroll)
      .padding(horizontal = 22.dp, vertical = 28.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterVertically),
  ) {
    Text(
      text = stringResource(R.string.phone_app_missing),
      style = MaterialTheme.typography.body2,
      textAlign = TextAlign.Center,
    )
    Chip(
      modifier = Modifier.width(148.dp),
      onClick = {
        scope.launch {
          label = if (openPhoneAppPage(context)) {
            R.string.phone_app_opened
          } else {
            R.string.phone_unreachable
          }
        }
      },
      label = {
        Text(
          text = stringResource(label),
          modifier = Modifier.fillMaxWidth(),
          maxLines = 2,
          overflow = TextOverflow.Ellipsis,
          textAlign = TextAlign.Center,
        )
      },
    )
  }
}
