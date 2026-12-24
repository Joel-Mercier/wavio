package expo.modules.carauto

import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import androidx.core.content.ContextCompat

/**
 * Declared in the manifest: Bluetooth connection broadcasts are exempt from the
 * implicit-broadcast limits, so this runs with the app swiped away or never
 * opened since boot (not after a force stop, which Android forbids).
 */
class BluetoothResumeReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val address = deviceOf(intent)?.address?.uppercase() ?: return
    when (intent.action) {
      BluetoothDevice.ACTION_ACL_CONNECTED -> onConnected(context, address)
      BluetoothDevice.ACTION_ACL_DISCONNECTED -> onDisconnected(context, address)
      BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED ->
        when (intent.getIntExtra(BluetoothProfile.EXTRA_STATE, -1)) {
          BluetoothProfile.STATE_CONNECTED -> onConnected(context, address)
          BluetoothProfile.STATE_DISCONNECTED -> onDisconnected(context, address)
        }
    }
  }

  private fun deviceOf(intent: Intent): BluetoothDevice? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
    }

  private fun onConnected(context: Context, address: String) {
    val device = BluetoothResumeConfig.enabledDevice(context, address) ?: return
    // One connection fires an ACL event and an A2DP one, sometimes seconds apart.
    synchronized(recent) {
      val last = recent[address]
      val now = SystemClock.elapsedRealtime()
      if (last != null && now - last < DEDUPE_WINDOW_MS) return
      recent[address] = now
    }
    CarAutoLog.d("bluetooth: ${device.name} connected, starting resume")
    // The broadcast grants a ~10 s window to start a foreground service from the
    // background; past it (or without the exemption) Android throws, and there is
    // nothing to fall back to.
    runCatching {
      ContextCompat.startForegroundService(
        context,
        BluetoothResumeService.startIntent(context, address, test = false),
      )
    }.onFailure { CarAutoLog.w("bluetooth: could not start the resume service", it) }
  }

  private fun onDisconnected(context: Context, address: String) {
    synchronized(recent) { recent.remove(address) }
    BluetoothResumeService.dismissPrompt(context, address)
    if (!BluetoothResumeConfig.isChosen(context, address)) return
    BluetoothResumeService.cancel(address)
    BluetoothResumeModule.deliverDisconnected(address)
  }

  companion object {
    private const val DEDUPE_WINDOW_MS = 45_000L
    private val recent = HashMap<String, Long>()
  }
}
