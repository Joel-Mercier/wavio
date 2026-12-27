package expo.modules.carauto

import android.content.Context
import org.json.JSONObject

/**
 * Bluetooth auto-play settings, written by JS (services/bluetoothResume) and
 * read here by the receiver and the resume service. Native owns the copy
 * because a Bluetooth broadcast usually arrives with no JS runtime at all.
 *
 * Device-wide on purpose: a paired car or headset is a physical device, not
 * something that belongs to the active server. JS owns the shape; this side
 * only reads the fields it acts on before JS is up.
 */
object BluetoothResumeConfig {
  private const val PREFS = "wavio_bluetooth_resume"
  private const val KEY = "config"

  data class Device(
    val address: String,
    val name: String,
    val delaySec: Int,
    val volumePct: Int?,
  )

  data class Labels(
    val channel: String,
    val resumingTitle: String,
    val connectedTo: String,
    val waitingForCall: String,
    val promptChannel: String,
    val promptTitle: String,
    val promptText: String,
  )

  fun read(context: Context): String? =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)

  fun write(context: Context, json: String) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
  }

  private fun parsed(context: Context): JSONObject? =
    read(context)?.let { runCatching { JSONObject(it) }.getOrNull() }

  /** The device's settings, or null when auto-play is off for it. */
  fun enabledDevice(context: Context, address: String): Device? {
    val config = parsed(context) ?: return null
    if (!config.optBoolean("enabled", false)) return null
    val device = config.optJSONObject("devices")?.optJSONObject(address) ?: return null
    if (!device.optBoolean("enabled", false)) return null
    return toDevice(address, device)
  }

  /** Same, ignoring the switches: "Test now" runs for a device even while off. */
  fun anyDevice(context: Context, address: String): Device? {
    val device = parsed(context)?.optJSONObject("devices")?.optJSONObject(address) ?: return null
    return toDevice(address, device)
  }

  fun isChosen(context: Context, address: String): Boolean =
    enabledDevice(context, address) != null

  private fun toDevice(address: String, device: JSONObject) = Device(
    address = address,
    name = device.optString("name").ifEmpty { address },
    delaySec = device.optInt("delaySec", 0).coerceIn(0, 30),
    volumePct = if (device.isNull("volumePct") || !device.has("volumePct")) {
      null
    } else {
      device.optInt("volumePct").coerceIn(0, 100)
    },
  )

  // Notification copy comes from JS so it follows the app's language, which
  // Android resources can't (translations live in the JS bundle).
  fun labels(context: Context): Labels {
    val labels = parsed(context)?.optJSONObject("labels")
    return Labels(
      channel = labels?.optString("channel").orEmpty().ifEmpty { "Bluetooth auto-play" },
      resumingTitle = labels?.optString("resumingTitle").orEmpty().ifEmpty { "Resuming playback" },
      connectedTo = labels?.optString("connectedTo").orEmpty().ifEmpty { "Connected to %s" },
      waitingForCall = labels?.optString("waitingForCall").orEmpty().ifEmpty { "Waiting for the call to end" },
      promptChannel = labels?.optString("promptChannel").orEmpty().ifEmpty { "Tap to play" },
      promptTitle = labels?.optString("promptTitle").orEmpty().ifEmpty { "%s connected" },
      promptText = labels?.optString("promptText").orEmpty().ifEmpty { "Tap to start playback" },
    )
  }
}
