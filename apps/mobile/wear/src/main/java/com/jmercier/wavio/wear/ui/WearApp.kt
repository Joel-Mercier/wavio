package com.jmercier.wavio.wear.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.wear.compose.navigation.SwipeDismissableNavHost
import androidx.wear.compose.navigation.composable
import androidx.wear.compose.navigation.rememberSwipeDismissableNavController
import com.jmercier.wavio.wear.data.CommandSender
import com.jmercier.wavio.wear.data.PhoneRepository

private const val ROUTE_PLAYER = "player"
private const val ROUTE_QUEUE = "queue"

@Composable
fun WearApp(repository: PhoneRepository, commands: CommandSender) {
  val navController = rememberSwipeDismissableNavController()
  WavioTheme {
    SwipeDismissableNavHost(
      navController = navController,
      startDestination = ROUTE_PLAYER,
    ) {
      composable(ROUTE_PLAYER) {
        val phoneAppMissing by repository.phoneAppMissing.collectAsStateWithLifecycle()
        if (phoneAppMissing) {
          PhoneAppScreen()
        } else {
          NowPlayingScreen(
            repository = repository,
            commands = commands,
            onOpenQueue = { navController.navigate(ROUTE_QUEUE) },
          )
        }
      }
      composable(ROUTE_QUEUE) {
        QueueScreen(
          repository = repository,
          commands = commands,
          // Not popBackStack: that returns to the options page the queue was
          // opened from, not to the track that was just picked.
          onPicked = {
            navController.navigate(ROUTE_PLAYER) {
              popUpTo(ROUTE_PLAYER) { inclusive = true }
            }
          },
        )
      }
    }
  }
}
