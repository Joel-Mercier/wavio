package expo.modules.carauto

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build

/**
 * Whether Android would let the player take audio focus right now.
 *
 * Android 15 refuses it to an app that is neither on screen nor running a
 * foreground service the user started. Nothing reports that ahead of time, so
 * this asks the way the player is about to, then hands it straight back:
 * transient and duckable, so whatever else is playing only dips. Wavio's own
 * player counts as "else": never call this while it plays.
 */
object AudioFocusProbe {
  fun isGranted(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return true
    val audioManager = context.getSystemService(AudioManager::class.java) ?: return true
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
          .build(),
      )
      .build()
    val granted =
      audioManager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    audioManager.abandonAudioFocusRequest(request)
    return granted
  }
}
