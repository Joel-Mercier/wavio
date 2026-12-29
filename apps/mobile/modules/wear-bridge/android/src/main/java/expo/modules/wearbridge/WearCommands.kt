package expo.modules.wearbridge

import android.content.Context
import android.os.SystemClock
import expo.modules.carauto.ReactHostBoot
import org.json.JSONObject

/**
 * Hands watch commands to JS, starting the JS runtime when a tap finds none.
 *
 * Play Services puts the app on a 30 s allowlist when it delivers a message
 * (measured on Android 16 with the app killed and the screen off), which is what
 * lets playback start from the background. Everything here has to fit in it.
 * Android 15 still refuses the audio focus, see [WearTapToPlay].
 */
internal object WearCommands {
  private class Parked(val json: String, val tapped: Boolean, val at: Long)

  private const val PENDING_TTL_MS = 25_000L
  private const val MAX_PENDING = 5
  private const val BOOT_HOLD_MS = 15_000L

  // Sent by the watch app itself or pointless with nothing playing: none of
  // these may start the phone app on its own.
  private val PASSIVE_ACTIONS = setOf("hello", "subscribe", "unsubscribe", "pause")

  private val gate = Object()
  private val pending = ArrayDeque<Parked>()
  private var listener: WearBridgeModule? = null

  /** [tapped]: the user has just confirmed it from the phone's notification. */
  fun deliver(context: Context, json: String, tapped: Boolean = false) {
    synchronized(gate) {
      listener?.let {
        it.emitCommand(json, tapped)
        return
      }
      if (WearBridgeModule.instance == null && isPassive(json)) {
        WearLog.d("command dropped, app not running: $json")
        return
      }
      if (pending.size >= MAX_PENDING) pending.removeFirst()
      pending.addLast(Parked(json, tapped, SystemClock.elapsedRealtime()))
    }
    ReactHostBoot.ensureJsRuntime(context)
    holdUntilTaken()
  }

  fun startListening(module: WearBridgeModule) {
    synchronized(gate) {
      listener = module
      val now = SystemClock.elapsedRealtime()
      pending.filter { now - it.at < PENDING_TTL_MS }.forEach {
        module.emitCommand(it.json, it.tapped, if (it.tapped) 0L else WearTapToPlay.bootSettleMs)
      }
      pending.clear()
      gate.notifyAll()
    }
  }

  fun stopListening(module: WearBridgeModule) {
    synchronized(gate) { if (listener === module) listener = null }
  }

  // Play Services stays bound, keeping the process alive, until the callback
  // returns. It runs on the listener service's own thread, so this blocks
  // nothing but the commands behind it.
  private fun holdUntilTaken() {
    val deadline = SystemClock.elapsedRealtime() + BOOT_HOLD_MS
    synchronized(gate) {
      while (listener == null) {
        val left = deadline - SystemClock.elapsedRealtime()
        if (left <= 0) {
          WearLog.w("JS did not start in time")
          return
        }
        gate.wait(left)
      }
    }
  }

  private fun isPassive(json: String): Boolean =
    runCatching { JSONObject(json).optString("action") }.getOrNull() in PASSIVE_ACTIONS
}
